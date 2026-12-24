import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { TrpcContext } from "../_core/context";
import { appRouter } from "../routers";
import { geolocateVlessEndpoint } from "./geo";
import { createVlessPoolStore } from "./persistence";
import {
  getVlessAutoServer,
  getVlessSubscription,
  stopVlessRefreshRuntime,
  syncVlessRegistry,
} from "./runtime";
import { checkVlessWithXray } from "./xray-check";

vi.mock("./geo", async (importOriginal) => {
  const actual = await importOriginal<typeof import("./geo")>();
  return { ...actual, geolocateVlessEndpoint: vi.fn() };
});

vi.mock("./xray-check", async (importOriginal) => {
  const actual = await importOriginal<typeof import("./xray-check")>();
  return { ...actual, checkVlessWithXray: vi.fn() };
});

const uuid = "11111111-1111-4111-8111-111111111111";
const input = {
  label: "Offline publication fixture",
  kind: "own" as const,
  address: "8.8.8.8",
  port: 443,
  uuid,
  network: "tcp" as const,
  security: "tls" as const,
  tlsServerName: "vpn.example.com",
  permissionGranted: true as const,
  publicAccessGranted: true as const,
  activeCheckGranted: true,
  rightsEvidenceUrl: "https://example.net/terms",
  publicAccessEvidenceUrl: "https://example.net/access",
  activeCheckEvidenceUrl: "https://example.net/checks",
  attribution: "Offline publication fixture",
};

function adminContext(): TrpcContext {
  return {
    user: {
      id: 1,
      openId: "offline-admin",
      name: "Offline fixture",
      email: null,
      loginMethod: null,
      teamRole: null,
      role: "admin",
      createdAt: new Date("2026-12-24T00:00:00.000Z"),
      updatedAt: new Date("2026-12-24T00:00:00.000Z"),
      lastSignedIn: new Date("2026-12-24T00:00:00.000Z"),
    },
    req: { protocol: "https", headers: {} } as TrpcContext["req"],
    res: {} as TrpcContext["res"],
  };
}

describe("approved server publication", () => {
  let directory: string;
  let previousRegistry: string | undefined;
  let previousPool: string | undefined;

  beforeEach(async () => {
    directory = await mkdtemp(join(tmpdir(), "semkavpn-publication-"));
    previousRegistry = process.env.SEMKAVPN_VLESS_REGISTRY_FILE;
    previousPool = process.env.SEMKAVPN_VLESS_STATE_FILE;
    process.env.SEMKAVPN_VLESS_REGISTRY_FILE = join(directory, "registry.json");
    process.env.SEMKAVPN_VLESS_STATE_FILE = join(directory, "pool.json");
    stopVlessRefreshRuntime();
    syncVlessRegistry([], []);
    vi.mocked(geolocateVlessEndpoint).mockResolvedValue({ address: "8.8.8.8", country: "DE" });
    vi.mocked(checkVlessWithXray).mockResolvedValue({
      status: "verified",
      reason: "offline fixture",
      probeUrl: "https://probe.example/",
      latencyMs: 20,
    });
  });

  afterEach(async () => {
    stopVlessRefreshRuntime();
    syncVlessRegistry([], []);
    if (previousRegistry === undefined) delete process.env.SEMKAVPN_VLESS_REGISTRY_FILE;
    else process.env.SEMKAVPN_VLESS_REGISTRY_FILE = previousRegistry;
    if (previousPool === undefined) delete process.env.SEMKAVPN_VLESS_STATE_FILE;
    else process.env.SEMKAVPN_VLESS_STATE_FILE = previousPool;
    await rm(directory, { recursive: true, force: true });
  });

  it("publishes a successful manual check without waiting for the hourly refresh", async () => {
    const caller = appRouter.createCaller(adminContext());
    const created = await caller.vlessAdmin.register(input);
    const result = await caller.vlessAdmin.check({ id: created.server.id });

    expect(result.outcome.status).toBe("verified");
    expect(result.server.status).toBe("verified");
    expect(getVlessAutoServer()?.server.uri).toContain("vless://");
    expect(getVlessSubscription()).not.toBe("");
    const stored = await createVlessPoolStore(process.env.SEMKAVPN_VLESS_STATE_FILE!).load();
    expect(stored?.verifiedCount).toBe(1);
    expect(stored?.subscription).toBe(getVlessSubscription());
  });
});
