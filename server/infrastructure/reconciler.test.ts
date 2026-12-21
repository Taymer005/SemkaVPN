import { describe, expect, it, vi } from "vitest";
import { executeReconcile, planReconcile } from "./reconciler";
import type { ProviderAdapter, ProviderNode } from "./types";

const failed: ProviderNode = { id: "old", provider: "demo", providerResourceId: "old", region: "de", address: "old.example", port: 443, lifecycle: "failed", monthlyCostCents: 500, vlessReady: false, healthy: false, lastCheckedAt: null };
const request = { provider: "demo", region: "nl", monthlyBudgetCents: 600, image: "ubuntu-24.04", size: "small" };

describe("infrastructure reconciler", () => {
  it("blocks replacement when the budget cannot reach the minimum pool", () => {
    const plan = planReconcile([failed], [request], { minHealthyNodes: 2, maxMonthlyBudgetCents: 700, retireFailedNodes: true }, new Map([["demo:nl", 500]]));
    expect(plan.blockedReason).toBeTruthy();
    expect(plan.retire).toHaveLength(0);
  });

  it("validates a new node before retiring the old one", async () => {
    const order: string[] = [];
    const adapter: ProviderAdapter = {
      name: "demo",
      estimateMonthlyCostCents: async () => 500,
      provision: async () => { order.push("provision"); return { ...failed, id: "new", providerResourceId: "new", region: "nl", address: "new.example", lifecycle: "provisioning", monthlyCostCents: 500 }; },
      healthCheck: async () => { order.push("health"); return { healthy: true, vlessReady: true, latencyMs: 40 }; },
      retire: async () => { order.push("retire"); },
    };
    const plan = { create: [request], validate: [], keep: [], drain: [], retire: [failed] };
    const result = await executeReconcile(adapter, plan);
    expect(result.created[0].id).toBe("new");
    expect(order).toEqual(["provision", "health", "retire"]);
    expect(vi).toBeDefined();
  });
});
