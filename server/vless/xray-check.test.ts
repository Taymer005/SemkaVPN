import { describe, expect, it } from "vitest";
import { checkVlessWithXray } from "./xray-check";
import type { VlessNode } from "./link";

const node = {
  id: "node-1",
  label: "Germany",
  address: "8.8.8.8",
  port: 443,
  uuid: "11111111-1111-4111-8111-111111111111",
  network: "ws" as const,
  security: "tls" as const,
  healthy: false,
  tlsServerName: "vpn.example.com",
  path: "/edge",
};

describe("Xray VLESS checker", () => {
  it("rejects non-HTTPS health-check URLs before starting subprocesses", async () => {
    const result = await checkVlessWithXray(node, { probeUrl: "http://127.0.0.1/admin" });
    expect(result.status).toBe("failed");
    expect(result.reason).toContain("HTTPS");
  });

  it("rejects local health-check targets before starting subprocesses", async () => {
    const result = await checkVlessWithXray(node, { probeUrl: "https://127.0.0.1/admin", xrayBinary: "/definitely-missing/xray" });
    expect(result.status).toBe("failed");
    expect(result.reason).toContain("public HTTPS");
  });

  it("rejects hostname targets instead of letting Xray resolve them", async () => {
    const result = await checkVlessWithXray({ ...node, address: "vpn.example.com" }, { xrayBinary: "/definitely-missing/xray" });
    expect(result.status).toBe("failed");
    expect(result.reason).toContain("public IP");
  });

  it("does not mark a node working when the Xray binary is unavailable", async () => {
    const result = await checkVlessWithXray(node, { xrayBinary: "/definitely-missing/xray", curlBinary: "/definitely-missing/curl", timeoutMs: 1_000 });
    expect(result.status).toBe("unverified");
    expect(result.reason).toContain("unavailable");
  });

  it("rejects an invalid node before starting Xray", async () => {
    const invalid = { ...node, network: "http" } as unknown as VlessNode;
    const result = await checkVlessWithXray(invalid, { xrayBinary: "/definitely-missing/xray" });
    expect(result.status).toBe("failed");
    expect(result.reason).toContain("transport");
  });
});
