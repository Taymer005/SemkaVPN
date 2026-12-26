import { decodeSubscription } from "../server/vless/link";
import { endpointKey, endpointPreferenceKey, tcpReachable } from "../server/vless/preflight";
import { appendFile, mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { refreshVlessPool, type VlessPoolSnapshot } from "../server/vless/refresh";
import { getVlessRegistryStore, type RegisteredVlessServer } from "../server/vless/registry-store";
import {
  createStaticVlessArtifacts,
  createUnavailableStaticVlessArtifacts,
} from "../server/vless/static-publish";

const output = join(process.cwd(), "dist", "public");
const intervalValue = Number(process.env.SEMKAVPN_VLESS_REFRESH_MINUTES ?? "60");
const intervalMinutes = Number.isInteger(intervalValue) && intervalValue >= 1 && intervalValue <= 1440
  ? intervalValue
  : 60;

/** Per-server outcome for the owner. Labels and reason codes only: never links or UUIDs. */
async function reportRegisteredServers(snapshot: VlessPoolSnapshot, servers: readonly RegisteredVlessServer[]): Promise<void> {
  const rows = servers.map((server) => {
    const diagnostic = snapshot.registeredDiagnostics?.find((entry) => entry.serverId === server.id);
    const node = snapshot.servers.find((entry) => entry.sourceId === `registry:${server.id}`);
    return {
      server: server.label.replace(/[^\p{L}\p{N} ._@·-]/gu, ""),
      state: diagnostic?.state ?? "not checked",
      reason: diagnostic?.reasonCode ?? "-",
      country: diagnostic?.country ?? "-",
      latencyMs: diagnostic?.latencyMs ?? "-",
      speedMbps: node?.speedKbps ? Math.round(node.speedKbps / 100) / 10 : "-",
    };
  });
  console.log(`Operator servers submitted: ${servers.length}, working: ${snapshot.registeredVerifiedCount ?? 0}`);
  for (const row of rows) console.log(JSON.stringify(row));
  if (process.env.GITHUB_STEP_SUMMARY) {
    const table = [
      `### Operator servers: ${snapshot.registeredVerifiedCount ?? 0} working of ${servers.length}`,
      "| Server | State | Reason | Country | Latency, ms | Speed, Mbit/s |",
      "| --- | --- | --- | --- | --- | --- |",
      ...rows.map((row) => `| ${row.server} | ${row.state} | ${row.reason} | ${row.country} | ${row.latencyMs} | ${row.speedMbps} |`),
    ].join("\n");
    await appendFile(process.env.GITHUB_STEP_SUMMARY, `${table}\n`, "utf8");
  }
}

/** Endpoints from the currently published subscription, so working servers are rechecked first. */
async function loadPreviousEndpoints(url = process.env.SEMKAVPN_PREVIOUS_SUBSCRIPTION_URL): Promise<Set<string>> {
  const keys = new Set<string>();
  if (!url?.startsWith("https://")) return keys;
  try {
    const response = await fetch(url, { signal: AbortSignal.timeout(10_000) });
    if (!response.ok) return keys;
    for (const line of decodeSubscription(await response.text())) {
      if (!line.startsWith("vless://")) continue;
      const link = new URL(line);
      const previousEndpoint = { uuid: decodeURIComponent(link.username), address: link.hostname, port: Number(link.port) };
      keys.add(endpointKey(previousEndpoint));
      keys.add(endpointPreferenceKey({
        ...previousEndpoint,
        network: link.searchParams.get("type") ?? "tcp",
        security: link.searchParams.get("security") ?? "none",
        tlsServerName: link.searchParams.get("sni") ?? link.searchParams.get("host") ?? undefined,
        wsHost: link.searchParams.get("host") ?? undefined,
        path: link.searchParams.get("path") ?? undefined,
        serviceName: link.searchParams.get("serviceName") ?? undefined,
        publicKey: link.searchParams.get("pbk") ?? undefined,
        shortId: link.searchParams.get("sid") ?? undefined,
        spiderX: link.searchParams.get("spx") ?? undefined,
        fingerprint: link.searchParams.get("fp") ?? undefined,
        alpn: link.searchParams.get("alpn") ?? undefined,
        flow: link.searchParams.get("flow") ?? undefined,
      }));
    }
  } catch {
    // The first deployment has nothing to reuse.
  }
  return keys;
}

async function main(): Promise<void> {
  const generatedAt = new Date();
  let artifacts;

  try {
    const registryStore = getVlessRegistryStore();
    const registeredServers = registryStore ? (await registryStore.load()).servers : [];
    const snapshot = await refreshVlessPool(undefined, {
      preflight: (node) => tcpReachable(node),
      preferred: await loadPreviousEndpoints(),
      maxCandidates: Number(process.env.SEMKAVPN_MAX_CANDIDATES) || 300,
      maxPublished: Number(process.env.SEMKAVPN_MAX_PUBLISHED) || 60,
      verifyConcurrency: Number(process.env.SEMKAVPN_VERIFY_CONCURRENCY) || 10, registeredServers, registryStore: registryStore ?? undefined });
    await reportRegisteredServers(snapshot, registeredServers);
    artifacts = createStaticVlessArtifacts(snapshot, new Date(), intervalMinutes);
  } catch (error) {
    const reason = error instanceof Error ? error.message : "VLESS refresh failed";
    artifacts = createUnavailableStaticVlessArtifacts(reason);
  }

  if (!artifacts.status.qualityGatePassed && process.env.SEMKAVPN_ALLOW_LOW_VERIFICATION_RATE !== "true") {
    throw new Error(
      `VLESS publication blocked: ${artifacts.status.probePassedCount}/${artifacts.status.probeCandidateCount} Xray checks passed; ` +
      `at least 30% is required. The existing GitHub Pages subscription is left untouched.`,
    );
  }

  await Promise.all([
    mkdir(join(output, "api", "vless"), { recursive: true }),
    mkdir(join(output, "sub"), { recursive: true }),
  ]);
  await Promise.all([
    writeFile(join(output, "api", "vless", "status.json"), JSON.stringify(artifacts.status, null, 2), "utf8"),
    writeFile(join(output, "api", "vless", "auto.json"), JSON.stringify(artifacts.auto, null, 2), "utf8"),
    writeFile(join(output, "sub", "auto.txt"), artifacts.subscription, "utf8"),
    writeFile(join(output, ".nojekyll"), "", "utf8"),
  ]);

  console.log(JSON.stringify({
    generatedAt: generatedAt.toISOString(),
    sourceCount: artifacts.status.sourceCount,
    enabledSourceCount: artifacts.status.enabledSourceCount,
    fetchedSourceCount: artifacts.status.fetchedSourceCount,
    candidates: artifacts.status.candidateCount,
    verified: artifacts.status.verifiedCount,
    rejected: artifacts.status.rejectedCount,
    sourceDiagnostics: artifacts.status.sourceDiagnostics.map(({ id, state, fetched, candidateCount, rejectedCount, geolocatedCount, verifiedCount, verificationFailureReasons, reason }) => ({
      id, state, fetched, candidateCount, rejectedCount, geolocatedCount, verifiedCount, verificationFailureReasons, reason,
    })),
    lastError: artifacts.status.lastError,
  }));
}

main().catch((error) => {
  console.error("Unable to write static VLESS artifacts:", error instanceof Error ? error.message : "unknown error");
  process.exitCode = 1;
});
