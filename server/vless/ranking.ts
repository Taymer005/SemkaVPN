/** Size of the page used to weigh throughput against latency: 500 KB. */
const PAGE_KILOBITS = 4_000;
/** Assumed rate for nodes without a throughput sample (third-party feeds are not speed-tested). */
const ASSUMED_KBPS = 10_000;

type Measured = { latencyMs: number; speedKbps?: number; security?: string; label: string; id: string };

/** Estimated time to load a typical page through the node: round trip plus transfer. */
/**
 * REALITY servers rank first: CDN-fronted nodes often pass checks from a data centre
 * and then stall on consumer networks that throttle the CDN.
 */
const NON_REALITY_PENALTY_MS = 1_500;

export function estimatedLoadMs(node: { latencyMs?: number; speedKbps?: number; security?: string }): number {
  if (typeof node.latencyMs !== "number" || !Number.isFinite(node.latencyMs)) return Number.MAX_SAFE_INTEGER;
  const kbps = node.speedKbps && node.speedKbps > 0 ? node.speedKbps : ASSUMED_KBPS;
  const penalty = node.security && node.security !== "reality" ? NON_REALITY_PENALTY_MS : 0;
  return node.latencyMs + (PAGE_KILOBITS / kbps) * 1_000 + penalty;
}

/** Fastest first. Shared by refresh, runtime publication and snapshot validation. */
export function compareByPerformance(a: Measured, b: Measured): number {
  return estimatedLoadMs(a) - estimatedLoadMs(b) || a.latencyMs - b.latencyMs ||
    a.label.localeCompare(b.label) || a.id.localeCompare(b.id);
}
