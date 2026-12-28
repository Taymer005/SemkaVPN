import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import {
  decodeSubscription,
  HAPP_PROFILE_TITLE_DIRECTIVE,
  HAPP_PROFILE_UPDATE_DIRECTIVE,
  HAPP_XRAY_TUN_DIRECTIVE,
} from "../server/vless/link";
import { MINIMUM_VLESS_VERIFICATION_RATE } from "../server/vless/refresh";

const MAX_RESPONSE_BYTES = 5 * 1024 * 1024;
const MAX_POOL_AGE_MS = 90 * 60_000;
const REQUEST_TIMEOUT_MS = 12_000;
const RETRY_ATTEMPTS = 8;
const RETRY_DELAY_MS = 4_000;

type JsonRecord = Record<string, unknown>;

function asRecord(value: unknown, label: string): JsonRecord {
  if (value === null || typeof value !== "object" || Array.isArray(value)) {
    throw new Error(`${label} must be a JSON object`);
  }
  return value as JsonRecord;
}

function stripFragment(uri: string): string {
  const index = uri.indexOf("#");
  return index < 0 ? uri : uri.slice(0, index);
}

function requireNonEmptyString(value: unknown, label: string): string {
  if (typeof value !== "string" || value.trim().length === 0) {
    throw new Error(`${label} is missing`);
  }
  return value;
}

export type LivePagesCheckResult = {
  checkedAt: string;
  availability: "ready" | "unavailable";
  verifiedCount: number;
  probePassedCount: number;
  probeCandidateCount: number;
};

const SAFE_REFRESH_ERROR_CODES = new Set([
  "refresh_failed",
  "no_eligible_inputs",
  "verification_quality_gate_failed",
  "previous_pool_retention_gate_failed",
]);
const PRIVATE_STATUS_KEYS = new Set([
  "uuid",
  "publickey",
  "shortid",
  "spiderx",
  "fingerprint",
  "tlsservername",
  "wshost",
  "path",
  "servicename",
  "alpn",
  "flow",
  "uri",
  "link",
  "credentials",
  "configuration",
  "password",
  "token",
  "secret",
  "privatekey",
]);

function assertNoPrivateStatusFields(value: unknown, path = "Public status"): void {
  if (Array.isArray(value)) {
    value.forEach((entry, index) => assertNoPrivateStatusFields(entry, `${path}[${index}]`));
    return;
  }
  if (value === null || typeof value !== "object") return;
  for (const [key, nested] of Object.entries(value as JsonRecord)) {
    const normalizedKey = key.replace(/[-_]/g, "").toLowerCase();
    if (PRIVATE_STATUS_KEYS.has(normalizedKey)) {
      throw new Error(`${path} contains a private VLESS configuration field`);
    }
    assertNoPrivateStatusFields(nested, `${path}.${key}`);
  }
}

export function validateLivePagesPayload(
  statusValue: unknown,
  automaticValue: unknown,
  subscriptionText: string,
  now = new Date(),
): LivePagesCheckResult {
  const status = asRecord(statusValue, "Public status");
  assertNoPrivateStatusFields(status);

  const checkedAt = requireNonEmptyString(status.checkedAt, "Public status checkedAt");
  const checkedAtMs = Date.parse(checkedAt);
  const ageMs = now.getTime() - checkedAtMs;
  if (!Number.isFinite(checkedAtMs) || ageMs < -60_000 || ageMs > MAX_POOL_AGE_MS) {
    throw new Error("Published pool timestamp is invalid, future-dated, or older than 90 minutes");
  }

  if (status.stale === true) {
    if (
      typeof status.lastError !== "string" ||
      !SAFE_REFRESH_ERROR_CODES.has(status.lastError) ||
      status.qualityGatePassed !== false ||
      status.verifiedCount !== 0 ||
      !Array.isArray(status.servers) ||
      status.servers.length !== 0 ||
      status.fastest !== null ||
      automaticValue !== null ||
      subscriptionText !== ""
    ) {
      throw new Error("Stale Pages artifacts must expose only an empty, redacted subscription and a safe failure code");
    }
    return {
      checkedAt,
      availability: "unavailable",
      verifiedCount: 0,
      probePassedCount: 0,
      probeCandidateCount: 0,
    };
  }

  if (status.stale !== false) throw new Error("Published status has no valid stale flag");
  if (status.qualityGatePassed !== true) throw new Error("Published pool did not pass the verification quality gate");
  if (status.lastError !== null) throw new Error("Published status reports a refresh error");
  const automatic = asRecord(automaticValue, "Automatic selection");

  const verificationRate = status.verificationRate;
  const minimumVerificationRate = status.minimumVerificationRate;
  const probePassedCount = status.probePassedCount;
  const probeCandidateCount = status.probeCandidateCount;
  if (
    typeof verificationRate !== "number" ||
    !Number.isFinite(verificationRate) ||
    typeof minimumVerificationRate !== "number" ||
    !Number.isFinite(minimumVerificationRate) ||
    minimumVerificationRate < MINIMUM_VLESS_VERIFICATION_RATE ||
    verificationRate <= MINIMUM_VLESS_VERIFICATION_RATE ||
    verificationRate < minimumVerificationRate ||
    typeof probePassedCount !== "number" ||
    !Number.isInteger(probePassedCount) ||
    probePassedCount <= 0 ||
    typeof probeCandidateCount !== "number" ||
    !Number.isInteger(probeCandidateCount) ||
    probeCandidateCount < probePassedCount
  ) {
    throw new Error("Published Xray verification counters are inconsistent");
  }

  const verifiedCount = status.verifiedCount;
  const serversValue = status.servers;
  if (
    typeof verifiedCount !== "number" ||
    !Number.isInteger(verifiedCount) ||
    verifiedCount <= 0 ||
    !Array.isArray(serversValue) ||
    serversValue.length !== verifiedCount
  ) {
    throw new Error("Published verified-node count does not match server metadata");
  }

  const servers = serversValue.map((value, index) => asRecord(value, `Server metadata #${index + 1}`));
  const allowedServerKeys = new Set(["id", "label", "address", "country", "latencyMs", "speedKbps", "sourceId", "checkedAt"]);
  if (servers.some((server) => Object.keys(server).some((key) => !allowedServerKeys.has(key)))) {
    throw new Error("Public server metadata contains fields outside the redacted status schema");
  }
  const ids = servers.map((server, index) => requireNonEmptyString(server.id, `Server #${index + 1} id`));
  if (new Set(ids).size !== ids.length) throw new Error("Published server metadata contains duplicate IDs");
  if (servers.some((server) => "uuid" in server || "publicKey" in server || "shortId" in server)) {
    throw new Error("Public status leaks private VLESS configuration fields");
  }

  const fastest = asRecord(status.fastest, "Fastest-node metadata");
  const allowedFastestKeys = new Set(["id", "label", "address", "country", "latencyMs", "speedKbps"]);
  if (Object.keys(fastest).some((key) => !allowedFastestKeys.has(key))) {
    throw new Error("Fastest-node metadata contains fields outside the redacted status schema");
  }
  const automaticServer = asRecord(automatic.server, "Automatic server");
  if (automatic.selection !== "fastest-verified") {
    throw new Error("Automatic selection is not marked as fastest-verified");
  }
  if (fastest.id !== ids[0] || automaticServer.id !== ids[0]) {
    throw new Error("Fastest selection does not match the first published server");
  }

  const automaticUri = requireNonEmptyString(automaticServer.uri, "Automatic VLESS URI");
  let automaticUrl: URL;
  try {
    automaticUrl = new URL(automaticUri);
  } catch {
    throw new Error("Automatic VLESS URI is invalid");
  }
  if (automaticUrl.protocol !== "vless:" || !automaticUrl.username || !automaticUrl.hostname || !automaticUrl.port) {
    throw new Error("Automatic selection does not contain a complete VLESS URI");
  }
  if (automaticServer.label !== "SemkaVPN - Auto") {
    throw new Error("Automatic selection is missing the SemkaVPN alias");
  }

  let entries: string[];
  try {
    entries = decodeSubscription(subscriptionText);
  } catch {
    throw new Error("Published HAPP subscription is not canonical base64");
  }

  if (
    entries[0] !== HAPP_PROFILE_TITLE_DIRECTIVE ||
    entries[1] !== HAPP_PROFILE_UPDATE_DIRECTIVE ||
    entries[2] !== HAPP_XRAY_TUN_DIRECTIVE
  ) {
    throw new Error("Published HAPP subscription is missing the required profile directives");
  }

  const links = entries.slice(3);
  if (links.length !== verifiedCount || links.some((entry) => !entry.startsWith("vless://"))) {
    throw new Error("HAPP subscription entries do not match the verified-node count");
  }
  if (stripFragment(links[0]) !== stripFragment(automaticUri)) {
    throw new Error("First HAPP subscription entry is not the selected fastest node");
  }

  for (let index = 0; index < links.length; index += 1) {
    let link: URL;
    try {
      link = new URL(links[index]);
    } catch {
      throw new Error(`HAPP subscription entry #${index + 1} is not a valid URL`);
    }
    if (link.protocol !== "vless:" || !link.username || !link.hostname || !link.port) {
      throw new Error(`HAPP subscription entry #${index + 1} is not a complete VLESS URI`);
    }
    const label = decodeURIComponent(link.hash.slice(1));
    if (label !== servers[index].label) {
      throw new Error(`HAPP subscription label #${index + 1} does not match public status metadata`);
    }
  }

  return {
    checkedAt,
    availability: "ready",
    verifiedCount,
    probePassedCount,
    probeCandidateCount,
  };
}

async function fetchText(url: string, fetchImpl: typeof fetch): Promise<string> {
  const response = await fetchImpl(url, {
    headers: { accept: "application/json, text/plain;q=0.9, */*;q=0.8" },
    cache: "no-store",
    redirect: "follow",
    signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
  });
  if (!response.ok) throw new Error(`GET ${new URL(url).pathname} returned HTTP ${response.status}`);

  const contentLength = Number(response.headers.get("content-length") ?? 0);
  if (contentLength > MAX_RESPONSE_BYTES) throw new Error(`GET ${new URL(url).pathname} exceeded the response-size limit`);

  const text = await response.text();
  if (Buffer.byteLength(text, "utf8") > MAX_RESPONSE_BYTES) {
    throw new Error(`GET ${new URL(url).pathname} exceeded the response-size limit`);
  }
  return text;
}

function parseJson(text: string, label: string): unknown {
  try {
    return JSON.parse(text) as unknown;
  } catch {
    throw new Error(`${label} is not valid JSON`);
  }
}

export async function checkLivePages(
  pageUrl: string,
  fetchImpl: typeof fetch = fetch,
  attempts = RETRY_ATTEMPTS,
  retryDelayMs = RETRY_DELAY_MS,
): Promise<LivePagesCheckResult & { attempts: number }> {
  let base: URL;
  try {
    base = new URL(pageUrl);
  } catch {
    throw new Error("GitHub Pages URL is invalid");
  }
  if (base.protocol !== "https:" || base.username || base.password || base.search || base.hash) {
    throw new Error("GitHub Pages URL must be a public HTTPS URL without credentials, query, or fragment");
  }
  if (!base.pathname.endsWith("/")) base.pathname += "/";

  const statusUrl = new URL("api/vless/status.json", base).toString();
  const autoUrl = new URL("api/vless/auto.json", base).toString();
  const subscriptionUrl = new URL("sub/auto.txt", base).toString();
  let lastError = "Public Pages endpoints are not available";

  for (let attempt = 1; attempt <= Math.max(1, Math.floor(attempts)); attempt += 1) {
    try {
      const [statusText, autoText, subscriptionText] = await Promise.all([
        fetchText(statusUrl, fetchImpl),
        fetchText(autoUrl, fetchImpl),
        fetchText(subscriptionUrl, fetchImpl),
      ]);
      const result = validateLivePagesPayload(
        parseJson(statusText, "Public status"),
        parseJson(autoText, "Automatic selection"),
        subscriptionText,
      );
      return { ...result, attempts: attempt };
    } catch (error) {
      lastError = error instanceof Error ? error.message : "Unknown public Pages verification error";
      if (attempt < attempts) {
        await new Promise((resolveDelay) => setTimeout(resolveDelay, retryDelayMs));
      }
    }
  }

  throw new Error(`Live GitHub Pages verification failed after ${attempts} attempts: ${lastError}`);
}

const entryPath = process.argv[1] ? resolve(process.argv[1]) : "";
if (entryPath && entryPath === resolve(fileURLToPath(import.meta.url))) {
  const pageUrl = process.env.SEMKAVPN_PAGES_URL;
  if (!pageUrl) {
    console.error("Set SEMKAVPN_PAGES_URL to the deployed GitHub Pages URL.");
    process.exitCode = 2;
  } else {
    checkLivePages(pageUrl)
      .then((result) => {
        console.log(JSON.stringify({
          livePages: "ok",
          availability: result.availability,
          verifiedCount: result.verifiedCount,
          probePassedCount: result.probePassedCount,
          probeCandidateCount: result.probeCandidateCount,
          checkedAt: result.checkedAt,
          attempts: result.attempts,
        }));
      })
      .catch((error: unknown) => {
        console.error("Live GitHub Pages verification failed:", error instanceof Error ? error.message : "unknown error");
        process.exitCode = 1;
      });
  }
}
