import { tcpReachable } from "../server/vless/preflight";
import { appendFile, mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { refreshVlessPool, type VlessPoolSnapshot } from "../server/vless/refresh";
import { getVlessRegistryStore, type RegisteredVlessServer } from "../server/vless/registry-store";
import {
  createStaticVlessArtifacts,
  createUnavailableStaticVlessArtifacts,
  evaluatePreviousPoolRetention,
  getFreshPreviousPoolCount,
  hasNoEligibleVlessInputs,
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

/** Use only redacted metadata for the retention baseline; never reload old credentials. */
async function loadPreviousPublishedCount(
  statusUrl = process.env.SEMKAVPN_PREVIOUS_STATUS_URL,
): Promise<number> {
  let previousStatus: unknown;
  if (statusUrl?.startsWith("https://")) {
    try {
      const response = await fetch(statusUrl, { signal: AbortSignal.timeout(10_000) });
      if (response.ok) previousStatus = await response.json() as unknown;
    } catch {
      // An unavailable status baseline disables only the regression comparison.
    }
  }

  return getFreshPreviousPoolCount(previousStatus);
}

async function main(): Promise<void> {
  const generatedAt = new Date();
  let artifacts: ReturnType<typeof createStaticVlessArtifacts>;

  try {
    const registryStore = getVlessRegistryStore();
    const registeredServers = registryStore ? (await registryStore.load()).servers : [];
    const previousPoolCount = await loadPreviousPublishedCount();
    const snapshot = await refreshVlessPool(undefined, {
      preflight: (node) => tcpReachable(node),
      maxCandidates: Number(process.env.SEMKAVPN_MAX_CANDIDATES) || 300,
      maxPublished: Number(process.env.SEMKAVPN_MAX_PUBLISHED) || 60,
      verifyConcurrency: Number(process.env.SEMKAVPN_VERIFY_CONCURRENCY) || 10,
      registeredServers,
      registryStore: registryStore ?? undefined,
    });
    await reportRegisteredServers(snapshot, registeredServers);
    const retention = evaluatePreviousPoolRetention(previousPoolCount, snapshot.verifiedCount);
    const healthyArtifacts = createStaticVlessArtifacts(snapshot, new Date(), intervalMinutes);
    if (hasNoEligibleVlessInputs(snapshot)) {
      artifacts = createStaticVlessArtifacts(snapshot, new Date(), intervalMinutes, "no_eligible_inputs");
    } else if (retention.shouldBlockReplacement) {
      artifacts = createStaticVlessArtifacts(snapshot, new Date(), intervalMinutes, "previous_pool_retention_gate_failed");
    } else if (!healthyArtifacts.status.qualityGatePassed) {
      artifacts = createStaticVlessArtifacts(snapshot, new Date(), intervalMinutes, "verification_quality_gate_failed");
    } else {
      artifacts = healthyArtifacts;
    }
  } catch {
    // Error objects can contain URLs, credentials, or provider response data.
    // Publish only a safe failure code and an empty subscription.
    console.error("VLESS refresh failed; publishing a fail-closed empty snapshot.");
    artifacts = createUnavailableStaticVlessArtifacts("refresh_failed", new Date());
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
    availability: artifacts.status.stale ? "unavailable" : "ready",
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
