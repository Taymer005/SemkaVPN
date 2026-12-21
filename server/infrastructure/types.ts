export type NodeLifecycle = "provisioning" | "validating" | "active" | "draining" | "failed" | "retired";

export type ProviderNode = {
  id: string;
  provider: string;
  providerResourceId: string;
  region: string;
  address: string;
  port: number;
  lifecycle: NodeLifecycle;
  monthlyCostCents: number;
  vlessReady: boolean;
  healthy: boolean;
  lastCheckedAt: Date | null;
};

export type ProvisionRequest = {
  provider: string;
  region: string;
  monthlyBudgetCents: number;
  image: string;
  size: string;
};

export type ProviderAdapter = {
  name: string;
  estimateMonthlyCostCents: (request: ProvisionRequest) => Promise<number>;
  provision: (request: ProvisionRequest) => Promise<ProviderNode>;
  healthCheck: (node: ProviderNode) => Promise<{ healthy: boolean; vlessReady: boolean; latencyMs: number | null }>;
  retire: (node: ProviderNode) => Promise<void>;
};

export type ReconcilePlan = {
  create: ProvisionRequest[];
  validate: ProviderNode[];
  keep: ProviderNode[];
  drain: ProviderNode[];
  retire: ProviderNode[];
  blockedReason?: string;
};
