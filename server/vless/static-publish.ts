import { buildVlessLink, getSemkaVpnAutoNode, renameVlessServersByCountry } from "./link";
import { isValidVlessPoolSnapshot } from "./persistence";
import { MINIMUM_VLESS_VERIFICATION_RATE, type VlessPoolSnapshot, type VlessSourceDiagnostic } from "./refresh";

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
  linksFound: number;
  parsedCount: number;
  duplicateCount: number;
  parseRejectedCount: number;
  parseRejectionReasons: Record<string, number>;
  geolocatedCount: number;
  probeCandidateCount: number;
  probePassedCount: number;
  verificationRate: number;
  minimumVerificationRate: number;
  qualityGatePassed: boolean;
  rotationHour: string | null;
  verifiedCount: number;
  lastKnownVerifiedCount: number;
  rejectedCount: number;
  registeredServerCount: number;
  registeredCandidateCount: number;
  registeredVerifiedCount: number;
  lastKnownRegisteredVerifiedCount: number;
  registeredDiagnostics: NonNullable<VlessPoolSnapshot["registeredDiagnostics"]>;
  lastError: string | null;
  fastest: {
    id: string;
    label: string;
    address: string;
    country: string;
    latencyMs: number;
    speedKbps?: number;
  } | null;
  servers: Array<{
    id: string;
    label: string;
    address: string;
    country: string;
    latencyMs: number;
    speedKbps?: number;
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
const PUBLIC_REFRESH_ERROR_CODES = new Set([
  "refresh_failed",
  "no_eligible_inputs",
  "verification_quality_gate_failed",
  "previous_pool_retention_gate_failed",
]);

function safePublicRefreshError(error: string | null): string | null {
  if (!error) return null;
  return PUBLIC_REFRESH_ERROR_CODES.has(error) ? error : "refresh_failed";
}

/** A zero-candidate result without an enabled feed or registered node is not an Xray failure. */
export function hasNoEligibleVlessInputs(
  snapshot: Pick<VlessPoolSnapshot, "enabledSourceCount" | "registeredCandidateCount">,
): boolean {
  return snapshot.enabledSourceCount === 0 && (snapshot.registeredCandidateCount ?? 0) === 0;
}

/** The new pool must retain at least this share of a fresh previous publication. */
export const MINIMUM_PREVIOUS_POOL_RETENTION_RATIO = 0.75;

function asRecord(value: unknown): Record<string, unknown> | null {
  return value !== null && typeof value === "object" && !Array.isArray(value)
    ? value as Record<string, unknown>
    : null;
}

/** Count a previous pool only when its public status is fresh and internally usable. */
export function getFreshPreviousPoolCount(
  statusValue: unknown,
  generatedAt = new Date(),
): number {
  const status = asRecord(statusValue);
  if (!status || status.stale !== false || typeof status.checkedAt !== "string") return 0;
  const checkedAt = Date.parse(status.checkedAt);
  const ageMs = generatedAt.getTime() - checkedAt;
  if (!Number.isFinite(checkedAt) || ageMs < 0 || ageMs > MAX_POOL_AGE_MS) return 0;
  if (
    typeof status.verifiedCount !== "number" ||
    !Number.isInteger(status.verifiedCount) ||
    status.verifiedCount < 0 ||
    !Array.isArray(status.servers) ||
    status.qualityGatePassed !== true ||
    status.lastError !== null
  ) return 0;
  return Math.min(status.verifiedCount, status.servers.length);
}

export type PreviousPoolRetentionDecision = {
  shouldBlockReplacement: boolean;
  previousVerifiedCount: number;
  currentVerifiedCount: number;
  minimumAcceptableCount: number;
  retentionRatio: number | null;
};

/**
 * Fail closed when a fresh replacement loses too much of the previous pool.
 * A missing/stale previous baseline never blocks a new publication.
 */
export function evaluatePreviousPoolRetention(
  previousVerifiedCount: number,
  currentVerifiedCount: number,
  minimumRatio = MINIMUM_PREVIOUS_POOL_RETENTION_RATIO,
): PreviousPoolRetentionDecision {
  const previous = Number.isInteger(previousVerifiedCount) && previousVerifiedCount > 0
    ? previousVerifiedCount
    : 0;
  const current = Number.isInteger(currentVerifiedCount) && currentVerifiedCount >= 0
    ? currentVerifiedCount
    : 0;
  const ratio = Number.isFinite(minimumRatio)
    ? Math.max(0, Math.min(1, minimumRatio))
    : MINIMUM_PREVIOUS_POOL_RETENTION_RATIO;
  const minimumAcceptableCount = previous > 0 ? Math.max(1, Math.ceil(previous * ratio)) : 0;
  return {
    shouldBlockReplacement: previous > 0 && current < minimumAcceptableCount,
    previousVerifiedCount: previous,
    currentVerifiedCount: current,
    minimumAcceptableCount,
    retentionRatio: previous > 0 ? current / previous : null,
  };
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
  const safeLastError = safePublicRefreshError(lastError);
  const checkedAtMs = Date.parse(snapshot.checkedAt);
  const ageMs = generatedAt.getTime() - checkedAtMs;
  const stale = Boolean(safeLastError) ||
    !snapshot.checkedAt ||
    !Number.isFinite(checkedAtMs) ||
    ageMs < 0 ||
    ageMs > MAX_POOL_AGE_MS ||
    !isValidVlessPoolSnapshot(snapshot);

  // A stale snapshot or a pool below the minimum verification ratio is
  // diagnostic data only. Never expose its URIs as a usable public configuration.
  const verificationRate = snapshot.verificationRate ?? 0;
  const qualityGatePassed = !stale && snapshot.qualityGatePassed === true &&
    verificationRate > MINIMUM_VLESS_VERIFICATION_RATE;
  const publishable = !stale && qualityGatePassed;
  const autoNode = publishable ? getSemkaVpnAutoNode(snapshot.servers) : null;
  const publicNode = (node: NonNullable<VlessPoolSnapshot["fastest"]>) => ({
    id: node.id,
    label: node.label,
    address: node.address,
    country: node.country,
    latencyMs: node.latencyMs,
    ...(node.speedKbps !== undefined ? { speedKbps: node.speedKbps } : {}),
  });

  return {
    status: {
      checkedAt: snapshot.checkedAt,
      snapshotAgeMs: Number.isFinite(checkedAtMs) ? generatedAt.getTime() - checkedAtMs : null,
      stale,
      lastAttemptStartedAt: snapshot.checkedAt,
      nextRefreshAt: new Date(generatedAt.getTime() + intervalMinutes * 60_000).toISOString(),
      refreshInProgress: false,
      consecutiveFailures: safeLastError ? 1 : 0,
      lastRefreshDurationMs: snapshot.durationMs,
      sourceDiagnostics: snapshot.sourceDiagnostics.map((diagnostic) => ({
        ...diagnostic,
        linksFound: diagnostic.linksFound ?? 0,
        parsedCount: diagnostic.parsedCount ?? diagnostic.candidateCount,
        duplicateCount: diagnostic.duplicateCount ?? 0,
        parseRejectedCount: diagnostic.parseRejectedCount ?? 0,
        parseRejectionReasons: diagnostic.parseRejectionReasons ?? {},
      })),
      sourceCount: snapshot.sourceCount,
      enabledSourceCount: snapshot.enabledSourceCount,
      fetchedSourceCount: snapshot.fetchedSourceCount,
      candidateCount: !stale ? snapshot.candidateCount : 0,
      linksFound: !stale ? snapshot.linksFound ?? snapshot.candidateCount : 0,
      parsedCount: !stale ? snapshot.parsedCount ?? snapshot.candidateCount : 0,
      duplicateCount: !stale ? snapshot.duplicateCount ?? 0 : 0,
      parseRejectedCount: !stale ? snapshot.parseRejectedCount ?? 0 : 0,
      parseRejectionReasons: !stale ? snapshot.parseRejectionReasons ?? {} : {},
      geolocatedCount: !stale ? snapshot.geolocatedCount : 0,
      probeCandidateCount: !stale ? snapshot.probeCandidateCount ?? snapshot.geolocatedCount : 0,
      probePassedCount: !stale ? snapshot.probePassedCount ?? snapshot.verifiedCount : 0,
      verificationRate: !stale ? verificationRate : 0,
      minimumVerificationRate: MINIMUM_VLESS_VERIFICATION_RATE,
      qualityGatePassed,
      rotationHour: !stale ? snapshot.rotationHour ?? null : null,
      verifiedCount: publishable ? snapshot.verifiedCount : 0,
      lastKnownVerifiedCount: snapshot.verifiedCount,
      rejectedCount: snapshot.rejectedCount,
      registeredServerCount: snapshot.registeredServerCount ?? 0,
      registeredCandidateCount: publishable ? snapshot.registeredCandidateCount ?? 0 : 0,
      registeredVerifiedCount: publishable ? snapshot.registeredVerifiedCount ?? 0 : 0,
      lastKnownRegisteredVerifiedCount: snapshot.registeredVerifiedCount ?? 0,
      registeredDiagnostics: snapshot.registeredDiagnostics ?? [],
      lastError: safeLastError,
      fastest: autoNode ? publicNode(autoNode) : null,
      servers: publishable ? renameVlessServersByCountry(snapshot.servers).map((node) => ({
        ...publicNode(node),
        sourceId: node.sourceId,
        checkedAt: node.checkedAt,
      })) : [],
    },
    auto: autoNode ? {
      selection: "fastest-verified",
      checkedAt: snapshot.checkedAt,
      server: {
        ...publicNode(autoNode),
        uri: buildVlessLink(autoNode),
      },
    } : null,
    subscription: autoNode ? snapshot.subscription : "",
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
