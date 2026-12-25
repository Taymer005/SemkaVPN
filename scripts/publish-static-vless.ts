import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { refreshVlessPool } from "../server/vless/refresh";
import { getVlessRegistryStore } from "../server/vless/registry-store";
import {
  createStaticVlessArtifacts,
  createUnavailableStaticVlessArtifacts,
} from "../server/vless/static-publish";

const output = join(process.cwd(), "dist", "public");
const intervalValue = Number(process.env.SEMKAVPN_VLESS_REFRESH_MINUTES ?? "60");
const intervalMinutes = Number.isInteger(intervalValue) && intervalValue >= 1 && intervalValue <= 1440
  ? intervalValue
  : 60;

async function main(): Promise<void> {
  const generatedAt = new Date();
  let artifacts;

  try {
    const registryStore = getVlessRegistryStore();
    const registeredServers = registryStore ? (await registryStore.load()).servers : [];
    const snapshot = await refreshVlessPool(undefined, { registeredServers, registryStore: registryStore ?? undefined });
    artifacts = createStaticVlessArtifacts(snapshot, new Date(), intervalMinutes);
  } catch (error) {
    const reason = error instanceof Error ? error.message : "VLESS refresh failed";
    artifacts = createUnavailableStaticVlessArtifacts(reason);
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
