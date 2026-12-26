import { describe, expect, it } from "vitest";
import QRCode from "qrcode";
import { buildSubscription, buildSubscriptionUrl, buildVlessLink, decodeSubscription, HAPP_PROFILE_TITLE_DIRECTIVE, HAPP_PROFILE_UPDATE_DIRECTIVE, HAPP_PROFILE_UPDATE_INTERVAL_HOURS, HAPP_XRAY_TUN_DIRECTIVE, validateVlessNode, type VlessNode } from "./link";

const base: VlessNode = { id: "nl-1", label: "Amsterdam", address: "vpn.example.com", port: 443, uuid: "11111111-1111-4111-8111-111111111111", network: "ws", security: "tls", healthy: true, country: "NL", latencyMs: 25, tlsServerName: "vpn.example.com", path: "/edge", fingerprint: "chrome" };

describe("VLESS configuration builder", () => {
  it("builds a client-importable VLESS URI", () => {
    const uri = buildVlessLink(base);
    expect(uri).toContain("vless://11111111-1111-4111-8111-111111111111@vpn.example.com:443?");
    expect(uri).toContain("type=ws");
    expect(uri).toContain("security=tls");
    expect(uri).toContain("path=%2Fedge");
  });
  it("uses the same default Chrome TLS fingerprint as the Xray verifier", () => {
    const node: VlessNode = { ...base, fingerprint: undefined };
    const uri = buildVlessLink(node);
    expect(new URL(uri).searchParams.get("fp")).toBe("chrome");
  });
  it("preserves explicit TLS ALPN values in the importable URI", () => {
    const node: VlessNode = { ...base, alpn: ["h2", "http/1.1"] };
    const uri = buildVlessLink(node);
    expect(new URL(uri).searchParams.get("alpn")).toBe("h2,http/1.1");
  });
  it("keeps the WebSocket Host header separate from TLS SNI", () => {
    const node: VlessNode = { ...base, tlsServerName: "tls-front.example", wsHost: "origin.example" };
    const uri = buildVlessLink(node);
    expect(uri).toContain("sni=tls-front.example");
    expect(uri).toContain("host=origin.example");
  });
  it("rejects line breaks in the WebSocket Host header", () => {
    expect(validateVlessNode({ ...base, wsHost: "origin.example\r\nInjected: true" }))
      .toContain("WebSocket Host must not contain line breaks");
  });
  it("supports printable custom VLESS identifiers shorter than 30 bytes", () => {
    const custom: VlessNode = { ...base, uuid: "client:slot@7" };
    expect(validateVlessNode(custom)).toEqual([]);
    expect(buildVlessLink(custom)).toContain("vless://client%3Aslot%407@");
  });
  it("rejects REALITY over WebSocket", () => {
    const invalid: VlessNode = {
      ...base,
      security: "reality",
      tlsServerName: "www.example.com",
      publicKey: "public-key",
      shortId: "1234",
      fingerprint: "chrome",
    };
    expect(validateVlessNode(invalid)).toContain("REALITY is not supported with WebSocket transport");
  });
  it("round-trips XTLS Vision flow for REALITY TCP configs", () => {
    const node: VlessNode = { ...base, network: "tcp", security: "reality", tlsServerName: "www.example.com", publicKey: "public-key", shortId: "1234", fingerprint: "firefox", flow: "xtls-rprx-vision" };
    const uri = buildVlessLink(node);
    expect(uri).toContain("security=reality");
    expect(uri).toContain("flow=xtls-rprx-vision");
  });
  it("rejects XTLS Vision flow outside TCP REALITY", () => {
    expect(validateVlessNode({ ...base, flow: "xtls-rprx-vision" })).toContain("XTLS Vision flow requires VLESS TCP with REALITY");
  });
  it("requires security-specific settings", () => {
    expect(validateVlessNode({ ...base, security: "reality", publicKey: undefined })).toContain("Reality public key and fingerprint are required");
  });
  it("excludes unhealthy nodes from subscriptions", () => {
    const output = Buffer.from(buildSubscription([base, { ...base, id: "bad", healthy: false }]), "base64").toString("utf8");
    expect(output.split("\n")).toHaveLength(4);
    expect(output.split("\n")[0]).toBe(HAPP_PROFILE_TITLE_DIRECTIVE);
    expect(output.split("\n")[1]).toBe(HAPP_PROFILE_UPDATE_DIRECTIVE);
    expect(output.split("\n")[2]).toBe(HAPP_XRAY_TUN_DIRECTIVE);
    expect(output).toContain("vless://");
  });
  it("rejects unsupported transport and security values during offline validation", () => {
    const invalid = { ...base, network: "http", security: "plaintext" } as unknown as VlessNode;
    expect(validateVlessNode(invalid)).toEqual(expect.arrayContaining([
      "Node transport must be tcp, ws, or grpc",
      "Node security must be none, tls, or reality",
    ]));
    const output = Buffer.from(buildSubscription([base, invalid]), "base64").toString("utf8");
    expect(output.split("\n")).toHaveLength(4);
  });
  it("requests hourly subscription refresh in HAPP", () => {
    const decoded = decodeSubscription(buildSubscription([base]));
    expect(HAPP_PROFILE_UPDATE_INTERVAL_HOURS).toBe(1);
    expect(decoded[0]).toBe(HAPP_PROFILE_TITLE_DIRECTIVE);
    expect(decoded[1]).toBe("#profile-update-interval: 1");
    expect(decoded[2]).toBe(HAPP_XRAY_TUN_DIRECTIVE);
    expect(decodeURIComponent(new URL(decoded[3]).hash.slice(1))).toBe("SemkaVPN - #Нидерланды #1");
  });

  it("numbers each country independently after sorting nodes by measured latency", () => {
    const nodes: VlessNode[] = [
      { ...base, id: "de-slow", address: "de-slow.example", country: "DE", latencyMs: 90 },
      { ...base, id: "nl", address: "nl.example", country: "NL", latencyMs: 50 },
      { ...base, id: "de-fast", address: "de-fast.example", country: "DE", latencyMs: 10 },
      { ...base, id: "de-mid", address: "de-mid.example", country: "DE", latencyMs: 30 },
    ];
    const decoded = decodeSubscription(buildSubscription(nodes));
    const labels = decoded.filter((line) => line.startsWith("vless://"))
      .map((line) => decodeURIComponent(new URL(line).hash.slice(1)));
    expect(labels).toEqual([
      "SemkaVPN - #Германия #1",
      "SemkaVPN - #Германия #2",
      "SemkaVPN - #Нидерланды #1",
      "SemkaVPN - #Германия #3",
    ]);
  });

  it("returns an empty subscription for an empty pool", () => {
    expect(buildSubscription([])).toBe("");
    expect(decodeSubscription("")).toEqual([]);
  });

  it("decodes only canonical base64 subscriptions", () => {
    const encoded = buildSubscription([base]);
    expect(decodeSubscription(encoded)).toEqual([
      HAPP_PROFILE_TITLE_DIRECTIVE,
      HAPP_PROFILE_UPDATE_DIRECTIVE,
      HAPP_XRAY_TUN_DIRECTIVE,
      buildVlessLink({ ...base, label: "SemkaVPN - #Нидерланды #1" }),
    ]);
    expect(() => decodeSubscription("not-base64")).toThrow("canonical base64");
  });

  it("requires a server name for REALITY as well as TLS", () => {
    const reality = { ...base, network: "tcp" as const, security: "reality" as const, tlsServerName: undefined, publicKey: "key", shortId: "1234", fingerprint: "chrome" };
    expect(validateVlessNode(reality)).toContain("TLS server name is required");
  });
  it("generates a QR code for a stable HAPP subscription URL", async () => {
    const url = buildSubscriptionUrl("https://vpn.example.com", "user", "token");
    const qr = await QRCode.toDataURL(url);
    expect(qr.startsWith("data:image/png;base64,")).toBe(true);
  });
  it("builds a per-user subscription URL", () => {
    expect(buildSubscriptionUrl("https://vpn.example.com/", "user 1", "secret-token")).toBe("https://vpn.example.com/sub/user%201?token=secret-token");
    expect(() => buildSubscriptionUrl("ftp://vpn.example.com", "u", "t")).toThrow();
  });

  it("preserves the optional REALITY SpiderX path in the HAPP URI", () => {
    const node: VlessNode = {
      ...base,
      network: "tcp",
      security: "reality",
      tlsServerName: "www.example.com",
      publicKey: "public-key",
      shortId: "1234",
      spiderX: "/edge",
      fingerprint: "chrome",
    };
    const uri = buildVlessLink(node);
    expect(new URL(uri).searchParams.get("spx")).toBe("/edge");
  });
});
