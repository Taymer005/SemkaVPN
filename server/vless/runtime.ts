import { buildVlessLink } from "./link";
import { refreshVlessPool, type VlessPoolSnapshot } from "./refresh";

const MAX_POOL_AGE_MS = 90 * 60_000;

const EMPTY_POOL: VlessPoolSnapshot = {
  checkedAt: "",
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
let lastError: string | null = null;
let refreshInFlight: Promise<VlessPoolSnapshot> | null = null;
let refreshTimer: NodeJS.Timeout | null = null;
let runtimeGeneration = 0;
let runtimeStarted = false;

function isCurrentPoolFresh(): boolean {
  if (!currentPool.checkedAt) return false;
  const checkedAt = Date.parse(currentPool.checkedAt);
  const ageMs = Date.now() - checkedAt;
  return Number.isFinite(checkedAt) && ageMs >= 0 && ageMs <= MAX_POOL_AGE_MS;
}

export async function refreshVlessRuntime(): Promise<VlessPoolSnapshot> {
  if (refreshInFlight) return refreshInFlight;
  refreshInFlight = refreshVlessPool()
    .then((snapshot) => {
      currentPool = snapshot;
      lastError = null;
      return snapshot;
    })
    .catch((error) => {
      // A failed refresh must never leave the old server pool available indefinitely.
      currentPool = EMPTY_POOL;
      lastError = error instanceof Error ? error.message : "VLESS refresh failed";
      throw error;
    })
    .finally(() => {
      refreshInFlight = null;
    });
  return refreshInFlight;
}

export function startVlessRefreshRuntime(intervalMinutes = 60): () => void {
  if (runtimeStarted) return () => stopVlessRefreshRuntime();
  runtimeStarted = true;
  const generation = ++runtimeGeneration;
  const intervalMs = Math.max(1, Math.floor(intervalMinutes)) * 60_000;

  const scheduleNext = () => {
    if (runtimeGeneration !== generation) return;
    refreshTimer = setTimeout(() => {
      refreshTimer = null;
      void runCycle();
    }, intervalMs);
    refreshTimer.unref?.();
  };

  const runCycle = async () => {
    try {
      await refreshVlessRuntime();
    } catch (error) {
      console.error("[SemkaVPN] VLESS refresh failed:", error);
    } finally {
      // Schedule one full interval after the previous run completes; never overlap refreshes.
      scheduleNext();
    }
  };

  void runCycle();
  return () => stopVlessRefreshRuntime();
}

export function stopVlessRefreshRuntime(): void {
  runtimeStarted = false;
  runtimeGeneration += 1;
  if (refreshTimer) clearTimeout(refreshTimer);
  refreshTimer = null;
}

export function getVlessRuntimeStatus() {
  const fresh = isCurrentPoolFresh();
  return {
    checkedAt: currentPool.checkedAt || null,
    stale: !fresh,
    sourceCount: currentPool.sourceCount,
    enabledSourceCount: currentPool.enabledSourceCount,
    fetchedSourceCount: currentPool.fetchedSourceCount,
    candidateCount: fresh ? currentPool.candidateCount : 0,
    geolocatedCount: fresh ? currentPool.geolocatedCount : 0,
    verifiedCount: fresh ? currentPool.verifiedCount : 0,
    rejectedCount: currentPool.rejectedCount,
    lastError,
    fastest: fresh && currentPool.fastest ? {
      id: currentPool.fastest.id,
      label: currentPool.fastest.label,
      address: currentPool.fastest.address,
      country: currentPool.fastest.country,
      latencyMs: currentPool.fastest.latencyMs,
    } : null,
    servers: fresh ? currentPool.servers.map((node) => ({
      id: node.id,
      label: node.label,
      address: node.address,
      country: node.country,
      latencyMs: node.latencyMs,
      sourceId: node.sourceId,
      checkedAt: node.checkedAt,
    })) : [],
  };
}

export function getVlessAutoServer() {
  if (!isCurrentPoolFresh()) return null;
  const node = currentPool.fastest;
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
      uri: buildVlessLink(node),
    },
  };
}

export function getVlessSubscription(): string {
  return isCurrentPoolFresh() ? currentPool.subscription : "";
}
