import { describe, expect, it } from "vitest";
import { checkVlessWithXray, createXrayConfig } from "./xray-check";
import { parseVlessPayload, type VlessSource } from "./ingest";
import { buildRegistryFromOperatorNodes } from "./registry-nodes";
import { compareByPerformance } from "./ranking";

const uuid = "11111111-1111-4111-8111-111111111111";
const link = `vless://${uuid}@8.8.8.8:443?type=raw&security=reality&flow=xtls-rprx-vision&sni=www.example.com&pbk=public-key#My%20node`;
const entry = {
  link,
  operator: "tester",
  consentUrl: "https://github.com/Taymer005/SemkaVPN/issues/7",
  permissionGranted: true,
  publicAccessGranted: true,
  activeCheckGranted: true,
};
const source: VlessSource = {
  id: "test", url: "https://example.org/feed", permissionGranted: true, publicAccessGranted: true, allowedProtocols: ["vless"],
};

describe("operator nodes", () => {
  it("turns an installer entry into a registry record", () => {
    const { state, rejected } = buildRegistryFromOperatorNodes([entry]);
    expect(rejected).toEqual([]);
    expect(state.servers[0]).toMatchObject({
      label: "My node", kind: "volunteer", status: "pending",
      node: { address: "8.8.8.8", network: "tcp", fingerprint: "chrome", flow: "xtls-rprx-vision" },
      permission: { activeCheckGranted: true, attribution: "tester" },
    });
  });

  it("skips entries without full consent, plaintext links and duplicates, without echoing links", () => {
    const { state, rejected } = buildRegistryFromOperatorNodes([
      entry,
      entry,
      { ...entry, activeCheckGranted: false },
      { ...entry, link: `vless://${uuid}@8.8.4.4:80?type=tcp&security=none` },
      { ...entry, consentUrl: "https://github.com/Taymer005/SemkaVPN/issues/ISSUE_NUMBER" },
    ]);
    expect(state.servers).toHaveLength(1);
    expect(rejected).toHaveLength(4);
    expect(rejected.join(" ")).not.toContain(uuid);
  });

  it("accepts a TLS link without sni by using its hostname", () => {
    const result = parseVlessPayload(`vless://${uuid}@vpn.example.com:443?type=tcp&security=tls`, source);
    expect(result.rejected).toEqual([]);
    expect(result.nodes[0].tlsServerName).toBe("vpn.example.com");
  });
});

describe("Xray client configuration", () => {
  const node = buildRegistryFromOperatorNodes([entry]).state.servers[0].node;

  it("uses the flat outbound format required by the pinned Xray release", () => {
    const config = createXrayConfig(node, 1080) as { outbounds: Array<{ settings: Record<string, unknown> }> };
    expect(config.outbounds[0].settings).toMatchObject({ address: "8.8.8.8", port: 443, id: uuid, encryption: "none", flow: "xtls-rprx-vision" });
    expect(JSON.stringify(config)).not.toContain("vnext");
  });

  it("rejects plaintext nodes before starting Xray", async () => {
    const result = await checkVlessWithXray({ ...node, security: "none", flow: undefined }, { xrayBinary: "/definitely-missing/xray" });
    expect(result.status).toBe("failed");
    expect(result.reason).toContain("Insecure transport");
  });
});

describe("selection", () => {
  it("prefers much higher throughput over slightly lower latency", () => {
    const slow = { id: "a", label: "a", latencyMs: 40, speedKbps: 500 };
    const fast = { id: "b", label: "b", latencyMs: 90, speedKbps: 50_000 };
    expect([slow, fast].sort(compareByPerformance)[0]).toBe(fast);
  });
});
