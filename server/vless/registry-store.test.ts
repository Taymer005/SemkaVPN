import { mkdtemp, readFile, rm, stat, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  createVlessRegistryStore,
  isValidVlessRegistryPermission,
  toRegisteredVlessServerSummary,
  type RegisteredVlessServer,
} from "./registry-store";

const server: RegisteredVlessServer = {
  id: "server-1",
  label: "Offline fixture",
  kind: "own",
  node: {
    id: "registry-server-1",
    label: "Offline fixture",
    address: "8.8.8.8",
    port: 443,
    uuid: "11111111-1111-4111-8111-111111111111",
    network: "ws",
    security: "tls",
    healthy: false,
    tlsServerName: "vpn.example.com",
    path: "/edge",
    publicKey: "offline-public-key",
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

describe("VLESS registry persistence", () => {
  let directory: string;

  beforeEach(async () => {
    directory = await mkdtemp(join(tmpdir(), "semkavpn-registry-"));
  });

  afterEach(async () => {
    await rm(directory, { recursive: true, force: true });
  });

  it("round-trips atomically with private permissions and secret-free summaries", async () => {
    const path = join(directory, "registry.json");
    const store = createVlessRegistryStore(path);
    await store.update((state) => ({ ...state, servers: [server] }));
    expect((await store.load()).servers).toEqual([server]);
    if (process.platform !== "win32") {
      expect((await stat(path)).mode & 0o777).toBe(0o600);
    }
    const summary = toRegisteredVlessServerSummary(server);
    expect(JSON.stringify(summary)).not.toContain(server.node.uuid);
    expect(JSON.stringify(summary)).not.toContain("publicKey");
    expect(JSON.stringify(summary)).not.toContain("rightsEvidenceUrl");
    expect(summary.uptimePercent).toBeNull();
  });

  it("serializes concurrent updates without losing registrations", async () => {
    const store = createVlessRegistryStore(join(directory, "registry.json"));
    const second = { ...server, id: "server-2", label: "Offline fixture 2" };
    await Promise.all([
      store.update((state) => ({ ...state, servers: [...state.servers, server] })),
      store.update((state) => ({ ...state, servers: [...state.servers, second] })),
    ]);
    expect((await store.load()).servers.map((entry) => entry.id).sort()).toEqual(["server-1", "server-2"]);
  });

  it("fails closed on corrupted state without logging its contents", async () => {
    const path = join(directory, "registry.json");
    await writeFile(path, "secret-corrupted-content", "utf8");
    const store = createVlessRegistryStore(path);
    await expect(store.load()).rejects.toThrow("Unable to restore VLESS registry state");
    expect(await readFile(path, "utf8")).toBe("secret-corrupted-content");
  });

  it("requires active-check evidence when active checks are attested", () => {
    expect(isValidVlessRegistryPermission({
      ...server.permission,
      activeCheckEvidenceUrl: undefined,
    })).toBe(false);
    expect(isValidVlessRegistryPermission(server.permission)).toBe(true);
  });
});
