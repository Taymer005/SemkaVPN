import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { spawn } from "node:child_process";
import { Socket, createServer, isIP } from "node:net";
import { isPublicIpAddress } from "./geo";
import { normalizeVlessAddress, validateVlessNode, type VlessNode } from "./link";

export type XrayCheckResult = {
  status: "verified" | "unverified" | "failed";
  reason: string;
  probeUrl: string;
  latencyMs?: number;
  /** Download throughput measured through the tunnel; absent when it could not be measured. */
  speedKbps?: number;
};

export type XrayCheckOptions = {
  xrayBinary?: string;
  curlBinary?: string;
  probeUrl?: string;
  probeUrls?: readonly string[];
  timeoutMs?: number;
  /** Additional attempts per HTTPS probe before a node is declared failed. */
  retries?: number;
  /** Public HTTPS download used to measure throughput. Set only for servers whose operator consented. */
  speedTestUrl?: string;
  /** When set, a node that cannot download the test file at least this fast is not working. */
  minSpeedKbps?: number;
};

export type HttpsProbeObservation = {
  probeUrl: string;
  latencyMs: number | null;
  failureReason?: string;
};

/** Require two independent HTTPS destinations; one allow-listed probe alone is too weak. */
export const MINIMUM_SUCCESSFUL_HTTPS_PROBES = 2;

export function summarizeHttpsProbeObservations(
  observations: readonly HttpsProbeObservation[],
):
  | { verified: true; probeUrl: string; latencyMs: number }
  | { verified: false; probeUrl: string; reason: string } {
  const successful = observations
    .filter((observation) =>
      typeof observation.latencyMs === "number" &&
      Number.isFinite(observation.latencyMs) &&
      observation.latencyMs >= 0
    )
    .sort((left, right) => (left.latencyMs ?? 0) - (right.latencyMs ?? 0));

  if (successful.length >= MINIMUM_SUCCESSFUL_HTTPS_PROBES) {
    const median = successful[Math.floor(successful.length / 2)];
    return {
      verified: true,
      probeUrl: median.probeUrl,
      latencyMs: Math.round(successful.reduce((sum, item) => sum + (item.latencyMs ?? 0), 0) / successful.length),
    };
  }

  const firstFailure = observations.find((observation) => observation.failureReason?.trim());
  return {
    verified: false,
    probeUrl: observations[0]?.probeUrl ?? "",
    reason: `Only ${successful.length} of ${observations.length} independent HTTPS probes succeeded; at least ${MINIMUM_SUCCESSFUL_HTTPS_PROBES} are required. ${firstFailure?.failureReason ?? "No HTTPS probe target completed successfully through Xray"}`,
  };
}

/** Tried in order, so that one test host refusing a shared proxy IP does not reject the node. */
export const DEFAULT_SPEED_TEST_URL = "https://speed.cloudflare.com/__down?bytes=500000 https://proof.ovh.net/files/1Mb.dat";
const MIN_SPEED_SAMPLE_BYTES = 500_000;

/** Keep only explicitly configured public HTTPS download targets. */
export function getValidHttpsDownloadUrls(value: string): string[] {
  const valid: string[] = [];
  for (const candidate of value.trim().split(/\s+/).filter(Boolean)) {
    try {
      const target = new URL(candidate);
      const hostname = normalizeVlessAddress(target.hostname);
      const localHost = hostname === "localhost" || hostname.endsWith(".localhost") ||
        (isIP(hostname) !== 0 && !isPublicIpAddress(hostname));
      if (
        target.protocol === "https:" &&
        !target.username &&
        !target.password &&
        !target.hash &&
        !localHost
      ) valid.push(target.toString());
    } catch {
      // Invalid or non-HTTPS targets are not used for a health check.
    }
  }
  return valid;
}

const DEFAULT_PROBE_URLS = [
  "https://www.gstatic.com/generate_204",
  "https://cp.cloudflare.com/generate_204",
  "https://www.google.com/generate_204",
] as const;

function reserveLocalPort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const server = createServer();
    server.once("error", reject);
    server.listen(0, "127.0.0.1", () => {
      const address = server.address();
      if (!address || typeof address === "string") {
        server.close();
        reject(new Error("Unable to reserve local port"));
        return;
      }
      server.close((error) => (error ? reject(error) : resolve(address.port)));
    });
  });
}

export function createXrayConfig(node: VlessNode, socksPort: number): Record<string, unknown> {
  const streamSettings: Record<string, unknown> = { network: node.network, security: node.security };
  if (node.security === "tls") {
    streamSettings.tlsSettings = {
      serverName: node.tlsServerName,
      fingerprint: node.fingerprint ?? "chrome",
      allowInsecure: false,
      ...(node.alpn?.length ? { alpn: node.alpn } : {}),
    };
  }
  if (node.security === "reality") {
    streamSettings.realitySettings = { serverName: node.tlsServerName, fingerprint: node.fingerprint ?? "chrome", publicKey: node.publicKey, shortId: node.shortId, spiderX: node.spiderX ?? "/" };
  }
  if (node.network === "ws") {
    const host = node.wsHost ?? node.tlsServerName;
    streamSettings.wsSettings = { path: node.path, headers: host ? { Host: host } : {} };
  }
  if (node.network === "grpc") streamSettings.grpcSettings = { serviceName: node.serviceName, multiMode: false };
  return {
    log: { loglevel: "warning" },
    inbounds: [{ tag: "socks-in", listen: "127.0.0.1", port: socksPort, protocol: "socks", settings: { auth: "noauth", udp: false } }],
    outbounds: [
      {
        protocol: "vless",
        tag: "proxy",
        settings: {
          address: node.address,
          port: node.port,
          id: node.uuid,
          encryption: "none",
          level: 0,
          ...(node.flow ? { flow: node.flow } : {}),
        },
        streamSettings,
      },
    ],
    routing: {
      domainStrategy: "AsIs",
      rules: [{ type: "field", inboundTag: ["socks-in"], outboundTag: "proxy" }],
    },
  };
}

type ChildExitResult = {
  code: number | null;
  signal: NodeJS.Signals | null;
  error?: Error;
  timedOut?: boolean;
};

/**
 * A speed sample is valid only when curl completed the entire HTTP response.
 * Partial bytes from a timed-out transfer must never qualify a node as healthy.
 */
export function parseCompletedSpeedTest(
  output: string,
  result: Pick<ChildExitResult, "code" | "signal" | "error" | "timedOut">,
): { bytesPerSecond: number; sizeBytes: number } | null {
  if (result.code !== 0 || result.signal !== null || result.error || result.timedOut) return null;
  const [speedText, sizeText, statusText] = output.trim().split(/\s+/);
  const bytesPerSecond = Number(speedText);
  const sizeBytes = Number(sizeText);
  if (
    statusText !== "200" ||
    !Number.isFinite(bytesPerSecond) ||
    bytesPerSecond <= 0 ||
    !Number.isFinite(sizeBytes) ||
    sizeBytes < MIN_SPEED_SAMPLE_BYTES
  ) {
    return null;
  }
  return { bytesPerSecond, sizeBytes };
}

function waitForExit(child: ReturnType<typeof spawn>, timeoutMs: number): Promise<ChildExitResult> {
  return new Promise((resolve) => {
    let settled = false;
    let killTimer: NodeJS.Timeout | undefined;
    let hardTimer: NodeJS.Timeout | undefined;
    const finish = (result: ChildExitResult) => {
      if (settled) return;
      settled = true;
      clearTimeout(timeoutTimer);
      if (killTimer) clearTimeout(killTimer);
      if (hardTimer) clearTimeout(hardTimer);
      resolve(result);
    };
    const timeoutTimer = setTimeout(() => {
      child.kill("SIGTERM");
      killTimer = setTimeout(() => {
        if (child.exitCode === null && child.signalCode === null) child.kill("SIGKILL");
      }, 500);
      hardTimer = setTimeout(() => finish({ code: null, signal: null, timedOut: true }), 1_500);
    }, timeoutMs);

    // Spawn failures (for example a missing curl binary) emit "error", not "exit".
    child.once("error", (error) => finish({ code: null, signal: null, error }));
    child.once("close", (code, signal) => finish({ code, signal }));
  });
}

async function stopChild(child: ReturnType<typeof spawn> | undefined): Promise<void> {
  if (!child || child.exitCode !== null || child.signalCode !== null) return;
  await new Promise<void>((resolve) => {
    let settled = false;
    let timer: NodeJS.Timeout;
    const finish = () => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      resolve();
    };
    child.once("close", finish);
    child.kill("SIGTERM");
    timer = setTimeout(() => {
      if (child.exitCode === null && child.signalCode === null) child.kill("SIGKILL");
      finish();
    }, 500);
  });
}

async function waitForTcpPort(port: number, timeoutMs: number): Promise<void> {
  const deadline = Date.now() + Math.min(timeoutMs, 5_000);
  let lastError: unknown;
  while (Date.now() < deadline) {
    try {
      await new Promise<void>((resolve, reject) => {
        const socket = new Socket();
        socket.setTimeout(250);
        socket.once("connect", () => { socket.destroy(); resolve(); });
        socket.once("timeout", () => { socket.destroy(); reject(new Error("SOCKS port readiness timeout")); });
        socket.once("error", (error: Error) => { socket.destroy(); reject(error); });
        socket.connect(port, "127.0.0.1");
      });
      return;
    } catch (error) {
      lastError = error;
      await new Promise((resolve) => setTimeout(resolve, 50));
    }
  }
  throw lastError instanceof Error ? lastError : new Error("Xray SOCKS inbound did not become ready");
}

export function getXrayStartupFailureReason(stderr: string): string {
  const diagnostic = stderr.toLowerCase();
  if (
    diagnostic.includes("unknown field") ||
    diagnostic.includes("failed to build config") ||
    diagnostic.includes("failed to load config") ||
    diagnostic.includes("invalid config") ||
    diagnostic.includes("failed to decode config") ||
    diagnostic.includes("failed to parse config")
  ) {
    return "Xray rejected the generated VLESS configuration";
  }
  if (diagnostic.includes("permission denied") || diagnostic.includes("operation not permitted")) {
    return "Xray executable permission was denied";
  }
  if (diagnostic.includes("no such file or directory") || diagnostic.includes("error while loading shared libraries")) {
    return "Xray could not load a required runtime file";
  }
  if (diagnostic.includes("bind:") || diagnostic.includes("failed to listen") || diagnostic.includes("address already in use")) {
    return "Xray could not bind its local SOCKS listener";
  }
  if (diagnostic.includes("unsupported") || diagnostic.includes("not supported")) {
    return "Xray reported an unsupported runtime or configuration feature";
  }
  return stderr.trim()
    ? "Xray exited during startup with an unclassified diagnostic"
    : "Xray exited before the VLESS SOCKS listener became ready";
}

/** Convert low-level curl/Xray diagnostics into stable, secret-free operator reasons. */
export function getXrayProbeFailureReason(
  exitCode: number | null,
  timedOut: boolean,
  curlStderr: string,
  xrayLog: string,
): string {
  if (timedOut || exitCode === 28) return "HTTPS probe timed out through Xray";
  const curl = curlStderr.toLowerCase();
  const xray = xrayLog.toLowerCase();
  if (
    /reality.{0,100}(handshake|failed|failure)|(?:handshake|failed|failure).{0,100}reality/.test(xray) ||
    /tls.{0,100}(handshake|certificate|failed)|(?:handshake|certificate).{0,100}tls/.test(xray)
  ) {
    return "VLESS TLS/REALITY handshake failed in Xray";
  }
  if (
    [35, 51, 58, 60, 77].includes(exitCode ?? -1) ||
    /ssl|tls|certificate|handshake|x509/.test(curl)
  ) {
    return "HTTPS destination TLS/certificate handshake failed through Xray";
  }
  if (
    exitCode === 97 ||
    /socks5|failed to dial|connection refused|network is unreachable|no route to host/.test(curl + " " + xray)
  ) {
    return "VLESS upstream connection failed through Xray";
  }
  if (/could not resolve host|failed to resolve|name or service not known/.test(curl)) {
    return "HTTPS probe DNS resolution failed through Xray";
  }
  return "HTTPS probe failed through Xray; the node is not marked working";
}

export async function checkVlessWithXray(node: VlessNode, options: XrayCheckOptions = {}): Promise<XrayCheckResult> {
  const probeUrls = options.probeUrls?.length
    ? [...options.probeUrls]
    : options.probeUrl
      ? [options.probeUrl]
      : [...DEFAULT_PROBE_URLS];
  const probeUrl = probeUrls[0] ?? DEFAULT_PROBE_URLS[0];
  if (probeUrls.length > 4) {
    return { status: "failed", reason: "Xray verification supports no more than four HTTPS probe targets", probeUrl };
  }
  const nodeErrors = validateVlessNode(node);
  if (nodeErrors.length > 0) {
    return { status: "failed", reason: `Invalid VLESS node: ${nodeErrors.join("; ")}`, probeUrl };
  }
  if (node.security === "none") {
    return { status: "failed", reason: "Insecure transport: VLESS without TLS or REALITY is not accepted (Xray refuses it on public addresses)", probeUrl };
  }
  const address = normalizeVlessAddress(node.address);
  if (isIP(address) === 0 || !isPublicIpAddress(address)) {
    return { status: "failed", reason: "Xray verification requires a validated public IP; hostname resolution is not allowed", probeUrl };
  }
  for (const candidateUrl of probeUrls) {
    try {
      const target = new URL(candidateUrl);
      const probeAddress = normalizeVlessAddress(target.hostname);
      const localProbe = probeAddress === "localhost" || probeAddress.endsWith(".localhost") ||
        (isIP(probeAddress) !== 0 && !isPublicIpAddress(probeAddress));
      if (target.protocol !== "https:" || target.username || target.password || target.hash || localProbe) {
        return { status: "failed", reason: "The Xray health-check targets must be public HTTPS URLs without credentials, fragments, or local addresses", probeUrl };
      }
    } catch {
      return { status: "failed", reason: "An Xray health-check target URL is invalid", probeUrl };
    }
  }
  const timeoutMs = Math.min(60_000, Math.max(1_000, options.timeoutMs ?? 15_000));
  const xrayBinary = options.xrayBinary ?? (process.env.SEMKAVPN_XRAY_BINARY?.trim() || "xray");
  const curlBinary = options.curlBinary ?? "curl";
  const tempDir = await mkdtemp(join(tmpdir(), "semkavpn-xray-"));
  const configPath = join(tempDir, "config.json");
  let xray: ReturnType<typeof spawn> | undefined;
  let curl: ReturnType<typeof spawn> | undefined;
  let xrayStderr = "";
  try {
    const socksPort = await reserveLocalPort();
    await writeFile(configPath, JSON.stringify(createXrayConfig(node, socksPort)), { encoding: "utf8", mode: 0o600 });

    // Validate the generated config before attempting a network probe. This
    // separates invalid Xray JSON/schema from unreachable public endpoints.
    const preflight = spawn(xrayBinary, ["run", "-test", "-c", configPath], { stdio: ["ignore", "pipe", "pipe"] });
    let preflightOutput = "";
    const capturePreflightOutput = (chunk: Buffer | string) => {
      if (preflightOutput.length < 4_096) preflightOutput += String(chunk).slice(0, 4_096 - preflightOutput.length);
    };
    preflight.stdout?.on("data", capturePreflightOutput);
    preflight.stderr?.on("data", capturePreflightOutput);
    const preflightResult = await waitForExit(preflight, Math.min(timeoutMs, 5_000));
    if (preflightResult.error?.message.includes("ENOENT")) {
      return { status: "unverified", reason: "Xray binary is unavailable; no VLESS connection was verified", probeUrl };
    }
    if (preflightResult.error) {
      return { status: "failed", reason: "Unable to start the Xray configuration validator", probeUrl };
    }
    if (preflightResult.timedOut) {
      return { status: "failed", reason: "Xray configuration validation timed out", probeUrl };
    }
    if (preflightResult.code !== 0) {
      return { status: "failed", reason: getXrayStartupFailureReason(preflightOutput), probeUrl };
    }

    xray = spawn(xrayBinary, ["run", "-c", configPath], { stdio: ["ignore", "pipe", "pipe"] });
    const captureXrayOutput = (chunk: Buffer | string) => {
      if (xrayStderr.length < 4_096) xrayStderr += String(chunk).slice(0, 4_096 - xrayStderr.length);
    };
    xray.stdout?.on("data", captureXrayOutput);
    xray.stderr?.on("data", captureXrayOutput);
    await new Promise<void>((resolve, reject) => {
      const timer = setTimeout(() => resolve(), 500);
      xray?.once("error", (error) => {
        clearTimeout(timer);
        reject(error);
      });
    });
    if (xray.exitCode !== null) return { status: "failed", reason: getXrayStartupFailureReason(xrayStderr), probeUrl };
    await waitForTcpPort(socksPort, timeoutMs);
    // Independent HTTPS destinations are fallback witnesses, not cumulative requirements.
    // A valid 204 response from any one destination proves end-to-end tunnel traffic.
    const probeObservations: HttpsProbeObservation[] = [];
    const retries = Math.min(2, Math.max(0, Math.floor(options.retries ?? 1)));
    for (const targetUrl of probeUrls) {
      let successfulLatencyMs: number | null = null;
      let lastFailure = "HTTPS probe failed through Xray; the node is not marked working";
      for (let attempt = 0; attempt <= retries; attempt += 1) {
        let responseStatus = "";
        let curlStderr = "";
        curl = spawn(curlBinary, [
          "--fail",
          "--silent",
          "--show-error",
          "--max-time",
          String(Math.ceil(timeoutMs / 1000)),
          "--socks5-hostname",
          `127.0.0.1:${socksPort}`,
          "--output",
          "/dev/null",
          "--write-out",
          "%{http_code}",
          targetUrl,
        ], { stdio: ["ignore", "pipe", "pipe"] });
        curl.stdout?.on("data", (chunk: Buffer | string) => {
          if (responseStatus.length < 16) responseStatus += String(chunk).slice(0, 16 - responseStatus.length);
        });
        curl.stderr?.on("data", (chunk: Buffer | string) => {
          if (curlStderr.length < 2_048) curlStderr += String(chunk).slice(0, 2_048 - curlStderr.length);
        });
        const startedAt = Date.now();
        const result = await waitForExit(curl, timeoutMs);
        if (result.error?.message.includes("ENOENT")) {
          return { status: "unverified", reason: "curl binary is unavailable; no VLESS connection was verified", probeUrl };
        }
        if (result.error) {
          return { status: "failed", reason: "Unable to start the HTTPS probe process", probeUrl };
        }
        if (result.timedOut || result.code !== 0) {
          lastFailure = getXrayProbeFailureReason(result.code, Boolean(result.timedOut), curlStderr, xrayStderr);
          continue;
        }
        if (responseStatus.trim() !== "204") {
          lastFailure = "HTTPS probe returned an unexpected HTTP status through Xray";
          continue;
        }
        successfulLatencyMs = Date.now() - startedAt;
        break;
      }

      if (successfulLatencyMs !== null) {
        probeObservations.push({ probeUrl: targetUrl, latencyMs: successfulLatencyMs });
      } else {
        probeObservations.push({ probeUrl: targetUrl, latencyMs: null, failureReason: lastFailure });
      }
    }

    const probeSummary = summarizeHttpsProbeObservations(probeObservations);
    if (!probeSummary.verified) {
      return { status: "failed", reason: probeSummary.reason, probeUrl: probeSummary.probeUrl };
    }
    const latencyMs = probeSummary.latencyMs;
    const verifiedProbeUrl = probeSummary.probeUrl;

    let speedKbps: number | undefined;
    const speedTestUrl = options.speedTestUrl?.trim() ?? "";
    const speedTestUrls = getValidHttpsDownloadUrls(speedTestUrl);
    if (options.minSpeedKbps !== undefined && options.minSpeedKbps > 0 && speedTestUrls.length === 0) {
      return { status: "failed", reason: "A full HTTPS download is required but no valid public download-test URL is configured", probeUrl: verifiedProbeUrl };
    }
    for (const testUrl of speedTestUrls) {
      // If one test host is slow but still completes, try the next independent
      // host before rejecting the node. Keep the best completed sample.
      if (
        speedKbps !== undefined &&
        (options.minSpeedKbps === undefined || options.minSpeedKbps <= 0 || speedKbps >= options.minSpeedKbps)
      ) break;
      const limitMs = Math.min(timeoutMs, 10_000);
      let output = "";
      curl = spawn(curlBinary, [
        "--fail", "--silent", "--show-error", "--max-time", String(Math.ceil(limitMs / 1000)),
        "--socks5-hostname", `127.0.0.1:${socksPort}`,
        "--output", "/dev/null",
        "--write-out", "%{speed_download} %{size_download} %{http_code}",
        testUrl,
      ], { stdio: ["ignore", "pipe", "ignore"] });
      curl.stdout?.on("data", (chunk: Buffer | string) => { if (output.length < 96) output += String(chunk); });
      const processResult = await waitForExit(curl, limitMs + 1_000);
      const sample = parseCompletedSpeedTest(output, processResult);
      if (sample) {
        const measuredSpeedKbps = Math.max(1, Math.round((sample.bytesPerSecond * 8) / 1000));
        speedKbps = Math.max(speedKbps ?? 0, measuredSpeedKbps);
      }
    }
    if (options.minSpeedKbps !== undefined && options.minSpeedKbps > 0 && (speedKbps ?? 0) < options.minSpeedKbps) {
      return { status: "failed", reason: "Download through the node failed or was too slow", probeUrl: verifiedProbeUrl };
    }
    return {
      status: "verified",
      reason: "At least one independent HTTPS 204 probe completed through the Xray VLESS outbound",
      probeUrl: verifiedProbeUrl,
      latencyMs,
      ...(speedKbps !== undefined ? { speedKbps } : {}),
    };
  } catch (error) {
    const message = error instanceof Error ? error.message : "Unknown Xray execution error";
    if (message.includes("ENOENT")) return { status: "unverified", reason: "Xray or curl binary is unavailable; no VLESS connection was verified", probeUrl };
    return { status: "failed", reason: `Xray verification failed: ${message}`, probeUrl };
  } finally {
    await stopChild(curl);
    await stopChild(xray);
    await rm(tempDir, { recursive: true, force: true });
  }
}
