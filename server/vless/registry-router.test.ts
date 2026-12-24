import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { TrpcContext } from "../_core/context";
import { appRouter } from "../routers";

const uuid = "11111111-1111-4111-8111-111111111111";
const input = {
  label: "Offline fixture",
  kind: "own" as const,
  address: "vpn.example.com",
  port: 443,
  uuid,
  network: "ws" as const,
  security: "tls" as const,
  tlsServerName: "vpn.example.com",
  path: "/edge",
  permissionGranted: true as const,
  publicAccessGranted: true as const,
  activeCheckGranted: false,
  rightsEvidenceUrl: "https://example.net/terms",
  publicAccessEvidenceUrl: "https://example.net/access",
  attribution: "Offline fixture",
};

function context(role: "admin" | "user" | null): TrpcContext {
  return {
    user: role ? {
      id: 1,
      openId: `offline-${role}`,
      name: "Offline fixture",
      email: null,
      loginMethod: null,
      teamRole: null,
      role,
      createdAt: new Date("2026-12-24T00:00:00.000Z"),
      updatedAt: new Date("2026-12-24T00:00:00.000Z"),
      lastSignedIn: new Date("2026-12-24T00:00:00.000Z"),
    } : null,
    req: { protocol: "https", headers: {} } as TrpcContext["req"],
    res: {} as TrpcContext["res"],
  };
}

describe("VLESS admin registry API", () => {
  let directory: string;
  let previousPath: string | undefined;

  beforeEach(async () => {
    directory = await mkdtemp(join(tmpdir(), "semkavpn-registry-api-"));
    previousPath = process.env.SEMKAVPN_VLESS_REGISTRY_FILE;
    process.env.SEMKAVPN_VLESS_REGISTRY_FILE = join(directory, "registry.json");
  });

  afterEach(async () => {
    if (previousPath === undefined) delete process.env.SEMKAVPN_VLESS_REGISTRY_FILE;
    else process.env.SEMKAVPN_VLESS_REGISTRY_FILE = previousPath;
    await rm(directory, { recursive: true, force: true });
  });

  it("rejects non-admin and anonymous callers", async () => {
    const user = appRouter.createCaller(context("user"));
    await expect(user.vlessAdmin.list()).rejects.toMatchObject({ code: "FORBIDDEN" });
    await expect(user.vlessAdmin.register(input)).rejects.toMatchObject({ code: "FORBIDDEN" });
    await expect(user.vlessAdmin.check({ id: "server-1" })).rejects.toMatchObject({ code: "FORBIDDEN" });
    await expect(user.vlessAdmin.delete({ id: "server-1" })).rejects.toMatchObject({ code: "FORBIDDEN" });
    const anonymous = appRouter.createCaller(context(null));
    await expect(anonymous.vlessAdmin.list()).rejects.toMatchObject({ code: "FORBIDDEN" });
  });

  it("registers, lists and deletes a server without exposing credentials", async () => {
    const caller = appRouter.createCaller(context("admin"));
    const created = await caller.vlessAdmin.register(input);
    expect(created.server.label).toBe("Offline fixture");
    expect(JSON.stringify(created)).not.toContain(uuid);
    const listed = await caller.vlessAdmin.list();
    expect(listed.persistenceEnabled).toBe(true);
    expect(listed.servers).toHaveLength(1);
    expect(listed.events.some((event) => event.type === "server_registered")).toBe(true);
    expect(JSON.stringify(listed)).not.toContain(uuid);
    await expect(caller.vlessAdmin.register(input)).rejects.toMatchObject({ code: "CONFLICT" });
    await caller.vlessAdmin.delete({ id: created.server.id });
    const afterDelete = await caller.vlessAdmin.list();
    expect(afterDelete.servers).toHaveLength(0);
    expect(afterDelete.events.some((event) => event.type === "server_deleted")).toBe(true);
  });

  it("returns a permission-denied check without making a network request", async () => {
    const caller = appRouter.createCaller(context("admin"));
    const created = await caller.vlessAdmin.register(input);
    const result = await caller.vlessAdmin.check({ id: created.server.id });
    expect(result.outcome.status).toBe("permission_denied");
    expect(result.outcome.reasonCode).toBe("active_check_not_granted");
    expect(result.server.status).toBe("disabled");
    expect((await caller.vlessAdmin.list()).events.some((event) => event.type === "permission_denied")).toBe(true);
  });

  it("rejects invalid permission evidence", async () => {
    const caller = appRouter.createCaller(context("admin"));
    await expect(caller.vlessAdmin.register({
      ...input,
      rightsEvidenceUrl: "http://example.net/terms",
    })).rejects.toMatchObject({ code: "BAD_REQUEST" });
  });
});
