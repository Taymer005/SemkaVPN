import { randomBytes } from "node:crypto";
import { geolocateVlessEndpoint, isPublicIpAddress, type GeolocatedVlessEndpoint } from "./geo";
import type { VlessNode } from "./link";
import {
  appendVlessRegistryEvent,
  isValidVlessRegistryPermission,
  type RegisteredVlessServer,
  type VlessCheckHistoryEntry,
  type VlessCheckStatus,
  type VlessRegistryStore,
} from "./registry-store";
import type { VerifiedVlessNode } from "./refresh";
import { checkVlessWithXray, DEFAULT_SPEED_TEST_URL, type XrayCheckResult} from "./xray-check";

const COUNTRY_RE = /^[A-Z]{2}$/;
const MAX_HISTORY_ENTRIES = 10_000;

export type RegisteredCheckOutcome = {
  serverId: string;
  expectedUpdatedAt: string;
  checkedAt: string;
  status: VlessCheckStatus;
  latencyMs: number | null;
  reasonCode: string;
  country: string | null;
  node: VerifiedVlessNode | null;
};

export type RegisteredServerDiagnostic = {
  serverId: string;
  state: "pending" | "verified" | "unverified" | "failed" | "disabled";
  reasonCode: string | null;
  lastCheckedAt: string | null;
  latencyMs: number | null;
  country: string | null;
};

export type RegisteredRefreshResult = {
  outcomes: RegisteredCheckOutcome[];
  diagnostics: RegisteredServerDiagnostic[];
  nodes: VerifiedVlessNode[];
  totalCount: number;
  candidateCount: number;
  geolocatedCount: number;
  verifiedCount: number;
  rejectedCount: number;
  durationMs: number;
};

export type RegisteredCheckOptions = {
  store?: VlessRegistryStore;
  geolocate?: (host: string) => Promise<string | GeolocatedVlessEndpoint>;
  checkNode?: (node: VlessNode) => Promise<XrayCheckResult>;
  deniedCountries?: readonly string[];
  probeTimeoutMs?: number;
  now?: () => Date;
  concurrency?: number;
};

async function mapConcurrent<T, R>(items: readonly T[], limit: number, mapper: (item: T) => Promise<R>): Promise<R[]> {
  const results = new Array<R>(items.length);
  let cursor = 0;
  const workerCount = Math.min(items.length, Math.max(1, Math.floor(limit)));
  await Promise.all(Array.from({ length: workerCount }, async () => {
    while (true) {
      const index = cursor++;
      if (index >= items.length) return;
      results[index] = await mapper(items[index]);
    }
  }));
  return results;
}

function makeOutcome(
  server: RegisteredVlessServer,
  checkedAt: string,
  status: VlessCheckStatus,
  reasonCode: string,
  country: string | null = null,
  latencyMs: number | null = null,
  node: VerifiedVlessNode | null = null,
): RegisteredCheckOutcome {
  return {
    serverId: server.id,
    expectedUpdatedAt: server.updatedAt,
    checkedAt,
    status,
    latencyMs,
    reasonCode,
    country,
    node,
  };
}

function xrayReasonCode(result: XrayCheckResult): string {
  if (result.status === "unverified") return "xray_unavailable";
  const reason = result.reason.toLowerCase();
  if (reason.includes("insecure transport")) return "insecure_transport";
  if (reason.includes("rejected the generated")) return "xray_config_rejected";
  if (reason.includes("timed out") || reason.includes("timeout")) return "timeout";
  if (reason.includes("https probe failed")) return "https_failed";
  return "xray_failed";
}

export async function checkRegisteredVlessServer(
  server: RegisteredVlessServer,
  options: RegisteredCheckOptions = {},
): Promise<RegisteredCheckOutcome> {
  const checkedAt = (options.now?.() ?? new Date()).toISOString();
  if (!isValidVlessRegistryPermission(server.permission)) {
    return makeOutcome(server, checkedAt, "permission_denied", "permission_not_granted");
  }
  if (!server.permission.activeCheckGranted) {
    return makeOutcome(server, checkedAt, "permission_denied", "active_check_not_granted");
  }

  let location: string | GeolocatedVlessEndpoint;
  try {
    location = await (options.geolocate ?? geolocateVlessEndpoint)(server.node.address);
  } catch {
    return makeOutcome(server, checkedAt, "failed", "geo_failed");
  }
  if (typeof location === "string") return makeOutcome(server, checkedAt, "failed", "geo_pin_missing");
  if (typeof location.country !== "string" || typeof location.address !== "string") {
    return makeOutcome(server, checkedAt, "failed", "geo_failed");
  }
  const country = location.country.toUpperCase();
  if (!COUNTRY_RE.test(country) || !isPublicIpAddress(location.address)) {
    return makeOutcome(server, checkedAt, "failed", "geo_failed");
  }
  const deniedCountries = new Set(
    ["RU", "BY", ...(options.deniedCountries ?? []), ...server.deniedRegions].map((code) => code.toUpperCase()),
  );
  if (deniedCountries.has(country)) return makeOutcome(server, checkedAt, "failed", "region_blocked", country);

  const pinnedNode = { ...server.node, address: location.address };
  let result: XrayCheckResult;
  try {
    result = await (options.checkNode ?? ((node: VlessNode) =>
      // One retry: an operator's server should not drop out for an hour because of a single lost request.
      checkVlessWithXray(node, {
        timeoutMs: options.probeTimeoutMs ?? 12_000,
        retries: 1,
        // Operators consent to this download; "off" disables it.
        speedTestUrl: process.env.SEMKAVPN_SPEED_TEST_URL ?? DEFAULT_SPEED_TEST_URL,
        minSpeedKbps: Number.isFinite(Number(process.env.SEMKAVPN_MIN_SPEED_KBPS ?? 500))
          ? Number(process.env.SEMKAVPN_MIN_SPEED_KBPS ?? 500)
          : 500,
      })))(pinnedNode);
  } catch {
    return makeOutcome(server, checkedAt, "failed", "xray_failed", country);
  }
  if (!result || typeof result !== "object") return makeOutcome(server, checkedAt, "failed", "xray_failed", country);
  if (result.status === "verified" && typeof result.latencyMs === "number" && Number.isFinite(result.latencyMs) && result.latencyMs >= 0) {
    const node: VerifiedVlessNode = {
      ...pinnedNode,
      sourceId: `registry:${server.id}`,
      country,
      healthy: true,
      verified: true,
      latencyMs: result.latencyMs,
      ...(result.speedKbps !== undefined ? { speedKbps: result.speedKbps } : {}),
      checkedAt,
    };
    return makeOutcome(server, checkedAt, "verified", "ok", country, result.latencyMs, node);
  }
  return makeOutcome(
    server,
    checkedAt,
    result.status === "unverified" ? "unverified" : "failed",
    xrayReasonCode(result),
    country,
  );
}

function toDiagnostic(outcome: RegisteredCheckOutcome): RegisteredServerDiagnostic {
  return {
    serverId: outcome.serverId,
    state: outcome.status === "permission_denied"
      ? "disabled"
      : outcome.status === "verified"
        ? "verified"
        : outcome.status === "unverified"
          ? "unverified"
          : "failed",
    reasonCode: outcome.reasonCode,
    lastCheckedAt: outcome.status === "permission_denied" ? null : outcome.checkedAt,
    latencyMs: outcome.latencyMs,
    country: outcome.country,
  };
}

export async function refreshRegisteredVlessServers(
  servers: readonly RegisteredVlessServer[],
  options: RegisteredCheckOptions = {},
): Promise<RegisteredRefreshResult> {
  const startedAt = Date.now();
  const checkedAt = (options.now?.() ?? new Date()).toISOString();
  const outcomes = await mapConcurrent(servers, options.concurrency ?? 2, (server) =>
    checkRegisteredVlessServer(server, { ...options, now: () => new Date(checkedAt) }));
  let appliedServerIds = new Set(outcomes.map((outcome) => outcome.serverId));

  if (options.store) {
    const outcomesByServer = new Map(outcomes.map((outcome) => [outcome.serverId, outcome]));
    const applied = new Set<string>();
    await options.store.update((state) => {
      const history = [...state.history];
      let nextState = state;
      const nextServers = state.servers.map((current) => {
        const outcome = outcomesByServer.get(current.id);
        if (!outcome || current.updatedAt !== outcome.expectedUpdatedAt) return current;
        applied.add(current.id);
        if (outcome.status === "permission_denied") {
          nextState = appendVlessRegistryEvent(nextState, {
            id: randomBytes(16).toString("hex"),
            type: "permission_denied",
            entityId: current.id,
            occurredAt: outcome.checkedAt,
            reasonCode: outcome.reasonCode,
          });
          return { ...current, status: "disabled" as const, country: outcome.country, updatedAt: checkedAt };
        }
        const entry: VlessCheckHistoryEntry = {
          id: randomBytes(16).toString("hex"),
          serverId: current.id,
          checkedAt: outcome.checkedAt,
          status: outcome.status,
          latencyMs: outcome.latencyMs,
          reasonCode: outcome.reasonCode,
          country: outcome.country,
        };
        history.push(entry);
        nextState = appendVlessRegistryEvent(nextState, {
          id: randomBytes(16).toString("hex"),
          type: "check_completed",
          entityId: current.id,
          occurredAt: outcome.checkedAt,
          reasonCode: outcome.reasonCode,
        });
        const verified = outcome.status === "verified";
        return {
          ...current,
          status: verified ? "verified" as const : "unverified" as const,
          country: outcome.country,
          updatedAt: checkedAt,
          lastCheckedAt: outcome.checkedAt,
          lastSuccessfulCheckAt: verified ? outcome.checkedAt : current.lastSuccessfulCheckAt,
          latencyMs: outcome.latencyMs,
          checkCount: current.checkCount + 1,
          successfulCheckCount: current.successfulCheckCount + (verified ? 1 : 0),
          consecutiveFailures: verified ? 0 : Math.min(current.consecutiveFailures + 1, 7),
        };
      });
      return { ...nextState, version: 1, servers: nextServers, history: history.slice(-MAX_HISTORY_ENTRIES) };
    });
    appliedServerIds = applied;
  }

  const effectiveOutcomes = options.store
    ? outcomes.map((outcome) => appliedServerIds.has(outcome.serverId)
      ? outcome
      : makeOutcome(
        servers.find((server) => server.id === outcome.serverId)!,
        outcome.checkedAt,
        "failed",
        "superseded",
        outcome.country,
      ))
    : outcomes;
  const nodes = effectiveOutcomes.flatMap((outcome) => outcome.status === "verified" && outcome.node ? [outcome.node] : []);
  return {
    outcomes: effectiveOutcomes,
    diagnostics: effectiveOutcomes.map(toDiagnostic),
    nodes,
    totalCount: servers.length,
    candidateCount: effectiveOutcomes.filter((outcome) => outcome.status !== "permission_denied").length,
    geolocatedCount: effectiveOutcomes.filter((outcome) =>
      outcome.country !== null && outcome.reasonCode !== "geo_failed" && outcome.reasonCode !== "region_blocked" && outcome.reasonCode !== "superseded").length,
    verifiedCount: nodes.length,
    rejectedCount: effectiveOutcomes.filter((outcome) => outcome.status !== "verified").length,
    durationMs: Math.max(0, Date.now() - startedAt),
  };
}
