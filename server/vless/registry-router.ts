import { randomBytes } from "node:crypto";
import { TRPCError } from "@trpc/server";
import { z } from "zod";
import { adminProcedure, router } from "../_core/trpc";
import { validateVlessNode, type VlessNode } from "./link";
import { vlessNodeKey } from "./ingest";
import { refreshRegisteredVlessServers, type RegisteredCheckOutcome } from "./registry-check";
import { publishVerifiedRegisteredServer, syncVlessRegistry } from "./runtime";
import {
  appendVlessRegistryEvent,
  getVlessRegistryStore,
  isValidVlessRegistryPermission,
  toRegisteredVlessServerSummary,
  type RegisteredVlessServer,
  type VlessRegistryStore,
} from "./registry-store";

const evidenceSchema = z.string().min(1).max(2_048);
const idSchema = z.string().min(1).max(64);

export const registerVlessServerSchema = z.object({
  label: z.string().trim().min(1).max(80),
  kind: z.enum(["own", "volunteer"]),
  address: z.string().trim().min(1).max(253),
  port: z.number().int().min(1).max(65_535),
  uuid: z.string().min(1).max(36),
  network: z.enum(["tcp", "ws", "grpc"]),
  security: z.enum(["none", "tls", "reality"]),
  tlsServerName: z.string().max(253).optional(),
  path: z.string().max(2_048).optional(),
  serviceName: z.string().max(255).optional(),
  publicKey: z.string().max(512).optional(),
  shortId: z.string().max(128).optional(),
  fingerprint: z.string().max(64).optional(),
  flow: z.literal("xtls-rprx-vision").optional(),
  permissionGranted: z.literal(true),
  publicAccessGranted: z.literal(true),
  activeCheckGranted: z.boolean().default(false),
  rightsEvidenceUrl: evidenceSchema,
  publicAccessEvidenceUrl: evidenceSchema,
  activeCheckEvidenceUrl: evidenceSchema.optional(),
  attribution: z.string().trim().min(3).max(300),
  deniedRegions: z.array(z.string().regex(/^[A-Z]{2}$/)).max(20).optional(),
});

export type RegisterVlessServerInput = z.infer<typeof registerVlessServerSchema>;

function requireStore(): VlessRegistryStore {
  const store = getVlessRegistryStore();
  if (!store) {
    throw new TRPCError({ code: "PRECONDITION_FAILED", message: "VLESS registry persistence is not configured" });
  }
  return store;
}

function makeRecord(input: RegisterVlessServerInput): RegisteredVlessServer {
  const id = randomBytes(16).toString("hex");
  const now = new Date().toISOString();
  const node: VlessNode = {
    id: `registry-${id}`,
    label: input.label,
    address: input.address,
    port: input.port,
    uuid: input.uuid,
    network: input.network,
    security: input.security,
    healthy: false,
    ...(input.tlsServerName !== undefined ? { tlsServerName: input.tlsServerName } : {}),
    ...(input.path !== undefined ? { path: input.path } : {}),
    ...(input.serviceName !== undefined ? { serviceName: input.serviceName } : {}),
    ...(input.publicKey !== undefined ? { publicKey: input.publicKey } : {}),
    ...(input.shortId !== undefined ? { shortId: input.shortId } : {}),
    ...(input.fingerprint !== undefined ? { fingerprint: input.fingerprint } : {}),
    ...(input.flow !== undefined ? { flow: input.flow } : {}),
  };
  if (validateVlessNode(node).length > 0) {
    throw new TRPCError({ code: "BAD_REQUEST", message: "Invalid VLESS server configuration" });
  }
  const permission = {
    permissionGranted: true as const,
    publicAccessGranted: true as const,
    activeCheckGranted: input.activeCheckGranted,
    rightsEvidenceUrl: input.rightsEvidenceUrl,
    publicAccessEvidenceUrl: input.publicAccessEvidenceUrl,
    ...(input.activeCheckEvidenceUrl !== undefined ? { activeCheckEvidenceUrl: input.activeCheckEvidenceUrl } : {}),
    attribution: input.attribution,
  };
  if (!isValidVlessRegistryPermission(permission)) {
    throw new TRPCError({ code: "BAD_REQUEST", message: "Permission evidence must be valid HTTPS URLs without credentials or fragments" });
  }
  return {
    id,
    label: input.label,
    kind: input.kind,
    node,
    permission,
    deniedRegions: Array.from(new Set(["RU", "BY", ...(input.deniedRegions ?? [])])),
    country: null,
    status: "pending",
    createdAt: now,
    updatedAt: now,
    lastCheckedAt: null,
    lastSuccessfulCheckAt: null,
    latencyMs: null,
    checkCount: 0,
    successfulCheckCount: 0,
    consecutiveFailures: 0,
  };
}

export async function registerVlessServer(input: RegisterVlessServerInput): Promise<ReturnType<typeof toRegisteredVlessServerSummary>> {
  const store = requireStore();
  const record = makeRecord(input);
  const updated = await store.update((state) => {
    if (state.servers.some((server) => vlessNodeKey(server.node) === vlessNodeKey(record.node))) {
      throw new TRPCError({ code: "CONFLICT", message: "This VLESS server is already registered" });
    }
    return appendVlessRegistryEvent({ ...state, servers: [...state.servers, record] }, {
      id: randomBytes(16).toString("hex"),
      type: "server_registered",
      entityId: record.id,
      occurredAt: record.createdAt,
      reasonCode: "ok",
    });
  });
  syncVlessRegistry(
    updated.servers.map((server) => server.id),
    updated.servers.filter((server) => server.status === "verified").map((server) => server.id),
  );
  return toRegisteredVlessServerSummary(record);
}

export async function listVlessRegistry() {
  const store = getVlessRegistryStore();
  if (!store) return { persistenceEnabled: false, servers: [], history: [], events: [] };
  const state = await store.load();
  return {
    persistenceEnabled: true,
    servers: state.servers.map(toRegisteredVlessServerSummary),
    history: state.history.slice(-100).reverse(),
    events: (state.events ?? []).slice(-100).reverse(),
  };
}

export async function deleteVlessServer(id: string): Promise<{ success: true }> {
  const store = requireStore();
  const updated = await store.update((state) => {
    if (!state.servers.some((server) => server.id === id)) {
      throw new TRPCError({ code: "NOT_FOUND", message: "VLESS server not found" });
    }
    return appendVlessRegistryEvent({
      ...state,
      servers: state.servers.filter((server) => server.id !== id),
      history: state.history.filter((entry) => entry.serverId !== id),
    }, {
      id: randomBytes(16).toString("hex"),
      type: "server_deleted",
      entityId: id,
      occurredAt: new Date().toISOString(),
      reasonCode: "ok",
    });
  });
  syncVlessRegistry(
    updated.servers.map((server) => server.id),
    updated.servers.filter((server) => server.status === "verified").map((server) => server.id),
  );
  return { success: true };
}

function outcomeSummary(outcome: RegisteredCheckOutcome) {
  return {
    serverId: outcome.serverId,
    checkedAt: outcome.checkedAt,
    status: outcome.status,
    latencyMs: outcome.latencyMs,
    reasonCode: outcome.reasonCode,
    country: outcome.country,
  };
}

export async function checkVlessServer(id: string) {
  const store = requireStore();
  const state = await store.load();
  const server = state.servers.find((entry) => entry.id === id);
  if (!server) throw new TRPCError({ code: "NOT_FOUND", message: "VLESS server not found" });
  const result = await refreshRegisteredVlessServers([server], { store });
  const updated = await store.load();
  const updatedServer = updated.servers.find((entry) => entry.id === id);
  if (!updatedServer) throw new TRPCError({ code: "NOT_FOUND", message: "VLESS server was removed during the check" });
  const outcome = result.outcomes[0];
  if (!outcome) throw new TRPCError({ code: "INTERNAL_SERVER_ERROR", message: "VLESS check did not produce a result" });
  syncVlessRegistry(
    updated.servers.map((server) => server.id),
    updated.servers.filter((server) => server.status === "verified").map((server) => server.id),
  );
  if (outcome.status === "verified" && outcome.node) {
    await publishVerifiedRegisteredServer(id, outcome.node, updated.servers);
  }
  return { server: toRegisteredVlessServerSummary(updatedServer), outcome: outcomeSummary(outcome) };
}

export const vlessAdminRouter = router({
  list: adminProcedure.query(listVlessRegistry),
  register: adminProcedure.input(registerVlessServerSchema).mutation(async ({ input }) => ({
    server: await registerVlessServer(input),
  })),
  check: adminProcedure.input(z.object({ id: idSchema })).mutation(({ input }) => checkVlessServer(input.id)),
  delete: adminProcedure.input(z.object({ id: idSchema })).mutation(({ input }) => deleteVlessServer(input.id)),
});
