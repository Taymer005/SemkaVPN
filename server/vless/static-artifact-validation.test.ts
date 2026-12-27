import { mkdtemp, mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { validateStaticArtifacts } from "../../scripts/validate-static-artifacts";
import { buildSubscription, buildVlessLink, type VlessNode } from "./link";

const node = {
  id: "approved-1",
  label: "Approved node",
  address: "8.8.8.8",
  port: 443,
  uuid: "550e8400-e29b-41d4-a716-446655440000",
  network: "tcp",
  security: "tls",
  tlsServerName: "example.net",
  healthy: true,
  verified: true,
  sourceId: "approved-feed",
  country: "DE",
  latencyMs: 32,
  checkedAt: "2026-12-24T00:00:00.000Z",
} satisfies VlessNode & { verified: true; sourceId: string; country: string; latencyMs: number; checkedAt: string };

describe("static artifact subscription validation", () => {
  let output: string;

  beforeEach(async () => {
    output = await mkdtemp(join(tmpdir(), "semkavpn-artifacts-"));
    await Promise.all([
      mkdir(join(output, "api", "vless"), { recursive: true }),
      mkdir(join(output, "sub"), { recursive: true }),
    ]);
    await Promise.all([
      writeFile(join(output, "index.html"), "<!doctype html><html></html>", "utf8"),
      writeFile(join(output, "404.html"), "<!doctype html><html></html>", "utf8"),
    ]);
  });

  afterEach(async () => {
    await rm(output, { recursive: true, force: true });
  });

  async function writeArtifacts(automaticUri = buildVlessLink({ ...node, label: "SemkaVPN - Auto" }), subscription = buildSubscription([node])) {
    const metadata = {
      id: node.id,
      label: "SemkaVPN - #Германия #1",
      address: node.address,
      country: node.country,
      latencyMs: node.latencyMs,
      sourceId: node.sourceId,
      checkedAt: node.checkedAt,
    };
    await Promise.all([
      writeFile(join(output, "api", "vless", "status.json"), JSON.stringify({
        stale: false,
        verifiedCount: 1,
        servers: [metadata],
        fastest: { ...metadata, label: "SemkaVPN - Auto" },
      }), "utf8"),
      writeFile(join(output, "api", "vless", "auto.json"), JSON.stringify({
        selection: "fastest-verified",
        checkedAt: node.checkedAt,
        server: { ...metadata, label: "SemkaVPN - Auto", uri: automaticUri },
      }), "utf8"),
      writeFile(join(output, "sub", "auto.txt"), subscription, "utf8"),
    ]);
  }

  it("accepts a non-empty canonical base64 subscription and its fastest link", async () => {
    await writeArtifacts();
    expect(validateStaticArtifacts(output, "/SemkaVPN/")).toMatchObject({ base: "/SemkaVPN/", verifiedCount: 1, stale: false });
  });

  it("rejects a subscription that does not request hourly HAPP updates", async () => {
    const legacy = Buffer.from(buildVlessLink(node), "utf8").toString("base64");
    await writeArtifacts(buildVlessLink(node), legacy);
    expect(() => validateStaticArtifacts(output, "/SemkaVPN/")).toThrow("one-hour profile update interval");
  });

  it("rejects a subscription whose first link is not the fastest node", async () => {
    await writeArtifacts(buildVlessLink({ ...node, address: "9.9.9.9", label: "SemkaVPN - Auto" }));
    expect(() => validateStaticArtifacts(output, "/SemkaVPN/")).toThrow("Fastest VLESS URI");
  });

  it("rejects private REALITY fields in public status", async () => {
    await writeArtifacts();
    const statusPath = join(output, "api", "vless", "status.json");
    const status = JSON.parse(await readFile(statusPath, "utf8")) as Record<string, unknown>;
    status.servers = [{ ...node, spiderX: "/private" }];
    await writeFile(statusPath, JSON.stringify(status), "utf8");

    expect(() => validateStaticArtifacts(output, "/SemkaVPN/")).toThrow("private VLESS configuration fields");
  });
});
