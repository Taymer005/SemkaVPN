import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { buildSubscription } from "./link";
import { createVlessPoolStore } from "./persistence";
import { createVlessRegistryStore, type RegisteredVlessServer } from "./registry-store";
import { refreshVlessPool, type VlessPoolSnapshot } from "./refresh";
import {
  getVlessAutoServer,
  getVlessRuntimeStatus,
  getVlessSubscription,
  refreshVlessRuntime,
  startVlessRefreshRuntime,
  stopVlessRefreshRuntime,
  syncVlessRegistry,
} from "./runtime";

vi.mock("./refresh", () => ({ refreshVlessPool: vi.fn() }));

const refreshMock = vi.mocked(refreshVlessPool);

function makeServer(): RegisteredVlessServer {
  return {
    id: "server-1",
    label: "Offline fixture",
    kind: "own",
    node: {
      id: "registry-server-1",
      label: "Offline fixture",
      address: "8.8.8.8",
      port: 443,
      uuid: "11111111-1111-4111-8111-111111111111",
      network: "tcp",
      security: "tls",
      healthy: false,
      tlsServerName: "vpn.example.com",
    },
    permission: {
      permissionGranted: true,
      publicAccessGranted: true,
      activeCheckGranted: true,
      rightsEvidenceUrl: "https://example.net/terms",
      publicAccessEvidenceUrl: "https://example.net/access",
      activeCheckEvidenceUrl: "https://example.net/checks",
      attribution: "Offline fixture",
    },
    deniedRegions: ["RU", "BY"],
    country: "DE",
    status: "verified",
    createdAt: "2026-12-24T00:00:00.000Z",
    updatedAt: "2026-12-24T00:00:00.000Z",
    lastCheckedAt: "2026-12-24T00:00:00.000Z",
    lastSuccessfulCheckAt: "2026-12-24T00:00:00.000Z",
    latencyMs: 20,
    checkCount: 1,
    successfulCheckCount: 1,
    consecutiveFailures: 0,
  };
}

function makeSnapshot(server: RegisteredVlessServer): VlessPoolSnapshot {
  const checkedAt = new Date().toISOString();
  const node = {
    ...server.node,
    sourceId: `registry:${server.id}`,
    country: "DE",
    healthy: true as const,
    verified: true as const,
    latencyMs: 20,
    checkedAt,
  };
  return {
    checkedAt,
    durationMs: 1,
    sourceDiagnostics: [],
    sourceCount: 0,
    enabledSourceCount: 0,
    fetchedSourceCount: 0,
    candidateCount: 1,
    deduplicatedCount: 0,
    geolocatedCount: 1,
    verifiedCount: 1,
    rejectedCount: 0,
    fastest: node,
    servers: [node],
    subscription: buildSubscription([node]),
    registeredServerCount: 1,
    registeredCandidateCount: 1,
    registeredVerifiedCount: 1,
    registeredDiagnostics: [{
      serverId: server.id,
      state: "verified",
      reasonCode: "ok",
      lastCheckedAt: checkedAt,
      latencyMs: 20,
      country: "DE",
    }],
  };
}

function makeEmptySnapshot(): VlessPoolSnapshot {
  return {
    checkedAt: new Date().toISOString(),
    durationMs: 1,
    sourceDiagnostics: [],
    sourceCount: 0,
    enabledSourceCount: 0,
    fetchedSourceCount: 0,
    candidateCount: 0,
    deduplicatedCount: 0,
    geolocatedCount: 0,
    verifiedCount: 0,
    rejectedCount: 0,
    fastest: null,
    servers: [],
    subscription: "",
  };
}

async function flushPromises(): Promise<void> {
  for (let index = 0; index < 12; index += 1) await Promise.resolve();
}

describe("runtime registry synchronization", () => {
  let directory: string;
  let previousRegistry: string | undefined;
  let previousPool: string | undefined;

  beforeEach(async () => {
    directory = await mkdtemp(join(tmpdir(), "semkavpn-runtime-registry-"));
    previousRegistry = process.env.SEMKAVPN_VLESS_REGISTRY_FILE;
    previousPool = process.env.SEMKAVPN_VLESS_STATE_FILE;
    process.env.SEMKAVPN_VLESS_REGISTRY_FILE = join(directory, "registry.json");
    process.env.SEMKAVPN_VLESS_STATE_FILE = join(directory, "pool.json");
    stopVlessRefreshRuntime();
    syncVlessRegistry([], []);
    refreshMock.mockReset();
  });

  afterEach(async () => {
    stopVlessRefreshRuntime();
    syncVlessRegistry([], []);
    await flushPromises();
    if (previousRegistry === undefined) delete process.env.SEMKAVPN_VLESS_REGISTRY_FILE;
    else process.env.SEMKAVPN_VLESS_REGISTRY_FILE = previousRegistry;
    if (previousPool === undefined) delete process.env.SEMKAVPN_VLESS_STATE_FILE;
    else process.env.SEMKAVPN_VLESS_STATE_FILE = previousPool;
    await rm(directory, { recursive: true, force: true });
  });

  it("removes a deleted registry node from the live subscription immediately", async () => {
    const server = makeServer();
    const store = createVlessRegistryStore(process.env.SEMKAVPN_VLESS_REGISTRY_FILE!);
    await store.update((state) => ({ ...state, servers: [server] }));
    refreshMock.mockResolvedValue(makeSnapshot(server));
    await refreshVlessRuntime();
    expect(getVlessSubscription()).not.toBe("");
    expect(getVlessAutoServer()).not.toBeNull();

    syncVlessRegistry([], []);
    expect(getVlessSubscription()).toBe("");
    expect(getVlessAutoServer()).toBeNull();
    expect(getVlessRuntimeStatus().verifiedCount).toBe(0);
  });

  it("discards an in-flight snapshot when the registry changes", async () => {
    const server = makeServer();
    const store = createVlessRegistryStore(process.env.SEMKAVPN_VLESS_REGISTRY_FILE!);
    await store.update((state) => ({ ...state, servers: [server] }));
    let resolveRefresh!: (snapshot: VlessPoolSnapshot) => void;
    refreshMock.mockReturnValue(new Promise((resolve) => { resolveRefresh = resolve; }));
    const flight = refreshVlessRuntime();
    const rejection = expect(flight).rejects.toThrow("registry changed");
    for (let attempt = 0; attempt < 100 && refreshMock.mock.calls.length === 0; attempt += 1) {
      await new Promise((resolve) => setTimeout(resolve, 5));
    }
    expect(refreshMock).toHaveBeenCalledOnce();

    syncVlessRegistry([], []);
    resolveRefresh(makeSnapshot(server));
    await rejection;
    expect(getVlessSubscription()).toBe("");
    expect(getVlessAutoServer()).toBeNull();
  });

  it("does not restore a node whose registry status is unverified", async () => {
    const server = { ...makeServer(), status: "unverified" as const };
    const registryStore = createVlessRegistryStore(process.env.SEMKAVPN_VLESS_REGISTRY_FILE!);
    await registryStore.update((state) => ({ ...state, servers: [server] }));
    const poolStore = createVlessPoolStore(process.env.SEMKAVPN_VLESS_STATE_FILE!);
    await poolStore.save(makeSnapshot(server));

    refreshMock.mockRejectedValueOnce(new Error("reset runtime"));
    await expect(refreshVlessRuntime()).rejects.toThrow("reset runtime");

    let resolveRefresh!: (snapshot: VlessPoolSnapshot) => void;
    refreshMock.mockReturnValue(new Promise((resolve) => { resolveRefresh = resolve; }));
    const stop = startVlessRefreshRuntime(60);
    for (let attempt = 0; attempt < 100 && refreshMock.mock.calls.length < 2; attempt += 1) {
      await new Promise((resolve) => setTimeout(resolve, 5));
    }
    expect(refreshMock).toHaveBeenCalledTimes(2);
    expect(getVlessSubscription()).toBe("");
    expect(getVlessAutoServer()).toBeNull();

    resolveRefresh(makeEmptySnapshot());
    for (let attempt = 0; attempt < 100 && getVlessRuntimeStatus().refreshInProgress; attempt += 1) {
      await new Promise((resolve) => setTimeout(resolve, 5));
    }
    expect(getVlessRuntimeStatus().refreshInProgress).toBe(false);
    stop();
  });
});
