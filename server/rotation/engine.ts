export type NodeStatus = "healthy" | "degraded" | "unhealthy" | "disabled";

export type RotationNode = {
  id: string;
  name: string;
  status: NodeStatus;
  latencyMs: number | null;
  loadPercent: number | null;
  activeConnections: number;
  lastCheckedAt: Date | null;
};

export type RotationRequest = {
  userId: string;
  previousNodeId: string | null;
  now: Date;
  intervalMinutes: number;
  reason: "scheduled" | "failover" | "manual";
  lastRotationAt: Date | null;
  alreadyProcessedEventId?: string;
};

export type RotationDecision = {
  kind: "rotate" | "hold" | "blocked" | "duplicate";
  reason: string;
  selectedNode: RotationNode | null;
  nextRotationAt: Date | null;
};

const eligible = (node: RotationNode) =>
  node.status === "healthy" &&
  node.latencyMs !== null &&
  node.loadPercent !== null &&
  node.latencyMs >= 0 &&
  node.loadPercent >= 0 &&
  node.loadPercent <= 100;

const score = (node: RotationNode) =>
  (node.latencyMs ?? 10_000) * 0.45 + (node.loadPercent ?? 100) * 0.55;

export function chooseRotationNode(nodes: RotationNode[], previousNodeId: string | null, random = Math.random): RotationNode | null {
  const available = nodes.filter(eligible);
  if (available.length === 0) return null;
  const alternatives = available.filter((node) => node.id !== previousNodeId);
  const pool = alternatives.length > 0 ? alternatives : available;
  const bestScore = Math.min(...pool.map(score));
  const tied = pool.filter((node) => score(node) <= bestScore + 3);
  return tied[Math.min(tied.length - 1, Math.floor(Math.max(0, Math.min(.999999, random())) * tied.length))] ?? null;
}

export function decideRotation(nodes: RotationNode[], request: RotationRequest, random = Math.random): RotationDecision {
  if (request.alreadyProcessedEventId) {
    return { kind: "duplicate", reason: "Rotation event was already processed", selectedNode: null, nextRotationAt: null };
  }

  const available = nodes.filter(eligible);
  if (available.length === 0) {
    return { kind: "blocked", reason: "No healthy nodes are available", selectedNode: null, nextRotationAt: null };
  }

  const intervalMs = Math.max(1, request.intervalMinutes) * 60_000;
  const scheduledAt = request.lastRotationAt ? new Date(request.lastRotationAt.getTime() + intervalMs) : request.now;
  const previous = request.previousNodeId ? nodes.find((node) => node.id === request.previousNodeId) : null;
  const previousUnavailable = !previous || !eligible(previous);
  const due = request.reason !== "scheduled" || !request.lastRotationAt || request.now.getTime() >= scheduledAt.getTime();

  if (!due && !previousUnavailable) {
    return { kind: "hold", reason: "Rotation interval has not elapsed", selectedNode: previous, nextRotationAt: scheduledAt };
  }

  if (available.length === 1 && available[0].id === request.previousNodeId && !previousUnavailable) {
    return { kind: "hold", reason: "Only the current healthy node is available", selectedNode: available[0], nextRotationAt: scheduledAt };
  }

  const selectedNode = chooseRotationNode(nodes, request.previousNodeId, random);
  if (!selectedNode) return { kind: "blocked", reason: "No healthy node passed selection", selectedNode: null, nextRotationAt: null };
  const nextRotationAt = new Date(request.now.getTime() + intervalMs);
  return { kind: "rotate", reason: request.reason === "failover" ? "Current node is unavailable" : "Rotation interval elapsed", selectedNode, nextRotationAt };
}
