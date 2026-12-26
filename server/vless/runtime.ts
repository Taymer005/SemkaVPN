import { compareByPerformance } from "./ranking";
import { vlessNodeKey } from "./ingest";
import { isPublicIpAddress } from "./geo";
import { buildSubscription, buildVlessLink, getSemkaVpnAutoNode, renameVlessServersByCountry, validateVlessNode } from "./link";
import { createVlessPoolStore, type VlessPoolStore } from "./persistence";
import { refreshVlessPool, type VerifiedVlessNode, type VlessPoolSnapshot } from "./refresh";
import type { RegisteredServerDiagnostic } from "./registry-check";
import { getVlessRegistryStore, type RegisteredVlessServer } from "./registry-store";

const MAX_POOL_AGE_MS = 90 * 60_000;

const EMPTY_POOL: VlessPoolSnapshot = {
  checkedAt: "",
  durationMs: 0,
  sourceDiagnostics: [],
  sourceCount: 0,
  enabledSourceCount: 0,
  fetchedSourceCount: 0,
  candidateCount: 0,
  deduplicatedCount: 0,
  geolocatedCount: 0,
  verifiedCount: 0,
  rejectedCount: 0,
  fastest: null,
  servers: [],
  subscription: "",
};

let currentPool: VlessPoolSnapshot = EMPTY_POOL;
let lastSuccessfulPool: VlessPoolSnapshot | null = null;
let lastError: string | null = null;
let refreshInFlight: Promise<VlessPoolSnapshot> | null = null;
let refreshTimer: NodeJS.Timeout | null = null;
let runtimeGeneration = 0;
let runtimeStarted = false;
let consecutiveFailures = 0;
let lastAttemptStartedAt: string | null = null;
let nextRefreshAt: string | null = null;
let poolStore: VlessPoolStore | null = null;
let poolStorePath: string | undefined;
let knownRegistryServerIds: ReadonlySet<string> = new Set();
let knownVerifiedRegistryServerIds: ReadonlySet<string> = new Set();
let activeRegistryServerIds: ReadonlySet<string> = new Set();
let revokedRegistryServerIds = new Set<string>();
let registryRevision = 0;

function getPoolStore(): VlessPoolStore | null {
  const path = process.env.SEMKAVPN_VLESS_STATE_FILE?.trim();
  if (path !== poolStorePath) {
    poolStorePath = path;
    poolStore = path ? createVlessPoolStore(path) : null;
  }
  return poolStore;
}

function filterPoolByRegistryIds(
  snapshot: VlessPoolSnapshot,
  allowedIds: ReadonlySet<string>,
  knownIds: ReadonlySet<string> = allowedIds,
): VlessPoolSnapshot {
  const servers = snapshot.servers.filter((node) =>
    !node.sourceId.startsWith("registry:") || allowedIds.has(node.sourceId.slice("registry:".length)));
  servers.sort(compareByPerformance);
  const diagnostics = snapshot.registeredDiagnostics?.filter((diagnostic) => knownIds.has(diagnostic.serverId));
  const registeredServers = servers.filter((node) => node.sourceId.startsWith("registry:"));
  return {
    ...snapshot,
    servers,
    fastest: servers[0] ?? null,
    verifiedCount: servers.length,
    subscription: buildSubscription(servers),
    ...(snapshot.registeredServerCount !== undefined ? { registeredServerCount: knownIds.size } : {}),
    ...(snapshot.registeredCandidateCount !== undefined ? {
      registeredCandidateCount: diagnostics ? diagnostics.filter((diagnostic) => diagnostic.state !== "disabled").length : 0,
    } : {}),
    ...(snapshot.registeredVerifiedCount !== undefined ? { registeredVerifiedCount: registeredServers.length } : {}),
    ...(snapshot.registeredDiagnostics !== undefined ? { registeredDiagnostics: diagnostics ?? [] } : {}),
  };
}

function updateRegistryIndexes(serverIds: readonly string[], verifiedServerIds: readonly string[]): void {
  knownRegistryServerIds = new Set(serverIds);
  knownVerifiedRegistryServerIds = new Set(verifiedServerIds);
  for (const id of revokedRegistryServerIds) {
    if (!knownRegistryServerIds.has(id)) revokedRegistryServerIds.delete(id);
  }
  activeRegistryServerIds = new Set(
    [...knownVerifiedRegistryServerIds].filter((id) => knownRegistryServerIds.has(id) && !revokedRegistryServerIds.has(id)),
  );
}

export function syncVlessRegistry(serverIds: readonly string[], verifiedServerIds: readonly string[] = []): void {
  registryRevision += 1;
  updateRegistryIndexes(serverIds, verifiedServerIds);
  currentPool = filterPoolByRegistryIds(currentPool, activeRegistryServerIds, knownRegistryServerIds);
  if (lastSuccessfulPool) lastSuccessfulPool = filterPoolByRegistryIds(lastSuccessfulPool, activeRegistryServerIds, knownRegistryServerIds);
}

export async function publishVerifiedRegisteredServer(
  serverId: string,
  node: VerifiedVlessNode,
  registeredServers: readonly RegisteredVlessServer[],
): Promise<void> {
  const revision = registryRevision;
  const registered = registeredServers.find((server) => server.id === serverId);
  if (
    !registered ||
    registered.status !== "verified" ||
    !activeRegistryServerIds.has(serverId) ||
    revokedRegistryServerIds.has(serverId) ||
    node.sourceId !== `registry:${serverId}` ||
    !node.verified ||
    !node.healthy ||
    !isPublicIpAddress(node.address) ||
    !/^[A-Z]{2}$/.test(node.country) ||
    node.country === "RU" ||
    node.country === "BY" ||
    registered.deniedRegions.includes(node.country) ||
    !Number.isFinite(Date.parse(node.checkedAt)) ||
    typeof node.latencyMs !== "number" ||
    !Number.isFinite(node.latencyMs) ||
    node.latencyMs < 0 ||
    validateVlessNode(node).length > 0
  ) {
    return;
  }

  const base = isCurrentPoolFresh()
    ? currentPool
    : { ...EMPTY_POOL, checkedAt: node.checkedAt };
  const key = vlessNodeKey(node);
  const servers = [
    ...base.servers.filter((candidate) =>
      candidate.sourceId !== node.sourceId && vlessNodeKey(candidate) !== key),
    node,
  ];
  servers.sort(compareByPerformance);
  const registeredDiagnostics: RegisteredServerDiagnostic[] = registeredServers.map((server) => ({
    serverId: server.id,
    state: server.status,
    reasonCode: server.id === serverId ? "ok" : null,
    lastCheckedAt: server.lastCheckedAt,
    latencyMs: server.latencyMs,
    country: server.country,
  }));
  const next: VlessPoolSnapshot = {
    ...base,
    checkedAt: base.checkedAt && Date.parse(base.checkedAt) > Date.parse(node.checkedAt)
      ? base.checkedAt
      : node.checkedAt,
    candidateCount: Math.max(base.candidateCount, servers.length),
    geolocatedCount: Math.max(base.geolocatedCount, servers.length),
    verifiedCount: servers.length,
    fastest: servers[0] ?? null,
    servers,
    subscription: buildSubscription(servers),
    registeredServerCount: registeredServers.length,
    registeredCandidateCount: registeredDiagnostics.filter((diagnostic) => diagnostic.state !== "disabled").length,
    registeredVerifiedCount: servers.filter((candidate) => candidate.sourceId.startsWith("registry:")).length,
    registeredDiagnostics,
  };

  if (revision !== registryRevision) return;
  const store = getPoolStore();
  if (store) await store.save(next);
  if (revision === registryRevision) currentPool = next;
}

export function invalidateVlessRegistryServer(serverId: string): void {
  revokedRegistryServerIds.add(serverId);
  syncVlessRegistry(
    [...knownRegistryServerIds],
    [...knownVerifiedRegistryServerIds].filter((id) => id !== serverId),
  );
}

function isCurrentPoolFresh(): boolean {
  if (!currentPool.checkedAt) return false;
  const checkedAt = Date.parse(currentPool.checkedAt);
  const ageMs = Date.now() - checkedAt;
  return Number.isFinite(checkedAt) && ageMs >= 0 && ageMs <= MAX_POOL_AGE_MS;
}

export async function refreshVlessRuntime(): Promise<VlessPoolSnapshot> {
  if (refreshInFlight) return refreshInFlight;
  lastAttemptStartedAt = new Date().toISOString();
  const revision = registryRevision;
  const flight = (async () => {
    const registryStore = getVlessRegistryStore();
    const registeredServers = registryStore ? (await registryStore.load()).servers : [];
    if (revision !== registryRevision) throw new Error("VLESS registry changed during refresh");
    updateRegistryIndexes(
      registeredServers.map((server) => server.id),
      registeredServers.filter((server) => server.status === "verified").map((server) => server.id),
    );
    currentPool = filterPoolByRegistryIds(currentPool, activeRegistryServerIds, knownRegistryServerIds);
    if (lastSuccessfulPool) {
      lastSuccessfulPool = filterPoolByRegistryIds(lastSuccessfulPool, activeRegistryServerIds, knownRegistryServerIds);
    }
    return refreshVlessPool(undefined, { registeredServers, registryStore: registryStore ?? undefined });
  })()
    .then(async (snapshot) => {
      if (revision !== registryRevision) throw new Error("VLESS registry changed during refresh");
      const verifiedIds = new Set(
        snapshot.servers
          .filter((node) => node.sourceId.startsWith("registry:"))
          .map((node) => node.sourceId.slice("registry:".length)),
      );
      for (const id of verifiedIds) {
        if (knownRegistryServerIds.has(id)) revokedRegistryServerIds.delete(id);
      }
      knownVerifiedRegistryServerIds = new Set(
        [...knownRegistryServerIds].filter((id) => verifiedIds.has(id)),
      );
      activeRegistryServerIds = new Set(
        [...knownVerifiedRegistryServerIds].filter((id) => !revokedRegistryServerIds.has(id)),
      );
      const filtered = filterPoolByRegistryIds(snapshot, activeRegistryServerIds, knownRegistryServerIds);
      const store = getPoolStore();
      if (store) await store.save(filtered);
      if (revision !== registryRevision) throw new Error("VLESS registry changed during refresh");
      const latest = filterPoolByRegistryIds(filtered, activeRegistryServerIds, knownRegistryServerIds);
      currentPool = latest;
      lastSuccessfulPool = latest;
      lastError = null;
      return latest;
    })
    .catch((error) => {
      if (revision === registryRevision) currentPool = EMPTY_POOL;
      lastError = error instanceof Error ? error.message : "VLESS refresh failed";
      throw error;
    });
  refreshInFlight = flight;
  void flight.then(
    () => { if (refreshInFlight === flight) refreshInFlight = null; },
    () => { if (refreshInFlight === flight) refreshInFlight = null; },
  );
  return flight;
}

async function restoreVlessRuntime(): Promise<void> {
  const revision = registryRevision;
  const registryStore = getVlessRegistryStore();
  const registeredServers = registryStore ? (await registryStore.load()).servers : [];
  if (revision !== registryRevision) return;
  updateRegistryIndexes(
    registeredServers.map((server) => server.id),
    registeredServers.filter((server) => server.status === "verified").map((server) => server.id),
  );
  const store = getPoolStore();
  if (!store) return;
  const restored = await store.load();
  if (!restored || revision !== registryRevision) return;
  const filtered = filterPoolByRegistryIds(restored, activeRegistryServerIds, knownRegistryServerIds);
  const currentTime = Date.parse(currentPool.checkedAt);
  const restoredTime = Date.parse(filtered.checkedAt);
  if (!currentPool.checkedAt || restoredTime > currentTime) {
    currentPool = filtered;
    lastSuccessfulPool = filtered;
  }
}

export function startVlessRefreshRuntime(intervalMinutes = 60): () => void {
  if (!Number.isInteger(intervalMinutes) || intervalMinutes < 1 || intervalMinutes > 1440) {
    throw new Error("VLESS refresh interval must be an integer from 1 to 1440 minutes");
  }
  if (runtimeStarted) return () => stopVlessRefreshRuntime();
  runtimeStarted = true;
  const generation = ++runtimeGeneration;
  const intervalMs = Math.max(1, Math.floor(intervalMinutes)) * 60_000;

  const scheduleNext = (delayMs = intervalMs) => {
    if (runtimeGeneration !== generation) return;
    nextRefreshAt = new Date(Date.now() + delayMs).toISOString();
    refreshTimer = setTimeout(() => {
      refreshTimer = null;
      nextRefreshAt = null;
      void runCycle();
    }, delayMs);
    refreshTimer.unref?.();
  };

  const runCycle = async () => {
    let succeeded = false;
    try {
      await refreshVlessRuntime();
      succeeded = true;
      consecutiveFailures = 0;
    } catch (error) {
      consecutiveFailures = Math.min(consecutiveFailures + 1, 7);
      console.error("[SemkaVPN] VLESS refresh failed:", error);
    } finally {
      // Successful cycles stay hourly. Failures use bounded exponential backoff
      // (1, 2, 4, 8, 16, 32, then at most 60 minutes) instead of waiting an hour
      // after a temporary source or GeoIP outage. Cycles never overlap.
      const retryDelayMs = Math.min(intervalMs, 60_000 * 2 ** Math.max(0, consecutiveFailures - 1));
      scheduleNext(succeeded ? intervalMs : retryDelayMs);
    }
  };

  void (async () => {
    try {
      await restoreVlessRuntime();
    } catch (error) {
      console.error("[SemkaVPN] VLESS state restore failed:", error);
    }
    if (runtimeGeneration === generation) await runCycle();
  })();
  return () => stopVlessRefreshRuntime();
}

export function stopVlessRefreshRuntime(): void {
  runtimeStarted = false;
  consecutiveFailures = 0;
  nextRefreshAt = null;
  runtimeGeneration += 1;
  if (refreshTimer) clearTimeout(refreshTimer);
  refreshTimer = null;
}

export async function shutdownVlessRefreshRuntime(): Promise<void> {
  stopVlessRefreshRuntime();
  if (refreshInFlight) await refreshInFlight.catch(() => undefined);
}

export function getVlessRuntimeStatus() {
  const fresh = isCurrentPoolFresh();
  const checkedAtMs = Date.parse(currentPool.checkedAt);
  const snapshotAgeMs = currentPool.checkedAt && Number.isFinite(checkedAtMs) ? Date.now() - checkedAtMs : null;
  const lastSuccessfulCheckedAtMs = lastSuccessfulPool ? Date.parse(lastSuccessfulPool.checkedAt) : Number.NaN;
  const lastKnownSnapshotAgeMs = lastSuccessfulPool && Number.isFinite(lastSuccessfulCheckedAtMs)
    ? Date.now() - lastSuccessfulCheckedAtMs
    : null;
  const diagnosticPool = fresh ? currentPool : lastSuccessfulPool;
  const autoNode = fresh ? getSemkaVpnAutoNode(currentPool.servers) : null;
  return {
    checkedAt: currentPool.checkedAt || null,
    snapshotAgeMs,
    lastSuccessfulRefreshAt: lastSuccessfulPool?.checkedAt || null,
    lastKnownSnapshotAgeMs,
    lastKnownVerifiedCount: lastSuccessfulPool?.verifiedCount ?? 0,
    persistenceEnabled: Boolean(getPoolStore()),
    registryPersistenceEnabled: Boolean(getVlessRegistryStore()),
    stale: !fresh,
    lastAttemptStartedAt,
    nextRefreshAt,
    refreshInProgress: Boolean(refreshInFlight),
    consecutiveFailures,
    lastRefreshDurationMs: diagnosticPool?.durationMs ?? 0,
    sourceDiagnostics: diagnosticPool?.sourceDiagnostics ?? [],
    sourceCount: diagnosticPool?.sourceCount ?? 0,
    enabledSourceCount: diagnosticPool?.enabledSourceCount ?? 0,
    fetchedSourceCount: fresh ? currentPool.fetchedSourceCount : 0,
    candidateCount: fresh ? currentPool.candidateCount : 0,
    linksFound: fresh ? currentPool.linksFound ?? currentPool.candidateCount : 0,
    parsedCount: fresh ? currentPool.parsedCount ?? currentPool.candidateCount : 0,
    duplicateCount: fresh ? currentPool.duplicateCount ?? 0 : 0,
    parseRejectedCount: fresh ? currentPool.parseRejectedCount ?? 0 : 0,
    parseRejectionReasons: fresh ? currentPool.parseRejectionReasons ?? {} : {},
    geolocatedCount: fresh ? currentPool.geolocatedCount : 0,
    verifiedCount: fresh ? currentPool.verifiedCount : 0,
    rejectedCount: diagnosticPool?.rejectedCount ?? 0,
    registeredServerCount: diagnosticPool?.registeredServerCount ?? 0,
    registeredCandidateCount: fresh ? currentPool.registeredCandidateCount ?? 0 : 0,
    registeredVerifiedCount: fresh ? currentPool.registeredVerifiedCount ?? 0 : 0,
    registeredDiagnostics: fresh ? currentPool.registeredDiagnostics ?? [] : diagnosticPool?.registeredDiagnostics ?? [],
    lastError,
    fastest: autoNode ? {
      id: autoNode.id,
      label: autoNode.label,
      address: autoNode.address,
      country: autoNode.country ?? "XX",
      latencyMs: autoNode.latencyMs ?? 0,
      speedKbps: autoNode.speedKbps,
    } : null,
    servers: fresh ? renameVlessServersByCountry(currentPool.servers).map((node) => ({
      id: node.id,
      label: node.label,
      address: node.address,
      country: node.country,
      latencyMs: node.latencyMs,
      speedKbps: node.speedKbps,
      sourceId: node.sourceId,
      checkedAt: node.checkedAt,
    })) : [],
  };
}

export function getVlessAutoServer() {
  if (!isCurrentPoolFresh()) return null;
  const node = getSemkaVpnAutoNode(currentPool.servers);
  if (!node) return null;
  return {
    selection: "fastest-verified",
    checkedAt: currentPool.checkedAt,
    server: {
      id: node.id,
      label: node.label,
      address: node.address,
      country: node.country,
      latencyMs: node.latencyMs,
      speedKbps: node.speedKbps,
      uri: buildVlessLink(node),
    },
  };
}

export function getVlessSubscription(): string {
  return isCurrentPoolFresh() ? currentPool.subscription : "";
}
