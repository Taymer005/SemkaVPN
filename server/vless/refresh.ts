import { buildSubscription, type VlessNode } from "./link";
import { deduplicateVlessNodes, type ParsedVlessNode, type VlessSource } from "./ingest";
import { geolocateVlessEndpoint, type GeolocatedVlessEndpoint } from "./geo";
import { checkVlessWithXray, type XrayCheckResult } from "./xray-check";
import { fetchApprovedVlessSource, getConfiguredVlessSources } from "./sources";

export type VerifiedVlessNode = Omit<ParsedVlessNode, "verified" | "healthy" | "country"> & {
  verified: true;
  healthy: true;
  country: string;
  latencyMs: number;
  checkedAt: string;
};

export type VlessSourceDiagnostic = {
  id: string;
  state: "disabled" | "rejected" | "failed" | "empty" | "parsed";
  fetched: boolean;
  candidateCount: number;
  rejectedCount: number;
  reason: string | null;
};

export type VlessPoolSnapshot = {
  checkedAt: string;
  durationMs: number;
  sourceDiagnostics: VlessSourceDiagnostic[];
  sourceCount: number;
  enabledSourceCount: number;
  fetchedSourceCount: number;
  candidateCount: number;
  deduplicatedCount: number;
  geolocatedCount: number;
  verifiedCount: number;
  rejectedCount: number;
  fastest: VerifiedVlessNode | null;
  servers: VerifiedVlessNode[];
  subscription: string;
};

export type RefreshVlessPoolOptions = {
  fetchImpl?: typeof fetch;
  resolveSourceAddresses?: (hostname: string) => Promise<string[]>;
  geolocate?: (host: string) => Promise<string | GeolocatedVlessEndpoint>;
  checkNode?: (node: VlessNode) => Promise<XrayCheckResult>;
  fetchConcurrency?: number;
  geoConcurrency?: number;
  verifyConcurrency?: number;
  maxCandidates?: number;
  deniedCountries?: readonly string[];
  probeTimeoutMs?: number;
  now?: () => Date;
};

async function mapConcurrent<T, R>(items: readonly T[], limit: number, mapper: (item: T, index: number) => Promise<R>): Promise<R[]> {
  const results = new Array<R>(items.length);
  let cursor = 0;
  const workerCount = Math.min(items.length, Math.max(1, Math.floor(limit)));
  await Promise.all(Array.from({ length: workerCount }, async () => {
    while (true) {
      const index = cursor++;
      if (index >= items.length) return;
      results[index] = await mapper(items[index], index);
    }
  }));
  return results;
}

function sourceFailure(source: VlessSource, reason: string) {
  return {
    fetched: false,
    nodes: [] as ParsedVlessNode[],
    rejected: [{ sourceId: source.id, reason }],
    reason,
  };
}

export async function refreshVlessPool(
  sources: readonly VlessSource[] = getConfiguredVlessSources(),
  options: RefreshVlessPoolOptions = {},
): Promise<VlessPoolSnapshot> {
  const startedAt = Date.now();
  const checkedAt = (options.now?.() ?? new Date()).toISOString();
  const enabledSources = sources.filter((source) =>
    source.permissionGranted &&
    source.publicAccessGranted &&
    source.allowedProtocols.length === 1 &&
    source.allowedProtocols[0] === "vless" &&
    new URL(source.url).protocol === "https:"
  );
  const fetchImpl = options.fetchImpl ?? fetch;

  const fetched = await mapConcurrent(enabledSources, options.fetchConcurrency ?? 4, async (source) => {
    try {
      return await fetchApprovedVlessSource(source, fetchImpl, options.resolveSourceAddresses);
    } catch (error) {
      return sourceFailure(source, error instanceof Error ? error.message : "Source fetch failed");
    }
  });

  const fetchedBySource = new Map(enabledSources.map((source, index) => [source.id, fetched[index]]));
  const sourceDiagnostics: VlessSourceDiagnostic[] = sources.map((source) => {
    if (!source.permissionGranted) {
      return {
        id: source.id,
        state: "disabled",
        fetched: false,
        candidateCount: 0,
        rejectedCount: 0,
        reason: "Feed redistribution permission is not confirmed; this feed remains disabled.",
      };
    }
    if (!source.publicAccessGranted) {
      return {
        id: source.id,
        state: "disabled",
        fetched: false,
        candidateCount: 0,
        rejectedCount: 0,
        reason: "Public end-user access is not authorized by the server operator.",
      };
    }

    const vlessOnly = source.allowedProtocols.length === 1 && source.allowedProtocols[0] === "vless";
    let secureUrl = false;
    try {
      secureUrl = new URL(source.url).protocol === "https:";
    } catch {
      secureUrl = false;
    }
    if (!vlessOnly || !secureUrl) {
      return {
        id: source.id,
        state: "rejected",
        fetched: false,
        candidateCount: 0,
        rejectedCount: 0,
        reason: "Only VLESS feeds on HTTPS URLs are accepted.",
      };
    }

    const result = fetchedBySource.get(source.id);
    if (!result) {
      return {
        id: source.id,
        state: "failed",
        fetched: false,
        candidateCount: 0,
        rejectedCount: 0,
        reason: "The source was not processed during this refresh.",
      };
    }

    const reason = result.reason ?? result.rejected[0]?.reason ?? null;
    if (!result.fetched) {
      return {
        id: source.id,
        state: "failed",
        fetched: false,
        candidateCount: 0,
        rejectedCount: result.rejected.length,
        reason: reason ?? "The feed could not be fetched.",
      };
    }
    if (result.nodes.length === 0) {
      return {
        id: source.id,
        state: "empty",
        fetched: true,
        candidateCount: 0,
        rejectedCount: result.rejected.length,
        reason: reason ?? "The feed contained no valid VLESS configurations.",
      };
    }
    return {
      id: source.id,
      state: "parsed",
      fetched: true,
      candidateCount: result.nodes.length,
      rejectedCount: result.rejected.length,
      reason: null,
    };
  });

  const candidates = fetched.flatMap((result) => result.nodes);
  const unique = deduplicateVlessNodes(candidates).slice(0, Math.max(1, options.maxCandidates ?? 250));
  const geolocate = options.geolocate ?? ((host: string) => geolocateVlessEndpoint(host));
  const deniedCountries = new Set(["RU", "BY", ...(options.deniedCountries ?? [])].map((code) => code.toUpperCase()));

  const located = await mapConcurrent(unique, options.geoConcurrency ?? 1, async (node) => {
    try {
      const location = await geolocate(node.address);
      const country = (typeof location === "string" ? location : location.country).toUpperCase();
      if (!/^[A-Z]{2}$/.test(country) || deniedCountries.has(country)) return null;
      // Use the exact public IP whose country was checked. Xray must not
      // resolve the original hostname again (DNS rebinding / SSRF protection).
      const pinnedNode = typeof location === "string" ? node : { ...node, address: location.address };
      return { node: pinnedNode, country };
    } catch {
      return null;
    }
  });
  const eligible = located.filter((entry): entry is { node: ParsedVlessNode; country: string } => entry !== null);

  const checkNode = options.checkNode ?? ((node: VlessNode) =>
    checkVlessWithXray(node, { timeoutMs: options.probeTimeoutMs ?? 12_000 }));
  const checked = await mapConcurrent(eligible, options.verifyConcurrency ?? 4, async ({ node, country }) => {
    try {
      const result = await checkNode(node);
      if (result.status !== "verified" || typeof result.latencyMs !== "number" || !Number.isFinite(result.latencyMs) || result.latencyMs < 0) return null;
      return {
        ...node,
        country,
        healthy: true as const,
        verified: true as const,
        latencyMs: result.latencyMs,
        checkedAt,
      };
    } catch {
      return null;
    }
  });

  const servers = checked.filter((node): node is VerifiedVlessNode => node !== null);
  servers.sort((a, b) => a.latencyMs - b.latencyMs || a.label.localeCompare(b.label) || a.id.localeCompare(b.id));
  const fastest = servers[0] ?? null;
  const rejectedCount =
    fetched.reduce((sum, result) => sum + result.rejected.length, 0) +
    Math.max(0, candidates.length - unique.length) +
    Math.max(0, unique.length - eligible.length) +
    Math.max(0, eligible.length - servers.length);

  return {
    checkedAt,
    durationMs: Math.max(0, Date.now() - startedAt),
    sourceDiagnostics,
    sourceCount: sources.length,
    enabledSourceCount: enabledSources.length,
    fetchedSourceCount: fetched.filter((result) => result.fetched).length,
    candidateCount: candidates.length,
    deduplicatedCount: Math.max(0, candidates.length - unique.length),
    geolocatedCount: eligible.length,
    verifiedCount: servers.length,
    rejectedCount,
    fastest,
    servers,
    subscription: buildSubscription(servers as VlessNode[]),
  };
}
