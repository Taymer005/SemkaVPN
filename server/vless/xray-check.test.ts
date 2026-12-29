import { describe, expect, it } from "vitest";
import { checkVlessWithXray, createXrayConfig, getValidHttpsDownloadUrls, getXrayProbeFailureReason, getXrayStartupFailureReason, parseCompletedSpeedTest, summarizeHttpsProbeObservations } from "./xray-check";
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
  wsHost: "origin.example.com",
  path: "/edge",
};

describe("Xray startup diagnostics", () => {
  it("classifies invalid configuration without exposing the original error text", () => {
    expect(getXrayStartupFailureReason("failed to decode config: secret endpoint details"))
      .toBe("Xray rejected the generated VLESS configuration");
  });

  it("classifies local listener bind errors", () => {
    expect(getXrayStartupFailureReason("failed to listen: bind: address already in use"))
      .toBe("Xray could not bind its local SOCKS listener");
  });

  it("classifies missing runtime libraries", () => {
    expect(getXrayStartupFailureReason("error while loading shared libraries"))
      .toBe("Xray could not load a required runtime file");
  });

  it("does not return raw stderr for unknown startup failures", () => {
    expect(getXrayStartupFailureReason("unexpected private endpoint or credential data"))
      .toBe("Xray exited during startup with an unclassified diagnostic");
  });
});

describe("Xray VLESS config builder", () => {
  it("uses the current flat VLESS outbound settings schema", () => {
    const config = createXrayConfig(node, 1080);
    const outbounds = config.outbounds as Array<{ settings: Record<string, unknown>; streamSettings: Record<string, unknown> }>;
    expect(outbounds).toHaveLength(1);
    expect(outbounds[0].settings).toEqual({
      address: node.address,
      port: node.port,
      id: node.uuid,
      encryption: "none",
      level: 0,
    });
    expect(outbounds[0].settings).not.toHaveProperty("vnext");
    expect(outbounds[0].streamSettings).toMatchObject({
      network: "ws",
      security: "tls",
      tlsSettings: { serverName: node.tlsServerName, allowInsecure: false, fingerprint: "chrome" },
      wsSettings: { path: "/edge", headers: { Host: node.wsHost } },
    });
    expect(config.routing).toEqual({
      domainStrategy: "AsIs",
      rules: [{ type: "field", inboundTag: ["socks-in"], outboundTag: "proxy" }],
    });
  });

  it("passes the source ALPN list into Xray TLS settings", () => {
    const alpnNode: VlessNode = { ...node, alpn: ["h2", "http/1.1"] };
    const config = createXrayConfig(alpnNode, 1082);
    const outbounds = config.outbounds as Array<{ streamSettings: Record<string, unknown> }>;
    const tlsSettings = outbounds[0].streamSettings["tlsSettings"] as Record<string, unknown>;
    expect(tlsSettings).toMatchObject({
      serverName: alpnNode.tlsServerName,
      alpn: ["h2", "http/1.1"],
    });
  });

  it("places REALITY Vision flow in VLESS outbound settings", () => {
    const realityNode: VlessNode = {
      ...node,
      network: "tcp",
      security: "reality",
      tlsServerName: "www.example.com",
      publicKey: "public-key",
      shortId: "1234",
      fingerprint: "chrome",
      flow: "xtls-rprx-vision",
    };
    const config = createXrayConfig(realityNode, 1081);
    const outbounds = config.outbounds as Array<{ settings: Record<string, unknown>; streamSettings: Record<string, unknown> }>;
    expect(outbounds[0].settings).toMatchObject({
      address: realityNode.address,
      port: realityNode.port,
      id: realityNode.uuid,
      encryption: "none",
      flow: "xtls-rprx-vision",
    });
    expect(outbounds[0].streamSettings).toMatchObject({
      network: "tcp",
      security: "reality",
      realitySettings: {
        serverName: "www.example.com",
        publicKey: "public-key",
        shortId: "1234",
        fingerprint: "chrome",
      },
    });
  });
});

describe("Xray probe failure classification", () => {
  it("distinguishes VLESS TLS/REALITY handshake failures from HTTPS endpoint TLS failures", () => {
    expect(getXrayProbeFailureReason(97, false, "SOCKS5 request failed", "REALITY handshake failed"))
      .toBe("VLESS TLS/REALITY handshake failed in Xray");
    expect(getXrayProbeFailureReason(35, false, "SSL connect error", ""))
      .toBe("HTTPS destination TLS/certificate handshake failed through Xray");
  });

  it("classifies upstream failures, DNS failures and timeouts without returning raw diagnostics", () => {
    expect(getXrayProbeFailureReason(97, false, "SOCKS5 connect failed", ""))
      .toBe("VLESS upstream connection failed through Xray");
    expect(getXrayProbeFailureReason(6, false, "Could not resolve host", ""))
      .toBe("HTTPS probe DNS resolution failed through Xray");
    expect(getXrayProbeFailureReason(28, true, "", ""))
      .toBe("HTTPS probe timed out through Xray");
  });
});

describe("Xray HTTPS download-target validation", () => {
  it("accepts public HTTPS targets and rejects HTTP, malformed and local targets", () => {
    expect(getValidHttpsDownloadUrls(
      "https://speed.cloudflare.com/__down?bytes=500000 http://example.com/file https://localhost/file https://127.0.0.1/file not-a-url",
    )).toEqual(["https://speed.cloudflare.com/__down?bytes=500000"]);
  });
});

describe("Xray speed-test result validation", () => {
  it("accepts only a completed HTTP 200 download of at least 500 KB", () => {
    expect(parseCompletedSpeedTest("125000 500000 200", {
      code: 0,
      signal: null,
    })).toEqual({ bytesPerSecond: 125000, sizeBytes: 500000 });
  });

  it("rejects partial bytes when curl timed out", () => {
    expect(parseCompletedSpeedTest("900000 180000 200", {
      code: 28,
      signal: null,
    })).toBeNull();
  });

  it("rejects a process terminated by a signal", () => {
    expect(parseCompletedSpeedTest("900000 500000 200", {
      code: null,
      signal: "SIGTERM",
    })).toBeNull();
  });

  it("rejects incomplete or undersized HTTP responses", () => {
    expect(parseCompletedSpeedTest("900000 499999 200", { code: 0, signal: null })).toBeNull();
    expect(parseCompletedSpeedTest("900000 500000 206", { code: 0, signal: null })).toBeNull();
    expect(parseCompletedSpeedTest("0 0 000", { code: 0, signal: null })).toBeNull();
  });
});

describe("Xray HTTPS probe redundancy", () => {
  it("requires two independent HTTPS destinations and uses their mean latency", () => {
    const result = summarizeHttpsProbeObservations([
      {
        probeUrl: "https://www.gstatic.com/generate_204",
        latencyMs: null,
        failureReason: "HTTPS probe timed out through Xray",
      },
      {
        probeUrl: "https://cp.cloudflare.com/generate_204",
        latencyMs: 84,
      },
      {
        probeUrl: "https://www.google.com/generate_204",
        latencyMs: 100,
      },
    ]);

    expect(result).toEqual({
      verified: true,
      probeUrl: "https://www.google.com/generate_204",
      latencyMs: 92,
    });
  });

  it("rejects a node when fewer than two independent HTTPS destinations succeed", () => {
    const result = summarizeHttpsProbeObservations([
      {
        probeUrl: "https://www.gstatic.com/generate_204",
        latencyMs: null,
        failureReason: "HTTPS probe timed out through Xray",
      },
      {
        probeUrl: "https://cp.cloudflare.com/generate_204",
        latencyMs: 84,
      },
      {
        probeUrl: "https://www.google.com/generate_204",
        latencyMs: null,
        failureReason: "HTTPS destination TLS/certificate handshake failed through Xray",
      },
    ]);

    expect(result).toEqual({
      verified: false,
      probeUrl: "https://www.gstatic.com/generate_204",
      reason: "Only 1 of 3 independent HTTPS probes succeeded; at least 2 are required. HTTPS probe timed out through Xray",
    });
  });

  it("does not accept invalid latency values as successful probes", () => {
    const result = summarizeHttpsProbeObservations([
      { probeUrl: "https://probe-one.example/204", latencyMs: Number.NaN },
      {
        probeUrl: "https://probe-two.example/204",
        latencyMs: null,
        failureReason: "HTTPS probe failed through Xray; the node is not marked working",
      },
      { probeUrl: "https://probe-three.example/204", latencyMs: 10 },
    ]);

    expect(result.verified).toBe(false);
  });
});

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

  it("passes the source REALITY SpiderX path into Xray", () => {
    const realityNode: VlessNode = {
      ...node,
      network: "tcp",
      security: "reality",
      tlsServerName: "www.example.com",
      publicKey: "public-key",
      shortId: "1234",
      spiderX: "/custom",
      fingerprint: "chrome",
      flow: "xtls-rprx-vision",
    };
    const config = createXrayConfig(realityNode, 1083);
    const outbounds = config.outbounds as Array<{ streamSettings: Record<string, unknown> }>;
    expect(outbounds[0].streamSettings["realitySettings"]).toMatchObject({ spiderX: "/custom" });
  });
});
