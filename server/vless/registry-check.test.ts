import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { checkRegisteredVlessServer, refreshRegisteredVlessServers } from "./registry-check";
import { createVlessRegistryStore, toRegisteredVlessServerSummary, type RegisteredVlessServer } from "./registry-store";

function makeServer(): RegisteredVlessServer {
  return {
    id: "server-1",
    label: "Offline fixture",
    kind: "volunteer",
    node: {
      id: "registry-server-1",
      label: "Offline fixture",
      address: "vpn.example.com",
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
    country: null,
    status: "pending",
    createdAt: "2026-12-24T00:00:00.000Z",
    updatedAt: "2026-12-24T00:00:00.000Z",
    lastCheckedAt: null,
    lastSuccessfulCheckAt: null,
    latencyMs: null,
    checkCount: 0,
    successfulCheckCount: 0,
    consecutiveFailures: 0,
  };
}

const verifiedResult = {
  status: "verified" as const,
  reason: "offline fixture",
  probeUrl: "https://probe.example/",
  latencyMs: 24,
};

describe("registered VLESS checks", () => {
  let directory: string;

  beforeEach(async () => {
    directory = await mkdtemp(join(tmpdir(), "semkavpn-registry-check-"));
  });

  afterEach(async () => {
    await rm(directory, { recursive: true, force: true });
  });

  it("pins the geolocated IP and returns a verified node", async () => {
    const checkNode = vi.fn(async () => verifiedResult);
    const result = await checkRegisteredVlessServer(makeServer(), {
      geolocate: async () => ({ address: "8.8.8.8", country: "DE" }),
      checkNode,
      now: () => new Date("2026-12-24T00:00:00.000Z"),
    });
    expect(result.status).toBe("verified");
    expect(checkNode.mock.calls[0]?.[0].address).toBe("8.8.8.8");
    expect(result.node?.sourceId).toBe("registry:server-1");
    expect(result.node?.latencyMs).toBe(24);
  });

  it("does not perform network checks without active-check permission", async () => {
    const server = makeServer();
    const geolocate = vi.fn();
    const checkNode = vi.fn();
    const result = await checkRegisteredVlessServer({
      ...server,
      permission: { ...server.permission, activeCheckGranted: false, activeCheckEvidenceUrl: undefined },
    }, { geolocate, checkNode });
    expect(result.status).toBe("permission_denied");
    expect(result.reasonCode).toBe("active_check_not_granted");
    expect(geolocate).not.toHaveBeenCalled();
    expect(checkNode).not.toHaveBeenCalled();
  });

  it("records failures and restores verified status after a later success", async () => {
    const store = createVlessRegistryStore(join(directory, "registry.json"));
    const server = makeServer();
    await store.update((state) => ({ ...state, servers: [server] }));
    const geolocate = async () => ({ address: "8.8.8.8", country: "DE" });
    await refreshRegisteredVlessServers([server], {
      store,
      geolocate,
      checkNode: async () => ({ status: "failed", reason: "HTTPS probe failed through Xray", probeUrl: "https://probe.example/" }),
      now: () => new Date("2026-12-24T00:00:00.000Z"),
    });
    const failed = (await store.load()).servers[0];
    expect(failed.status).toBe("unverified");
    expect(failed.checkCount).toBe(1);
    expect((await store.load()).history[0]?.reasonCode).toBe("https_failed");

    await refreshRegisteredVlessServers([failed], {
      store,
      geolocate,
      checkNode: async () => verifiedResult,
      now: () => new Date("2026-12-24T01:00:00.000Z"),
    });
    const state = await store.load();
    expect(state.servers[0].status).toBe("verified");
    expect(state.servers[0].lastSuccessfulCheckAt).toBe("2026-12-24T01:00:00.000Z");
    expect(toRegisteredVlessServerSummary(state.servers[0]).uptimePercent).toBe(50);
  });

  it("blocks RU and BY before opening an Xray connection", async () => {
    const checkNode = vi.fn();
    const result = await checkRegisteredVlessServer(makeServer(), {
      geolocate: async () => ({ address: "8.8.8.8", country: "RU" }),
      checkNode,
    });
    expect(result.status).toBe("failed");
    expect(result.reasonCode).toBe("region_blocked");
    expect(checkNode).not.toHaveBeenCalled();
  });
});
