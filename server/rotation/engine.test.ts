import { describe, expect, it } from "vitest";
import { decideRotation, type RotationNode } from "./engine";

const now = new Date("2026-12-20T20:00:00.000Z");
const nodes: RotationNode[] = [
  { id: "nl-1", name: "Amsterdam", status: "healthy", latencyMs: 28, loadPercent: 30, activeConnections: 4, lastCheckedAt: now },
  { id: "fi-1", name: "Helsinki", status: "healthy", latencyMs: 34, loadPercent: 12, activeConnections: 2, lastCheckedAt: now },
  { id: "de-1", name: "Frankfurt", status: "unhealthy", latencyMs: 20, loadPercent: 8, activeConnections: 0, lastCheckedAt: now },
];

describe("Server Rotation Engine", () => {
  it("holds before the 60-minute interval", () => {
    const result = decideRotation(nodes, { userId: "u1", previousNodeId: "nl-1", now, intervalMinutes: 60, reason: "scheduled", lastRotationAt: new Date("2026-12-20T19:30:00.000Z") }, () => 0);
    expect(result.kind).toBe("hold");
    expect(result.selectedNode?.id).toBe("nl-1");
  });

  it("selects a different healthy node after the interval", () => {
    const result = decideRotation(nodes, { userId: "u1", previousNodeId: "nl-1", now, intervalMinutes: 60, reason: "scheduled", lastRotationAt: new Date("2026-12-20T18:59:00.000Z") }, () => 0);
    expect(result.kind).toBe("rotate");
    expect(result.selectedNode?.id).toBe("fi-1");
    expect(result.selectedNode?.status).toBe("healthy");
  });

  it("fails over when the current node is unhealthy", () => {
    const result = decideRotation(nodes, { userId: "u1", previousNodeId: "de-1", now, intervalMinutes: 60, reason: "failover", lastRotationAt: now }, () => 0);
    expect(result.kind).toBe("rotate");
    expect(result.selectedNode?.id).toBe("fi-1");
  });

  it("does not fake a rotation when only one node exists", () => {
    const only = nodes.slice(0, 1);
    const result = decideRotation(only, { userId: "u1", previousNodeId: "nl-1", now, intervalMinutes: 60, reason: "scheduled", lastRotationAt: new Date("2026-12-19T18:00:00.000Z") }, () => 0);
    expect(result.kind).toBe("hold");
    expect(result.reason).toContain("Only the current");
  });

  it("rejects duplicate event processing", () => {
    const result = decideRotation(nodes, { userId: "u1", previousNodeId: "nl-1", now, intervalMinutes: 60, reason: "manual", lastRotationAt: now, alreadyProcessedEventId: "evt-1" });
    expect(result.kind).toBe("duplicate");
    expect(result.selectedNode).toBeNull();
  });
});
