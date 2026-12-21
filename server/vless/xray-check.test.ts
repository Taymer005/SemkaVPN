import { describe, expect, it } from "vitest";
import { checkVlessWithXray } from "./xray-check";

const node = {
  id: "node-1",
  label: "Germany",
  address: "vpn.example.com",
  port: 443,
  uuid: "11111111-1111-4111-8111-111111111111",
  network: "ws" as const,
  security: "tls" as const,
  healthy: false,
  tlsServerName: "vpn.example.com",
  path: "/edge",
};

describe("Xray VLESS checker", () => {
  it("does not mark a node working when the Xray binary is unavailable", async () => {
    const result = await checkVlessWithXray(node, { xrayBinary: "/definitely-missing/xray", curlBinary: "/definitely-missing/curl", timeoutMs: 1_000 });
    expect(result.status).toBe("unverified");
    expect(result.reason).toContain("unavailable");
  });
});
