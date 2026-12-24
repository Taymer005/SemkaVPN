import { buildVlessLink } from "./link";
import type { VlessPoolSnapshot, VlessSourceDiagnostic } from "./refresh";

export type StaticVlessStatus = {
  checkedAt: string;
  snapshotAgeMs: number | null;
  stale: boolean;
  lastAttemptStartedAt: string;
  nextRefreshAt: string;
  refreshInProgress: false;
  consecutiveFailures: number;
  lastRefreshDurationMs: number;
  sourceDiagnostics: VlessSourceDiagnostic[];
  sourceCount: number;
  enabledSourceCount: number;
  fetchedSourceCount: number;
  candidateCount: number;
  geolocatedCount: number;
  verifiedCount: number;
  lastKnownVerifiedCount: number;
  rejectedCount: number;
  lastError: string | null;
  fastest: {
    id: string;
    label: string;
    address: string;
    country: string;
    latencyMs: number;
  } | null;
  servers: Array<{
    id: string;
    label: string;
    address: string;
    country: string;
    latencyMs: number;
    sourceId: string;
    checkedAt: string;
  }>;
};

export type StaticVlessArtifacts = {
  status: StaticVlessStatus;
  auto: {
    selection: "fastest-verified";
    checkedAt: string;
    server: {
      id: string;
      label: string;
      address: string;
      country: string;
      latencyMs: number;
      uri: string;
    };
  } | null;
  subscription: string;
};

const MAX_POOL_AGE_MS = 90 * 60_000;

function hasConsistentVerifiedPool(snapshot: VlessPoolSnapshot): boolean {
  if (snapshot.verifiedCount === 0) {
    return snapshot.servers.length === 0 && snapshot.fastest === null && snapshot.subscription === "";
  }
  return snapshot.verifiedCount > 0 &&
    snapshot.servers.length === snapshot.verifiedCount &&
    snapshot.fastest !== null &&
    snapshot.servers[0]?.id === snapshot.fastest.id &&
    snapshot.subscription !== "";
}

const EMPTY_SNAPSHOT: VlessPoolSnapshot = {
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

export function createStaticVlessArtifacts(
  snapshot: VlessPoolSnapshot,
  generatedAt = new Date(),
  intervalMinutes = 60,
  lastError: string | null = null,
): StaticVlessArtifacts {
  const checkedAtMs = Date.parse(snapshot.checkedAt);
  const ageMs = generatedAt.getTime() - checkedAtMs;
  const stale = Boolean(lastError) ||
    !snapshot.checkedAt ||
    !Number.isFinite(checkedAtMs) ||
    ageMs < 0 ||
    ageMs > MAX_POOL_AGE_MS ||
    !hasConsistentVerifiedPool(snapshot);

  // A stale snapshot is diagnostic data only. Never expose its old URI or
  // subscription credentials as a currently usable public configuration.
  const publishable = !stale;
  const fastest = publishable ? snapshot.fastest : null;
  const publicNode = (node: NonNullable<VlessPoolSnapshot["fastest"]>) => ({
    id: node.id,
    label: node.label,
    address: node.address,
    country: node.country,
    latencyMs: node.latencyMs,
  });

  return {
    status: {
      checkedAt: snapshot.checkedAt,
      snapshotAgeMs: Number.isFinite(checkedAtMs) ? generatedAt.getTime() - checkedAtMs : null,
      stale,
      lastAttemptStartedAt: snapshot.checkedAt,
      nextRefreshAt: new Date(generatedAt.getTime() + intervalMinutes * 60_000).toISOString(),
      refreshInProgress: false,
      consecutiveFailures: lastError ? 1 : 0,
      lastRefreshDurationMs: snapshot.durationMs,
      sourceDiagnostics: snapshot.sourceDiagnostics,
      sourceCount: snapshot.sourceCount,
      enabledSourceCount: snapshot.enabledSourceCount,
      fetchedSourceCount: snapshot.fetchedSourceCount,
      candidateCount: publishable ? snapshot.candidateCount : 0,
      geolocatedCount: publishable ? snapshot.geolocatedCount : 0,
      verifiedCount: publishable ? snapshot.verifiedCount : 0,
      lastKnownVerifiedCount: snapshot.verifiedCount,
      rejectedCount: snapshot.rejectedCount,
      lastError,
      fastest: fastest ? publicNode(fastest) : null,
      servers: publishable ? snapshot.servers.map((node) => ({
        ...publicNode(node),
        sourceId: node.sourceId,
        checkedAt: node.checkedAt,
      })) : [],
    },
    auto: fastest ? {
      selection: "fastest-verified",
      checkedAt: snapshot.checkedAt,
      server: {
        ...publicNode(fastest),
        uri: buildVlessLink(fastest),
      },
    } : null,
    subscription: fastest ? snapshot.subscription : "",
  };
}

export function createUnavailableStaticVlessArtifacts(
  error: string,
  generatedAt = new Date(),
): StaticVlessArtifacts {
  const checkedAt = generatedAt.toISOString();
  const unavailable = {
    ...EMPTY_SNAPSHOT,
    checkedAt,
  };
  return createStaticVlessArtifacts(unavailable, generatedAt, 60, error.slice(0, 500));
}
