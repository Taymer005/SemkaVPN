import type { ProviderAdapter, ProviderNode, ProvisionRequest, ReconcilePlan } from "./types";

export type ReconcilePolicy = {
  minHealthyNodes: number;
  maxMonthlyBudgetCents: number;
  retireFailedNodes: boolean;
};

export function planReconcile(nodes: ProviderNode[], desired: ProvisionRequest[], policy: ReconcilePolicy, estimatedCosts: Map<string, number>): ReconcilePlan {
  const active = nodes.filter((node) => node.lifecycle === "active" && node.healthy && node.vlessReady);
  const validate = nodes.filter((node) => node.lifecycle === "provisioning" || node.lifecycle === "validating");
  const failed = nodes.filter((node) => node.lifecycle === "failed");
  const currentCost = nodes.filter((node) => !["retired"].includes(node.lifecycle)).reduce((sum, node) => sum + node.monthlyCostCents, 0);
  const remaining = Math.max(0, policy.maxMonthlyBudgetCents - currentCost);
  const create: ProvisionRequest[] = [];
  let plannedCost = 0;

  for (const request of desired) {
    if (active.some((node) => node.provider === request.provider && node.region === request.region)) continue;
    const estimate = estimatedCosts.get(`${request.provider}:${request.region}`) ?? 0;
    if (plannedCost + estimate > remaining) continue;
    plannedCost += estimate;
    create.push(request);
  }

  const projectedHealthy = active.length + validate.length + create.length;
  const blockedReason = projectedHealthy < policy.minHealthyNodes ? "The desired healthy pool cannot be reached within the configured budget" : undefined;
  const drain = blockedReason ? [] : failed;
  const retire = policy.retireFailedNodes && !blockedReason ? failed : [];
  return { create, validate, keep: active, drain, retire, blockedReason };
}

export async function executeReconcile(adapter: ProviderAdapter, plan: ReconcilePlan): Promise<{ created: ProviderNode[]; retired: string[]; blockedReason?: string }> {
  const created: ProviderNode[] = [];
  for (const request of plan.create) {
    const node = await adapter.provision(request);
    const health = await adapter.healthCheck(node);
    if (!health.healthy || !health.vlessReady) {
      await adapter.retire(node);
      continue;
    }
    created.push({ ...node, lifecycle: "active", healthy: true, vlessReady: true, lastCheckedAt: new Date() });
  }

  // Existing nodes are retired only after replacement provisioning and validation succeeds.
  const retired: string[] = [];
  if (!plan.blockedReason) {
    for (const node of plan.retire) {
      await adapter.retire(node);
      retired.push(node.id);
    }
  }
  return { created, retired, blockedReason: plan.blockedReason };
}
