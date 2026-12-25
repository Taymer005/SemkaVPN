import { describe, expect, it } from "vitest";
import { isValidVlessPoolSnapshot } from "./persistence";
import { refreshVlessPool } from "./refresh";
import type { RegisteredVlessServer } from "./registry-store";

const server: RegisteredVlessServer = {
  id: "server-1",
  label: "Offline fixture",
  kind: "own",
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

const options = {
  geolocate: async () => ({ address: "8.8.8.8", country: "DE" }),
  now: () => new Date("2026-12-24T00:00:00.000Z"),
};

describe("registered server pool integration", () => {
  it("merges verified registered nodes into a valid fastest-first subscription", async () => {
    const snapshot = await refreshVlessPool([], {
      ...options,
      registeredServers: [server],
      checkNode: async () => ({ status: "verified", reason: "offline", probeUrl: "https://probe.example/", latencyMs: 20 }),
    });
    expect(snapshot.verifiedCount).toBe(1);
    expect(snapshot.registeredServerCount).toBe(1);
    expect(snapshot.registeredVerifiedCount).toBe(1);
    expect(snapshot.fastest?.sourceId).toBe("registry:server-1");
    expect(isValidVlessPoolSnapshot(snapshot)).toBe(true);
    expect(Buffer.from(snapshot.subscription, "base64").toString("utf8")).toContain("vless://");
  });

  it("removes a failed registered node and returns it after a later success", async () => {
    const failed = await refreshVlessPool([], {
      ...options,
      registeredServers: [server],
      checkNode: async () => ({ status: "failed", reason: "offline failure", probeUrl: "https://probe.example/" }),
    });
    expect(failed.verifiedCount).toBe(0);
    expect(failed.fastest).toBeNull();
    expect(failed.subscription).toBe("");
    expect(isValidVlessPoolSnapshot(failed)).toBe(true);

    const restored = await refreshVlessPool([], {
      ...options,
      registeredServers: [server],
      checkNode: async () => ({ status: "verified", reason: "offline", probeUrl: "https://probe.example/", latencyMs: 20 }),
    });
    expect(restored.verifiedCount).toBe(1);
    expect(restored.subscription).not.toBe("");
  });
});
