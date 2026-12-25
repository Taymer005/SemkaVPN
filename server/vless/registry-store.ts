import { randomUUID } from "node:crypto";
import { mkdir, readFile, rename, rm, writeFile } from "node:fs/promises";
import { isIP } from "node:net";
import { dirname, resolve } from "node:path";
import { isPublicIpAddress } from "./geo";
import { validateVlessNode, type VlessNode } from "./link";

export type RegisteredServerKind = "own" | "volunteer";
export type RegisteredServerStatus = "pending" | "verified" | "unverified" | "disabled";
export type VlessCheckStatus = "verified" | "failed" | "unverified" | "permission_denied";

export type VlessRegistryPermission = {
  permissionGranted: true;
  publicAccessGranted: true;
  activeCheckGranted: boolean;
  rightsEvidenceUrl: string;
  publicAccessEvidenceUrl: string;
  activeCheckEvidenceUrl?: string;
  attribution: string;
};

export type RegisteredVlessServer = {
  id: string;
  label: string;
  kind: RegisteredServerKind;
  node: VlessNode;
  permission: VlessRegistryPermission;
  deniedRegions: readonly string[];
  country: string | null;
  status: RegisteredServerStatus;
  createdAt: string;
  updatedAt: string;
  lastCheckedAt: string | null;
  lastSuccessfulCheckAt: string | null;
  latencyMs: number | null;
  checkCount: number;
  successfulCheckCount: number;
  consecutiveFailures: number;
};

export type VlessCheckHistoryEntry = {
  id: string;
  serverId: string;
  checkedAt: string;
  status: VlessCheckStatus;
  latencyMs: number | null;
  reasonCode: string;
  country: string | null;
};

export type VlessRegistryEvent = {
  id: string;
  type: "server_registered" | "server_deleted" | "check_completed" | "permission_denied";
  entityId: string;
  occurredAt: string;
  reasonCode: string;
};

export type VlessRegistryState = {
  version: 1;
  servers: RegisteredVlessServer[];
  history: VlessCheckHistoryEntry[];
  events?: VlessRegistryEvent[];
};

export type RegisteredVlessServerSummary = {
  id: string;
  label: string;
  kind: RegisteredServerKind;
  status: RegisteredServerStatus;
  country: string | null;
  createdAt: string;
  updatedAt: string;
  lastCheckedAt: string | null;
  lastSuccessfulCheckAt: string | null;
  latencyMs: number | null;
  checkCount: number;
  successfulCheckCount: number;
  consecutiveFailures: number;
  uptimePercent: number | null;
  activeCheckGranted: boolean;
  attribution: string;
  node: Pick<VlessNode, "address" | "port" | "network" | "security">;
};

export type VlessRegistryStore = {
  load: () => Promise<VlessRegistryState>;
  update: (mutator: (state: VlessRegistryState) => VlessRegistryState | Promise<VlessRegistryState>) => Promise<VlessRegistryState>;
};

const MAX_REGISTRY_SERVERS = 1_000;
const MAX_REGISTRY_HISTORY = 10_000;
const ID_RE = /^[a-z0-9][a-z0-9-]{2,63}$/i;
const COUNTRY_RE = /^[A-Z]{2}$/;
const REASON_RE = /^[a-z][a-z0-9_]{0,63}$/;

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

function isTimestamp(value: unknown): value is string {
  return typeof value === "string" && Number.isFinite(Date.parse(value));
}

function isNullableTimestamp(value: unknown): value is string | null {
  return value === null || isTimestamp(value);
}

function isLatency(value: unknown): value is number | null {
  return value === null || (typeof value === "number" && Number.isFinite(value) && value >= 0);
}

function isCount(value: unknown): value is number {
  return typeof value === "number" && Number.isInteger(value) && value >= 0;
}

function isEvidenceUrl(value: unknown): value is string {
  if (typeof value !== "string" || value.length > 2_048) return false;
  try {
    const url = new URL(value);
    const hostname = url.hostname.startsWith("[") && url.hostname.endsWith("]")
      ? url.hostname.slice(1, -1)
      : url.hostname;
    return url.protocol === "https:" && !url.username && !url.password && !url.hash &&
      hostname.length > 0 && (isIP(hostname) === 0 || isPublicIpAddress(hostname));
  } catch {
    return false;
  }
}

export function isValidVlessRegistryPermission(value: unknown): value is VlessRegistryPermission {
  if (!isRecord(value)) return false;
  if (value.permissionGranted !== true || value.publicAccessGranted !== true || typeof value.activeCheckGranted !== "boolean") return false;
  if (!isEvidenceUrl(value.rightsEvidenceUrl) || !isEvidenceUrl(value.publicAccessEvidenceUrl)) return false;
  if (value.activeCheckGranted && !isEvidenceUrl(value.activeCheckEvidenceUrl)) return false;
  if (value.activeCheckEvidenceUrl !== undefined && !isEvidenceUrl(value.activeCheckEvidenceUrl)) return false;
  return typeof value.attribution === "string" && value.attribution.trim().length >= 3 && value.attribution.length <= 300;
}

function isRegisteredServer(value: unknown): value is RegisteredVlessServer {
  if (!isRecord(value) || typeof value.id !== "string" || !ID_RE.test(value.id)) return false;
  if (typeof value.label !== "string" || !value.label.trim() || value.label.length > 80) return false;
  if (value.kind !== "own" && value.kind !== "volunteer") return false;
  if (!isRecord(value.node) || typeof value.node.healthy !== "boolean" || validateVlessNode(value.node as unknown as VlessNode).length > 0) return false;
  if (!isValidVlessRegistryPermission(value.permission)) return false;
  if (!Array.isArray(value.deniedRegions) || value.deniedRegions.length > 20 ||
      !value.deniedRegions.every((region) => typeof region === "string" && COUNTRY_RE.test(region)) ||
      !value.deniedRegions.includes("RU") || !value.deniedRegions.includes("BY")) return false;
  if (value.country !== null && (typeof value.country !== "string" || !COUNTRY_RE.test(value.country))) return false;
  if (value.status !== "pending" && value.status !== "verified" && value.status !== "unverified" && value.status !== "disabled") return false;
  if (!isTimestamp(value.createdAt) || !isTimestamp(value.updatedAt) || !isNullableTimestamp(value.lastCheckedAt) || !isNullableTimestamp(value.lastSuccessfulCheckAt)) return false;
  if (!isLatency(value.latencyMs) || !isCount(value.checkCount) || !isCount(value.successfulCheckCount) || !isCount(value.consecutiveFailures)) return false;
  if (value.successfulCheckCount > value.checkCount) return false;
  return true;
}

function isHistoryEntry(value: unknown): value is VlessCheckHistoryEntry {
  if (!isRecord(value) || typeof value.id !== "string" || !value.id || typeof value.serverId !== "string" || !value.serverId) return false;
  if (!isTimestamp(value.checkedAt)) return false;
  if (value.status !== "verified" && value.status !== "failed" && value.status !== "unverified" && value.status !== "permission_denied") return false;
  if (!isLatency(value.latencyMs) || typeof value.reasonCode !== "string" || !REASON_RE.test(value.reasonCode)) return false;
  return value.country === null || (typeof value.country === "string" && COUNTRY_RE.test(value.country));
}

function isRegistryEvent(value: unknown): value is VlessRegistryEvent {
  if (!isRecord(value) || typeof value.id !== "string" || !value.id || typeof value.entityId !== "string" || !value.entityId) return false;
  if (value.type !== "server_registered" && value.type !== "server_deleted" && value.type !== "check_completed" && value.type !== "permission_denied") return false;
  return isTimestamp(value.occurredAt) && typeof value.reasonCode === "string" && REASON_RE.test(value.reasonCode);
}

export function isValidVlessRegistryState(value: unknown): value is VlessRegistryState {
  if (!isRecord(value) || value.version !== 1 || !Array.isArray(value.servers) || !Array.isArray(value.history)) return false;
  if (value.servers.length > MAX_REGISTRY_SERVERS || value.history.length > MAX_REGISTRY_HISTORY) return false;
  if (value.events !== undefined && (!Array.isArray(value.events) || value.events.length > MAX_REGISTRY_HISTORY || !value.events.every(isRegistryEvent))) return false;
  if (!value.servers.every(isRegisteredServer) || !value.history.every(isHistoryEntry)) return false;
  return new Set(value.servers.map((server) => server.id)).size === value.servers.length;
}

export function createEmptyVlessRegistryState(): VlessRegistryState {
  return { version: 1, servers: [], history: [], events: [] };
}

export function appendVlessRegistryEvent(state: VlessRegistryState, event: VlessRegistryEvent): VlessRegistryState {
  return { ...state, events: [...(state.events ?? []), event].slice(-MAX_REGISTRY_HISTORY) };
}

function parseRegistryState(raw: string): VlessRegistryState {
  const parsed: unknown = JSON.parse(raw);
  if (!isValidVlessRegistryState(parsed)) throw new Error("Invalid VLESS registry state");
  return parsed;
}

export function createVlessRegistryStore(filePath: string): VlessRegistryStore {
  const path = resolve(filePath);
  let writeQueue: Promise<void> = Promise.resolve();

  const load = async (): Promise<VlessRegistryState> => {
    try {
      return parseRegistryState(await readFile(path, "utf8"));
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === "ENOENT") return createEmptyVlessRegistryState();
      throw new Error("Unable to restore VLESS registry state");
    }
  };

  const write = async (state: VlessRegistryState): Promise<void> => {
    const directory = dirname(path);
    await mkdir(directory, { recursive: true, mode: 0o700 });
    const temporary = `${path}.${process.pid}.${randomUUID()}.tmp`;
    try {
      await writeFile(temporary, JSON.stringify(state), { encoding: "utf8", mode: 0o600 });
      await rename(temporary, path);
    } catch (error) {
      await rm(temporary, { force: true }).catch(() => undefined);
      throw error;
    }
  };

  return {
    load,
    update(mutator) {
      const pending = writeQueue.then(async () => {
        const current = await load();
        const next = await mutator(current);
        if (!isValidVlessRegistryState(next)) throw new Error("Refusing to persist an invalid VLESS registry state");
        await write(next);
        return next;
      });
      writeQueue = pending.then(() => undefined, () => undefined);
      return pending;
    },
  };
}

let configuredPath: string | null | undefined;
let configuredStore: VlessRegistryStore | null = null;

export function getVlessRegistryStore(): VlessRegistryStore | null {
  const path = process.env.SEMKAVPN_VLESS_REGISTRY_FILE?.trim() || null;
  if (path !== configuredPath) {
    configuredPath = path;
    configuredStore = path ? createVlessRegistryStore(path) : null;
  }
  return configuredStore;
}

export async function getRegisteredVlessServers(): Promise<RegisteredVlessServer[]> {
  const store = getVlessRegistryStore();
  return store ? (await store.load()).servers : [];
}

export function toRegisteredVlessServerSummary(server: RegisteredVlessServer): RegisteredVlessServerSummary {
  return {
    id: server.id,
    label: server.label,
    kind: server.kind,
    status: server.status,
    country: server.country,
    createdAt: server.createdAt,
    updatedAt: server.updatedAt,
    lastCheckedAt: server.lastCheckedAt,
    lastSuccessfulCheckAt: server.lastSuccessfulCheckAt,
    latencyMs: server.latencyMs,
    checkCount: server.checkCount,
    successfulCheckCount: server.successfulCheckCount,
    consecutiveFailures: server.consecutiveFailures,
    uptimePercent: server.checkCount > 0 ? Math.round((server.successfulCheckCount / server.checkCount) * 1_000) / 10 : null,
    activeCheckGranted: server.permission.activeCheckGranted,
    attribution: server.permission.attribution,
    node: {
      address: server.node.address,
      port: server.node.port,
      network: server.node.network,
      security: server.node.security,
    },
  };
}
