import { endpointKey, endpointPreferenceKey, takeReachable } from "./preflight";
import { compareByPerformance } from "./ranking";
import { buildSubscription, buildVlessLink, type VlessNode } from "./link";
import { deduplicateVlessNodes, parseVlessPayload, vlessNodeKey, type ParsedVlessNode, type VlessSource } from "./ingest";
import { geolocateVlessEndpoint, isPublicIpAddress, type GeolocatedVlessEndpoint } from "./geo";
import { refreshRegisteredVlessServers, type RegisteredRefreshResult, type RegisteredServerDiagnostic } from "./registry-check";
import type { RegisteredVlessServer, VlessRegistryStore } from "./registry-store";
import { checkVlessWithXray, DEFAULT_SPEED_TEST_URL, type XrayCheckResult } from "./xray-check";
import { fetchApprovedVlessSource, getConfiguredVlessSources, type SourceFetchResult } from "./sources";

export type VerifiedVlessNode = Omit<ParsedVlessNode, "verified" | "healthy" | "country"> & {
  verified: true;
  healthy: true;
  country: string;
  latencyMs: number;
  speedKbps?: number;
  checkedAt: string;
};

export type VlessSourceDiagnostic = {
  id: string;
  state: "disabled" | "rejected" | "failed" | "empty" | "parsed";
  publicAccessBasis: "operator-consent" | "publisher-public-share" | null;
  attribution: string | null;
  trustWarning: string | null;
  fetched: boolean;
  /** VLESS links extracted from this feed before validation. */
  linksFound?: number;
  /** Unique configurations accepted by the parser. */
  parsedCount?: number;
  /** Duplicate configurations discarded by the parser. */
  duplicateCount?: number;
  /** Configurations rejected while parsing, excluding duplicates. */
  parseRejectedCount?: number;
  parseRejectionReasons?: Record<string, number>;
  candidateCount: number;
  rejectedCount: number;
  geolocatedCount: number;
  verifiedCount: number;
  regionRejectedCount: number;
  geoErrorCount: number;
  verificationFailedCount: number;
  verificationFailureReasons: Record<string, number>;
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
  linksFound?: number;
  parsedCount?: number;
  duplicateCount?: number;
  parseRejectedCount?: number;
  parseRejectionReasons?: Record<string, number>;
  fastest: VerifiedVlessNode | null;
  servers: VerifiedVlessNode[];
  subscription: string;
  /** UTC hour bucket used to select a different candidate window each hour. */
  rotationHour?: string;
  /** Number of GeoIP-eligible candidates actually probed through Xray. */
  probeCandidateCount?: number;
  /** Candidates passing all Xray HTTPS and throughput checks, before the publication cap. */
  probePassedCount?: number;
  /** Xray HTTPS and throughput successes divided by candidates actually probed. */
  verificationRate?: number;
  /** False means the pool must not be published as usable. */
  qualityGatePassed?: boolean;
  registeredServerCount?: number;
  registeredCandidateCount?: number;
  registeredVerifiedCount?: number;
  registeredDiagnostics?: RegisteredServerDiagnostic[];
};

/** A refresh is publishable only when more than 50% of Xray-probed candidates pass. */
export const MINIMUM_VLESS_VERIFICATION_RATE = 0.5;

export type RefreshVlessPoolOptions = {
  fetchImpl?: typeof fetch;
  resolveSourceAddresses?: (hostname: string) => Promise<string[]>;
  geolocate?: (host: string) => Promise<string | GeolocatedVlessEndpoint>;
  checkNode?: (node: VlessNode) => Promise<XrayCheckResult>;
  fetchConcurrency?: number;
  geoConcurrency?: number;
  verifyConcurrency?: number;
  maxCandidates?: number;
  /** Returns true/false, or the exact public IP that accepted TCP for pinning through GeoIP/Xray. */
  preflight?: (node: ParsedVlessNode) => Promise<boolean | string>;
  /** Endpoints published last time (see endpointKey); they are rechecked first. */
  preferred?: ReadonlySet<string>;
  /** Keep only this many of the best working servers. */
  maxPublished?: number;
  deniedCountries?: readonly string[];
  probeTimeoutMs?: number;
  now?: () => Date;
  registeredServers?: readonly RegisteredVlessServer[];
  registryStore?: VlessRegistryStore;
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

function mergeRegisteredPool(base: VlessPoolSnapshot, registered: RegisteredRefreshResult): VlessPoolSnapshot {
  const seen = new Set<string>();
  const servers = [...base.servers, ...registered.nodes].filter((node) => {
    const key = vlessNodeKey(node);
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
  servers.sort(compareByPerformance);
  const probeCandidateCount = (base.probeCandidateCount ?? base.geolocatedCount) + registered.geolocatedCount;
  const probePassedCount = (base.probePassedCount ?? base.verifiedCount) + registered.verifiedCount;
  const verificationRate = probeCandidateCount > 0 ? probePassedCount / probeCandidateCount : 0;
  const rotationHour = base.rotationHour ?? new Date(base.checkedAt).toISOString().slice(0, 13) + ":00:00.000Z";
  return {
    ...base,
    durationMs: base.durationMs + registered.durationMs,
    candidateCount: base.candidateCount + registered.candidateCount,
    deduplicatedCount: base.deduplicatedCount + Math.max(0, base.servers.length + registered.nodes.length - servers.length),
    geolocatedCount: base.geolocatedCount + registered.geolocatedCount,
    verifiedCount: servers.length,
    probeCandidateCount,
    probePassedCount,
    verificationRate,
    qualityGatePassed: probeCandidateCount > 0 && verificationRate > MINIMUM_VLESS_VERIFICATION_RATE,
    rotationHour,
    rejectedCount: base.rejectedCount + registered.rejectedCount,
    fastest: servers[0] ?? null,
    servers,
    subscription: buildSubscription(servers),
    registeredServerCount: registered.totalCount,
    registeredCandidateCount: registered.candidateCount,
    registeredVerifiedCount: registered.verifiedCount,
    registeredDiagnostics: registered.diagnostics,
  };
}

function greatestCommonDivisor(left: number, right: number): number {
  let a = Math.abs(left);
  let b = Math.abs(right);
  while (b !== 0) {
    const remainder = a % b;
    a = b;
    b = remainder;
  }
  return a;
}

function stableSourceOffset(sourceId: string, hourIndex: number, length: number): number {
  if (length <= 1) return 0;
  let hash = 2166136261;
  for (let index = 0; index < sourceId.length; index += 1) {
    hash ^= sourceId.charCodeAt(index);
    hash = Math.imul(hash, 16777619);
  }
  // Pick a source-specific coprime stride near 62% of the feed length. This
  // moves a substantial part of the sampled window each hour without repeats
  // inside the cycle; same-hour workflow retries remain deterministic.
  let stride = Math.max(1, Math.floor(length * 0.61803398875));
  while (stride < length && greatestCommonDivisor(stride, length) !== 1) stride += 1;
  if (stride >= length) {
    stride = 1;
    while (stride < length && greatestCommonDivisor(stride, length) !== 1) stride += 1;
  }
  const base = (hash >>> 0) % length;
  return (base + ((hourIndex % length) * stride) % length) % length;
}

function selectFairVlessCandidates(
  fetched: readonly { nodes: readonly ParsedVlessNode[] }[],
  maxCandidates: number,
  hourIndex: number,
): ParsedVlessNode[] {
  const queues = fetched.map((result) => deduplicateVlessNodes([...result.nodes]));
  const rotatedQueues = queues.map((queue, index) => {
    if (queue.length < 2) return queue;
    const sourceId = queue[0]?.sourceId ?? `source-${index}`;
    const offset = stableSourceOffset(sourceId, hourIndex, queue.length);
    return [...queue.slice(offset), ...queue.slice(0, offset)];
  });
  const offsets = rotatedQueues.map(() => 0);
  const seen = new Set<string>();
  const selected: ParsedVlessNode[] = [];
  const limit = Math.max(1, Math.floor(maxCandidates));

  // Take one candidate from each enabled source per round. A large aggregator
  // therefore cannot consume the entire probe budget before smaller feeds run.
  // Each source starts at a deterministic, hour-specific offset; repeated runs
  // during the same hour are stable, while the next hour probes new candidates.
  while (selected.length < limit) {
    let progressed = false;
    for (let sourceIndex = 0; sourceIndex < rotatedQueues.length && selected.length < limit; sourceIndex += 1) {
      const queue = rotatedQueues[sourceIndex];
      while (offsets[sourceIndex] < queue.length) {
        const candidate = queue[offsets[sourceIndex]++];
        const key = vlessNodeKey(candidate);
        if (seen.has(key)) continue;
        seen.add(key);
        selected.push(candidate);
        progressed = true;
        break;
      }
    }
    if (!progressed) break;
  }
  return selected;
}

function classifyIngestRejection(reason: string): string {
  const value = reason.toLowerCase();
  if (value.includes("duplicate vless configuration")) return "duplicate_configuration";
  if (value.includes("invalid vless user id")) return "invalid_user_id";
  if (value.includes("invalid vless port")) return "invalid_port";
  if (value.includes("vless address is missing")) return "missing_address";
  if (value.includes("unsupported vless transport")) return "unsupported_transport";
  if (value.includes("unsupported vless security")) return "unsupported_security";
  if (value.includes("vless encryption")) return "unsupported_encryption";
  if (value.includes("tls sni is missing")) return "missing_tls_sni";
  if (value.includes("reality parameters are incomplete")) return "incomplete_reality_parameters";
  if (value.includes("reality is not supported")) return "unsupported_reality_transport";
  if (value.includes("xtls vision") || value.includes("unsupported vless flow")) return "unsupported_flow";
  if (value.includes("websocket path is missing")) return "missing_websocket_path";
  if (value.includes("grpc service name is missing")) return "missing_grpc_service_name";
  if (value.includes("tls or reality")) return "security_policy_rejected";
  if (value.includes("only vless is allowed")) return "non_vless_source";
  return "invalid_configuration";
}

function classifyXrayFailure(result: XrayCheckResult): string {
  const reason = result.reason.toLowerCase();
  if (reason.includes("binary is unavailable") || result.status === "unverified") return "xray_binary_unavailable";
  if (reason.includes("insecure transport")) return "insecure_transport";
  if (reason.includes("rejected the generated vless configuration")) return "xray_config_rejected";
  if (reason.includes("executable permission")) return "xray_permission_denied";
  if (reason.includes("required runtime file")) return "xray_runtime_missing";
  if (reason.includes("exited before the vless socks listener")) return "xray_startup_failed";
  if (reason.includes("timed out") || reason.includes("timeout")) return "probe_timeout";
  if (reason.includes("download through the node") || reason.includes("full https download")) return "download_probe_failed";
  if (reason.includes("unexpected http status")) return "https_probe_bad_status";
  if (reason.includes("vless tls/reality handshake")) return "vless_tls_reality_handshake_failed";
  if (reason.includes("https destination tls")) return "https_destination_tls_failed";
  if (reason.includes("vless upstream connection")) return "vless_upstream_connection_failed";
  if (reason.includes("dns resolution")) return "probe_dns_resolution_failed";
  if (reason.includes("tls") || reason.includes("handshake") || reason.includes("certificate")) return "tls_handshake_failed";
  if (reason.includes("https probe failed")) return "https_probe_failed";
  if (reason.includes("socks") || reason.includes("inbound did not become ready")) return "xray_inbound_failed";
  if (reason.includes("xray exited")) return "xray_exited";
  if (reason.includes("unable to start")) return "probe_process_failed";
  return "xray_failed";
}
function isEnabledVlessSource(source: VlessSource): boolean {
  const hasSupportedPublicBasis =
    source.publicAccessBasis === "operator-consent" ||
    source.publicAccessBasis === "publisher-public-share";
  if (
    !source.permissionGranted ||
    !source.publicAccessGranted ||
    source.activeCheckGranted !== true ||
    !hasSupportedPublicBasis ||
    !source.rightsEvidenceUrl ||
    !source.publicAccessEvidenceUrl ||
    !source.activeCheckEvidenceUrl
  ) return false;
  if (source.allowedProtocols.length !== 1 || source.allowedProtocols[0] !== "vless") return false;
  try {
    return new URL(source.url).protocol === "https:";
  } catch {
    return false;
  }
}

function isRegionAllowed(source: VlessSource | undefined, country: string, deniedCountries: ReadonlySet<string>): boolean {
  if (deniedCountries.has(country)) return false;
  if (source?.deniedRegions?.some((region) => region.toUpperCase() === country)) return false;
  if (source?.allowedRegions && !source.allowedRegions.some((region) => region.toUpperCase() === country)) return false;
  return true;
}

function sourceFailure(source: VlessSource, reason: string): SourceFetchResult {
  return {
    fetched: false,
    nodes: [],
    rejected: [{ sourceId: source.id, reason }],
    linksFound: 0,
    parsedCount: 0,
    duplicateCount: 0,
    reason,
  };
}


function createSourceDiagnostic(
  source: VlessSource,
  state: VlessSourceDiagnostic["state"],
  fetched: boolean,
  reason: string | null,
): VlessSourceDiagnostic {
  return {
    id: source.id,
    state,
    publicAccessBasis: source.publicAccessBasis ?? null,
    attribution: source.attribution ?? null,
    trustWarning: source.trustWarning ?? null,
    fetched,
    linksFound: 0,
    parsedCount: 0,
    duplicateCount: 0,
    parseRejectedCount: 0,
    parseRejectionReasons: {},
    candidateCount: 0,
    rejectedCount: 0,
    geolocatedCount: 0,
    verifiedCount: 0,
    regionRejectedCount: 0,
    geoErrorCount: 0,
    verificationFailedCount: 0,
    verificationFailureReasons: {},
    reason,
  };
}

function roundTripPublishedNode(node: ParsedVlessNode, address: string): ParsedVlessNode {
  const candidate = { ...node, address };
  const source: VlessSource = {
    id: node.sourceId,
    url: "https://semkavpn.invalid/internal-vless-roundtrip",
    permissionGranted: true,
    publicAccessGranted: true,
    activeCheckGranted: true,
    publicAccessBasis: "operator-consent",
    rightsEvidenceUrl: "https://semkavpn.invalid/internal-rights",
    publicAccessEvidenceUrl: "https://semkavpn.invalid/internal-public-access",
    activeCheckEvidenceUrl: "https://semkavpn.invalid/internal-active-check",
    allowedProtocols: ["vless"],
  };
  const publishedUri = buildVlessLink(candidate);
  const parsed = parseVlessPayload(publishedUri, source);
  if (parsed.rejected.length > 0 || parsed.nodes.length !== 1) {
    throw new Error("Generated HAPP VLESS URI did not parse back into exactly one node");
  }
  const roundTripped = parsed.nodes[0];
  if (buildVlessLink(roundTripped) !== publishedUri) {
    throw new Error("Generated HAPP VLESS URI changed during parser round-trip");
  }
  return {
    ...roundTripped,
    id: node.id,
    label: node.label,
    sourceId: node.sourceId,
    country: node.country,
    healthy: false,
    verified: false,
  };
}

export async function refreshVlessPool(
  sources: readonly VlessSource[] = getConfiguredVlessSources(),
  options: RefreshVlessPoolOptions = {},
): Promise<VlessPoolSnapshot> {
  const startedAt = Date.now();
  const checkedAt = (options.now?.() ?? new Date()).toISOString();
  const enabledSources = sources.filter(isEnabledVlessSource);
  const fetchImpl = options.fetchImpl ?? fetch;
  const registeredPromise = options.registeredServers
    ? refreshRegisteredVlessServers(options.registeredServers, {
      store: options.registryStore,
      geolocate: options.geolocate,
      checkNode: options.checkNode,
      deniedCountries: options.deniedCountries,
      probeTimeoutMs: options.probeTimeoutMs,
      now: () => new Date(checkedAt),
      concurrency: options.verifyConcurrency,
    })
    : null;
  registeredPromise?.catch(() => undefined);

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
      return createSourceDiagnostic(
        source,
        "disabled",
        false,
        "Feed redistribution permission is not confirmed; this feed remains disabled.",
      );
    }
    if (!source.publicAccessGranted) {
      return createSourceDiagnostic(
        source,
        "disabled",
        false,
        "Public end-user access is not authorized by the server operator.",
      );
    }
    if (
      source.activeCheckGranted !== true ||
      (source.publicAccessBasis !== "operator-consent" &&
        source.publicAccessBasis !== "publisher-public-share") ||
      !source.rightsEvidenceUrl ||
      !source.publicAccessEvidenceUrl ||
      !source.activeCheckEvidenceUrl
    ) {
      return createSourceDiagnostic(
        source,
        "disabled",
        false,
        "Public-use and active-check evidence is incomplete; this source remains disabled.",
      );
    }

    const vlessOnly = source.allowedProtocols.length === 1 && source.allowedProtocols[0] === "vless";
    let secureUrl = false;
    try {
      secureUrl = new URL(source.url).protocol === "https:";
    } catch {
      secureUrl = false;
    }
    if (!vlessOnly || !secureUrl) {
      return createSourceDiagnostic(source, "rejected", false, "Only VLESS feeds on HTTPS URLs are accepted.");
    }

    const result = fetchedBySource.get(source.id);
    if (!result) {
      return createSourceDiagnostic(source, "failed", false, "The source was not processed during this refresh.");
    }

    const reason = result.reason ?? result.rejected[0]?.reason ?? null;
    if (!result.fetched) {
      const diagnostic = createSourceDiagnostic(source, "failed", false, reason ?? "The feed could not be fetched.");
      diagnostic.rejectedCount = result.rejected.length;
      return diagnostic;
    }

    const diagnostic = createSourceDiagnostic(
      source,
      result.nodes.length > 0 ? "parsed" : "empty",
      true,
      result.nodes.length > 0 ? null : reason ?? "The feed contained no valid VLESS configurations.",
    );
    const duplicateCount = result.duplicateCount ?? 0;
    diagnostic.linksFound = result.linksFound ?? 0;
    diagnostic.parsedCount = result.parsedCount ?? result.nodes.length;
    diagnostic.duplicateCount = duplicateCount;
    diagnostic.parseRejectedCount = Math.max(0, result.rejected.length - duplicateCount);
    diagnostic.parseRejectionReasons = {};
    for (const rejection of result.rejected) {
      const code = classifyIngestRejection(rejection.reason);
      diagnostic.parseRejectionReasons[code] = (diagnostic.parseRejectionReasons[code] ?? 0) + 1;
    }
    diagnostic.candidateCount = result.nodes.length;
    diagnostic.rejectedCount = result.rejected.length;
    return diagnostic;
  });
  const diagnosticsBySourceId = new Map(sourceDiagnostics.map((diagnostic) => [diagnostic.id, diagnostic]));
  const incrementSourceDiagnostic = (
    sourceId: string,
    counter: "geolocatedCount" | "verifiedCount" | "regionRejectedCount" | "geoErrorCount" | "verificationFailedCount",
  ) => {
    const diagnostic = diagnosticsBySourceId.get(sourceId);
    if (!diagnostic) return;
    diagnostic[counter] += 1;
    if (counter === "regionRejectedCount" || counter === "geoErrorCount" || counter === "verificationFailedCount") {
      diagnostic.rejectedCount += 1;
    }
  };

  const candidates = fetched.flatMap((result) => result.nodes);
  const fullyDeduplicated = deduplicateVlessNodes(candidates);
  const hourIndex = Math.floor(Date.parse(checkedAt) / 3_600_000);
  const rotationHour = new Date(hourIndex * 3_600_000).toISOString();
  const maxCandidates = options.maxCandidates ?? 250;
  const ordered = selectFairVlessCandidates(fetched, fullyDeduplicated.length || 1, hourIndex);
  if (options.preferred?.size) {
    const rank = (node: ParsedVlessNode) => (
      options.preferred!.has(endpointKey(node)) || options.preferred!.has(endpointPreferenceKey(node)) ? 0 : 1
    );
    ordered.sort((a, b) => rank(a) - rank(b));
  }
  const preflightAddressByNode = new Map<ParsedVlessNode, string>();
  const unique = options.preflight
    ? await takeReachable(ordered, maxCandidates, async (node) => {
      const result = await options.preflight!(node);
      if (typeof result === "string") {
        // Only a valid public IP returned by the preflight may be used as the
        // pinned endpoint. Never turn arbitrary callback text into a target.
        if (!isPublicIpAddress(result)) return false;
        preflightAddressByNode.set(node, result);
        return true;
      }
      return result === true;
    })
    : ordered.slice(0, maxCandidates);
  const geolocate = options.geolocate ?? ((host: string) => geolocateVlessEndpoint(host));
  const deniedCountries = new Set(["RU", "BY", ...(options.deniedCountries ?? [])].map((code) => code.toUpperCase()));
  const sourcesById = new Map(sources.map((source) => [source.id, source]));

  const located = await mapConcurrent(unique, options.geoConcurrency ?? 1, async (node) => {
    try {
      // When TCP preflight selected a concrete A/AAAA answer, GeoIP, Xray,
      // and the emitted HAPP link must all use that same endpoint IP.
      const preflightAddress = preflightAddressByNode.get(node);
      const location = await geolocate(preflightAddress ?? node.address);
      const country = (typeof location === "string" ? location : location.country).toUpperCase();
      if (!/^[A-Z]{2}$/.test(country)) return { sourceId: node.sourceId, rejection: "geo" as const };
      if (!isRegionAllowed(sourcesById.get(node.sourceId), country, deniedCountries)) return { sourceId: node.sourceId, rejection: "region" as const };
      // Keep the original hostname in SNI and WebSocket Host for virtual hosting.
      const probeAddress = preflightAddress ?? (typeof location === "string" ? node.address : location.address);
      return { sourceId: node.sourceId, entry: { node, probeAddress, country } };
    } catch {
      return { sourceId: node.sourceId, rejection: "geo" as const };
    }
  });
  const eligible: Array<{ node: ParsedVlessNode; probeAddress: string; country: string }> = [];
  for (const result of located) {
    if ("entry" in result && result.entry) {
      incrementSourceDiagnostic(result.sourceId, "geolocatedCount");
      eligible.push(result.entry);
      continue;
    }
    incrementSourceDiagnostic(
      result.sourceId,
      result.rejection === "region" ? "regionRejectedCount" : "geoErrorCount",
    );
  }

  const minSpeedKbps = Number(process.env.SEMKAVPN_MIN_SPEED_KBPS ?? 500);
  const checkNode = options.checkNode ?? ((node: VlessNode) =>
    checkVlessWithXray(node, {
      timeoutMs: options.probeTimeoutMs ?? 12_000,
      retries: 1,
      speedTestUrl: process.env.SEMKAVPN_SPEED_TEST_URL ?? DEFAULT_SPEED_TEST_URL,
      minSpeedKbps: Number.isFinite(minSpeedKbps) ? minSpeedKbps : 500,
    }));
  const checked = await mapConcurrent(eligible, options.verifyConcurrency ?? 4, async ({ node, probeAddress, country }) => {
    let publishedNode: ParsedVlessNode;
    try {
      // Validate the actual serialized HAPP URI, not only the parser's in-memory
      // object. This catches lost SNI, Host, ALPN, REALITY, flow, or transport data
      // before a node can be marked healthy and published.
      // Publish and probe the same validated IP. The original hostname remains in
      // tlsServerName/wsHost and is serialized as SNI/Host for virtual hosting.
      publishedNode = roundTripPublishedNode(node, probeAddress);
    } catch {
      return { sourceId: node.sourceId, node: null, failureCode: "subscription_roundtrip_failed" };
    }

    let result: XrayCheckResult;
    try {
      result = await checkNode({ ...publishedNode, address: probeAddress });
    } catch {
      return { sourceId: node.sourceId, node: null, failureCode: "xray_exception" };
    }
    if (result.status !== "verified" || typeof result.latencyMs !== "number" || !Number.isFinite(result.latencyMs) || result.latencyMs < 0) {
      return { sourceId: node.sourceId, node: null, failureCode: classifyXrayFailure(result) };
    }
    return {
      sourceId: node.sourceId,
      node: {
        ...publishedNode,
        country,
        healthy: true as const,
        verified: true as const,
        latencyMs: result.latencyMs,
        ...(result.speedKbps !== undefined ? { speedKbps: result.speedKbps } : {}),
        checkedAt,
      } satisfies VerifiedVlessNode,
    };
  });

  const probePassedCount = checked.reduce((count, result) => count + (result.node ? 1 : 0), 0);
  const servers = checked.flatMap((result) => {
    if (!result.node) {
      incrementSourceDiagnostic(result.sourceId, "verificationFailedCount");
      const diagnostic = diagnosticsBySourceId.get(result.sourceId);
      if (diagnostic) {
        const code = "failureCode" in result && result.failureCode ? result.failureCode : "xray_failed";
        diagnostic.verificationFailureReasons[code] = (diagnostic.verificationFailureReasons[code] ?? 0) + 1;
      }
      return [];
    }
    incrementSourceDiagnostic(result.sourceId, "verifiedCount");
    return [result.node];
  });
  servers.sort(compareByPerformance);
  if (options.maxPublished) servers.splice(options.maxPublished);

  for (const diagnostic of sourceDiagnostics) {
    if (diagnostic.state !== "parsed" || diagnostic.candidateCount === 0) continue;
    const failures: string[] = [];
    if (diagnostic.regionRejectedCount > 0) failures.push(`${diagnostic.regionRejectedCount} blocked by region policy`);
    if (diagnostic.geoErrorCount > 0) failures.push(`${diagnostic.geoErrorCount} failed GeoIP lookup`);
    if (diagnostic.verificationFailedCount > 0) {
      const byCode = Object.entries(diagnostic.verificationFailureReasons)
        .map(([code, count]) => `${count} ${code}`)
        .join(", ");
      failures.push(`${diagnostic.verificationFailedCount} failed Xray HTTPS verification${byCode ? ` (${byCode})` : ""}`);
    }
    if (diagnostic.verifiedCount === 0) {
      diagnostic.reason = failures.length > 0
        ? `No verified nodes: ${failures.join("; ")}.`
        : "No candidates passed GeoIP and Xray verification.";
    } else {
      diagnostic.reason = failures.length > 0 ? failures.join("; ") + "." : null;
    }
  }
  const fastest = servers[0] ?? null;
  // Measure the pass rate before maxPublished truncates the list. Otherwise a
  // healthy pool capped at 60 could be incorrectly reported as a low pass rate.
  const verificationRate = eligible.length > 0 ? probePassedCount / eligible.length : 0;
  const qualityGatePassed = eligible.length > 0 && verificationRate > MINIMUM_VLESS_VERIFICATION_RATE;
  const rejectedCount =
    fetched.reduce((sum, result) => sum + result.rejected.length, 0) +
    Math.max(0, candidates.length - fullyDeduplicated.length) +
    Math.max(0, fullyDeduplicated.length - unique.length) +
    Math.max(0, unique.length - eligible.length) +
    Math.max(0, eligible.length - servers.length);

  const snapshot: VlessPoolSnapshot = {
    checkedAt,
    durationMs: Math.max(0, Date.now() - startedAt),
    sourceDiagnostics,
    sourceCount: sources.length,
    enabledSourceCount: enabledSources.length,
    fetchedSourceCount: fetched.filter((result) => result.fetched).length,
    candidateCount: candidates.length,
    deduplicatedCount: Math.max(0, candidates.length - fullyDeduplicated.length),
    geolocatedCount: eligible.length,
    verifiedCount: servers.length,
    rejectedCount,
    linksFound: fetched.reduce((sum, result) => sum + (result.fetched ? result.linksFound ?? 0 : 0), 0),
    parsedCount: fetched.reduce((sum, result) => sum + (result.fetched ? result.parsedCount ?? result.nodes.length : 0), 0),
    duplicateCount: fetched.reduce((sum, result) => sum + (result.fetched ? result.duplicateCount ?? 0 : 0), 0),
    parseRejectedCount: fetched.reduce((sum, result) => sum + (result.fetched ? Math.max(0, result.rejected.length - (result.duplicateCount ?? 0)) : 0), 0),
    parseRejectionReasons: sourceDiagnostics.reduce((totals, diagnostic) => {
      for (const [code, count] of Object.entries(diagnostic.parseRejectionReasons ?? {})) {
        totals[code] = (totals[code] ?? 0) + count;
      }
      return totals;
    }, {} as Record<string, number>),
    fastest,
    servers,
    subscription: buildSubscription(servers as VlessNode[]),
    rotationHour,
    probeCandidateCount: eligible.length,
    probePassedCount,
    verificationRate,
    qualityGatePassed,
  };
  return registeredPromise ? mergeRegisteredPool(snapshot, await registeredPromise) : snapshot;
}
