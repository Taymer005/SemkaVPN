import { describe, expect, it } from "vitest";
import { deduplicateVlessNodes, extractVlessUris, parseVlessPayload, type ParsedVlessNode, type VlessSource } from "./ingest";
import { buildVlessLink, validateVlessNode } from "./link";

const source: VlessSource = { id: "approved-feed", url: "https://example.test/vless.txt", permissionGranted: true, publicAccessGranted: true, allowedProtocols: ["vless"], deniedRegions: ["RU", "BY"] };
const uri = "vless://11111111-1111-4111-8111-111111111111@vpn.example.com:443?type=ws&security=tls&sni=vpn.example.com&path=%2Fedge#Germany";

function node(id: string): ParsedVlessNode {
  return { id, label: "Germany", address: "vpn.example.com", port: 443, uuid: "11111111-1111-4111-8111-111111111111", network: "ws", security: "tls", healthy: false, tlsServerName: "vpn.example.com", path: "/edge", sourceId: "approved-feed", country: "DE", verified: false };
}

describe("VLESS source ingestion", () => {
  it("extracts raw VLESS URI and decodes base64 subscriptions", () => {
    const encoded = Buffer.from(`${uri}\n`, "utf8").toString("base64");
    expect(extractVlessUris(encoded)).toEqual([uri]);
  });

  it("does not count the same URI twice when it appears in a JSON uri property", () => {
    const payload = JSON.stringify({ uri });
    const result = parseVlessPayload(payload, source);

    expect(result.linksFound).toBe(1);
    expect(result.parsedCount).toBe(1);
    expect(result.duplicateCount).toBe(0);
    expect(result.rejected).toHaveLength(0);
  });

  it("reports links found, accepted configurations, invalid links and duplicates", () => {
    const duplicate = uri;
    const invalid = uri.replace("11111111-1111-4111-8111-111111111111", "xxxxxxxxxxxxxxxxxxxxxxxxxxxxxx");
    const result = parseVlessPayload([uri, duplicate, invalid].join("\n"), source);

    expect(result.linksFound).toBe(3);
    expect(result.parsedCount).toBe(1);
    expect(result.duplicateCount).toBe(1);
    expect(result.nodes).toHaveLength(1);
    expect(result.rejected).toHaveLength(2);
    expect(result.rejected.map((item) => item.reason)).toEqual([
      "Invalid VLESS user ID",
      "Duplicate VLESS configuration",
    ]);
  });

  it("parses JSON outbounds containing a VLESS outbound", () => {
    const payload = JSON.stringify({ outbounds: [{ type: "vless", tag: "Germany", server: "vpn.example.com", server_port: 443, uuid: "11111111-1111-4111-8111-111111111111", tls: { enabled: true, server_name: "vpn.example.com", alpn: ["h2", "http/1.1"] }, transport: { type: "ws", path: "/edge" } }] });
    const result = parseVlessPayload(payload, source);
    expect(result.nodes).toHaveLength(1);
    expect(result.nodes[0].network).toBe("ws");
    expect(result.nodes[0].tlsServerName).toBe("vpn.example.com");
    expect(result.nodes[0].alpn).toEqual(["h2", "http/1.1"]);
  });

  it("round-trips the TLS ALPN list from a public VLESS source", () => {
    const alpnUri = uri.replace("sni=vpn.example.com", "sni=vpn.example.com&alpn=h2%2Chttp%2F1.1");
    const result = parseVlessPayload(alpnUri, source);
    expect(result.nodes).toHaveLength(1);
    expect(result.nodes[0].alpn).toEqual(["h2", "http/1.1"]);
    const rebuilt = new URL(buildVlessLink(result.nodes[0]));
    expect(rebuilt.searchParams.get("alpn")).toBe("h2,http/1.1");
  });

  it("preserves WebSocket Host and TLS SNI as independent parameters", () => {
    const splitHostUri = uri.replace("sni=vpn.example.com", "sni=tls-front.example&host=origin.example");
    const result = parseVlessPayload(splitHostUri, source);
    expect(result.nodes).toHaveLength(1);
    expect(result.nodes[0].tlsServerName).toBe("tls-front.example");
    expect(result.nodes[0].wsHost).toBe("origin.example");
    const rebuilt = buildVlessLink(result.nodes[0]);
    expect(rebuilt).toContain("sni=tls-front.example");
    expect(rebuilt).toContain("host=origin.example");
  });

  it("deduplicates equivalent nodes and blocks unapproved feeds", () => {
    expect(deduplicateVlessNodes([node("one"), node("two")])).toHaveLength(1);
    const blocked = parseVlessPayload(uri, { ...source, permissionGranted: false });
    expect(blocked.nodes).toHaveLength(0);
    expect(blocked.rejected[0].reason).toContain("permission");

    const noPublicAccess = parseVlessPayload(uri, { ...source, publicAccessGranted: false });
    expect(noPublicAccess.nodes).toHaveLength(0);
    expect(noPublicAccess.rejected[0].reason).toContain("Public end-user access");
  });

  it("does not collapse different flow modes into one node identity", () => {
    const vision: ParsedVlessNode = { ...node("vision"), network: "tcp", security: "reality", tlsServerName: "www.example.com", publicKey: "key", shortId: "1234", fingerprint: "firefox", flow: "xtls-rprx-vision" };
    const noFlow: ParsedVlessNode = { ...vision, id: "plain", flow: undefined };
    expect(deduplicateVlessNodes([vision, noFlow])).toHaveLength(2);
  });

  it("imports Xray-supported printable custom VLESS identifiers", () => {
    const customUri = uri.replace("11111111-1111-4111-8111-111111111111", "client%3Aslot%407");
    const result = parseVlessPayload(customUri, source);
    expect(result.nodes).toHaveLength(1);
    expect(result.nodes[0].uuid).toBe("client:slot@7");
    expect(buildVlessLink(result.nodes[0])).toContain("vless://client%3Aslot%407@");
  });

  it("rejects REALITY over WebSocket during ingestion", () => {
    const invalid = uri
      .replace("security=tls", "security=reality")
      .replace("&path=", "&fp=chrome&pbk=public-key&sid=1234&path=");
    const result = parseVlessPayload(invalid, source);
    expect(result.nodes).toHaveLength(0);
    expect(result.rejected[0].reason).toContain("REALITY is not supported with WebSocket transport");
  });

  it("preserves REALITY TCP XTLS Vision flow", () => {
    const visionUri = "vless://11111111-1111-4111-8111-111111111111@vpn.example.com:443?type=tcp&security=reality&sni=www.example.com&fp=firefox&pbk=public-key&sid=1234&flow=xtls-rprx-vision#Germany";
    const result = parseVlessPayload(visionUri, source);
    expect(result.nodes).toHaveLength(1);
    expect(result.nodes[0].flow).toBe("xtls-rprx-vision");
    expect(result.nodes[0].security).toBe("reality");
    expect(result.nodes[0].network).toBe("tcp");
  });

  it("rejects invalid VLESS flow combinations", () => {
    const invalidFlow = uri.replace("#Germany", "&flow=xtls-rprx-vision#Germany");
    const result = parseVlessPayload(invalidFlow, source);
    expect(result.nodes).toHaveLength(0);
    expect(result.rejected[0].reason).toContain("requires TCP with REALITY");
  });

  it("ignores untrusted country labels and rejects invalid VLESS parameters", () => {
    const claimedRussia = parseVlessPayload(uri.replace("&path=", "&country=RU&path="), source);
    expect(claimedRussia.nodes).toHaveLength(1);
    expect(claimedRussia.nodes[0].country).toBeUndefined();
    const invalid = parseVlessPayload(uri.replace("11111111-1111-4111-8111-111111111111", "x".repeat(30)), source);
    expect(invalid.nodes).toHaveLength(0);
  });

  it("normalizes bracketed IPv6 hosts for offline validation and link round-trips", () => {
    const ipv6Uri = "vless://11111111-1111-4111-8111-111111111111@[2001:4860:4860::8888]:443?type=tcp&security=tls&sni=example.com#IPv6";
    const result = parseVlessPayload(ipv6Uri, source);
    expect(result.nodes).toHaveLength(1);
    expect(result.nodes[0].address).toBe("2001:4860:4860::8888");
    expect(validateVlessNode(result.nodes[0])).toEqual([]);
    expect(buildVlessLink(result.nodes[0])).toContain("@[2001:4860:4860::8888]:443");
  });

  it("keeps direct URIs and additional JSON outbounds in the same payload", () => {
    const outbound = {
      type: "vless",
      tag: "Second",
      server: "second.example",
      server_port: 443,
      uuid: "22222222-2222-4222-8222-222222222222",
      tls: { enabled: true, server_name: "second.example" },
      transport: { type: "ws", path: "/second" },
    };
    const result = parseVlessPayload(JSON.stringify({ uri, outbounds: [outbound] }), source);
    expect(result.nodes.map((node) => node.address)).toEqual(["vpn.example.com", "second.example"]);
  });

  it("imports gRPC JSON outbounds with their service name", () => {
    const payload = JSON.stringify({
      outbounds: [{
        type: "vless",
        tag: "GRPC",
        server: "grpc.example",
        server_port: 443,
        uuid: "11111111-1111-4111-8111-111111111111",
        tls: { enabled: true, server_name: "grpc.example" },
        transport: { type: "grpc", service_name: "GunService" },
      }],
    });
    const result = parseVlessPayload(payload, source);
    expect(result.nodes).toHaveLength(1);
    expect(result.nodes[0].network).toBe("grpc");
    expect(result.nodes[0].serviceName).toBe("GunService");
  });

  it("does not deduplicate gRPC nodes with different service names", () => {
    const first = { ...node("grpc-one"), network: "grpc" as const, path: undefined, serviceName: "GunService" };
    const second = { ...first, id: "grpc-two", serviceName: "OtherService" };
    expect(deduplicateVlessNodes([first, second])).toHaveLength(2);
  });

  it("preserves REALITY fingerprint and bracketed IPv6 JSON outbounds", () => {
    const payload = JSON.stringify({
      outbounds: [{
        type: "vless",
        server: "2001:4860:4860::8888",
        server_port: 443,
        uuid: "11111111-1111-4111-8111-111111111111",
        tls: { enabled: true, reality: true, server_name: "www.example.com", public_key: "public-key", short_id: "1234", fingerprint: "firefox" },
      }],
    });
    const result = parseVlessPayload(payload, source);
    expect(result.nodes).toHaveLength(1);
    expect(result.nodes[0].address).toBe("2001:4860:4860::8888");
    expect(result.nodes[0].fingerprint).toBe("firefox");
    expect(buildVlessLink(result.nodes[0])).toContain("@[2001:4860:4860::8888]:443");
  });

  it("rejects unsupported VLESS encryption modes", () => {
    const result = parseVlessPayload(uri.replace("type=ws", "encryption=aes&type=ws"), source);
    expect(result.nodes).toHaveLength(0);
    expect(result.rejected[0].reason).toContain("encryption");
  });

  it("parses sing-box nested REALITY and uTLS settings", () => {
    const payload = JSON.stringify({
      outbounds: [{
        type: "vless",
        tag: "Reality",
        server: "reality.example.com",
        server_port: 443,
        uuid: "11111111111141118111111111111111",
        flow: "xtls-rprx-vision",
        tls: {
          enabled: true,
          server_name: "www.example.com",
          utls: { enabled: true, fingerprint: "firefox" },
          reality: { enabled: true, public_key: "public-key", short_id: "abcd" },
        },
      }],
    });
    const result = parseVlessPayload(payload, source);
    expect(result.nodes).toHaveLength(1);
    expect(result.nodes[0]).toMatchObject({
      uuid: "11111111-1111-4111-8111-111111111111",
      security: "reality",
      network: "tcp",
      tlsServerName: "www.example.com",
      publicKey: "public-key",
      shortId: "abcd",
      fingerprint: "firefox",
      flow: "xtls-rprx-vision",
    });
  });

  it("parses modern flat Xray JSON VLESS outbounds", () => {
    const payload = JSON.stringify({
      outbounds: [{
        protocol: "vless",
        tag: "Modern Xray REALITY",
        settings: {
          address: "flat-xray.example.com",
          port: 443,
          id: "55555555-5555-4555-8555-555555555555",
          encryption: "none",
          flow: "xtls-rprx-vision",
        },
        streamSettings: {
          network: "raw",
          security: "reality",
          realitySettings: {
            serverName: "front.example.com",
            fingerprint: "firefox",
            publicKey: "public-key",
            shortId: "abcd",
            spiderX: "/edge",
          },
        },
      }],
    });
    const result = parseVlessPayload(payload, source);
    expect(result.nodes).toHaveLength(1);
    expect(result.nodes[0]).toMatchObject({
      address: "flat-xray.example.com",
      port: 443,
      uuid: "55555555-5555-4555-8555-555555555555",
      network: "tcp",
      security: "reality",
      tlsServerName: "front.example.com",
      fingerprint: "firefox",
      publicKey: "public-key",
      shortId: "abcd",
      spiderX: "/edge",
      flow: "xtls-rprx-vision",
    });
  });

  it("rejects modern flat Xray VLESS outbounds with unsupported encryption", () => {
    const payload = JSON.stringify({
      outbounds: [{
        protocol: "vless",
        settings: {
          address: "flat-xray.example.com",
          port: 443,
          id: "55555555-5555-4555-8555-555555555555",
          encryption: "unsupported",
        },
        streamSettings: {
          network: "tcp",
          security: "tls",
          tlsSettings: { serverName: "flat-xray.example.com" },
        },
      }],
    });
    const result = parseVlessPayload(payload, source);
    expect(result.nodes).toHaveLength(0);
  });

  it("parses native Xray JSON vnext VLESS outbounds", () => {
    const payload = JSON.stringify({
      outbounds: [{
        protocol: "vless",
        tag: "Xray WS",
        settings: {
          vnext: [{
            address: "xray.example.com",
            port: 443,
            users: [{ id: "22222222-2222-4222-8222-222222222222", encryption: "none" }],
          }],
        },
        streamSettings: {
          network: "ws",
          security: "tls",
          tlsSettings: { serverName: "front.example.com", fingerprint: "chrome", alpn: ["http/1.1"] },
          wsSettings: { path: "/edge", headers: { Host: "origin.example.com" } },
        },
      }],
    });
    const result = parseVlessPayload(payload, source);
    expect(result.nodes).toHaveLength(1);
    expect(result.nodes[0]).toMatchObject({
      address: "xray.example.com",
      network: "ws",
      security: "tls",
      tlsServerName: "front.example.com",
      wsHost: "origin.example.com",
      path: "/edge",
      fingerprint: "chrome",
      alpn: ["http/1.1"],
    });
  });

  it("parses VLESS entries from raw and Base64 Clash YAML while ignoring other protocols", () => {
    const yaml = `proxies:
  - name: "Clash VLESS WS"
    type: vless
    server: clash.example.com
    port: 443
    uuid: 33333333333343338333333333333333
    network: ws
    tls: true
    servername: clash.example.com
    client-fingerprint: chrome
    ws-opts:
      path: /gateway
      headers:
        Host: origin.example.com
  - name: "VMess should be ignored"
    type: vmess
    server: ignored.example.com
    port: 443
`;
    const encoded = Buffer.from(yaml, "utf8").toString("base64");
    for (const payload of [yaml, encoded]) {
      const result = parseVlessPayload(payload, source);
      expect(result.nodes).toHaveLength(1);
      expect(result.nodes[0]).toMatchObject({
        address: "clash.example.com",
        uuid: "33333333-3333-4333-8333-333333333333",
        network: "ws",
        security: "tls",
        tlsServerName: "clash.example.com",
        wsHost: "origin.example.com",
        path: "/gateway",
      });
    }
  });

  it("parses Clash REALITY and gRPC nested options", () => {
    const yaml = `proxies:
  - name: Reality gRPC
    type: vless
    server: reality.example.com
    port: 443
    uuid: 44444444-4444-4444-8444-444444444444
    network: tcp
    servername: front.example.com
    client-fingerprint: firefox
    flow: xtls-rprx-vision
    reality-opts:
      public-key: public-key
      short-id: abcd
      spider-x: /edge
`;
    const result = parseVlessPayload(yaml, source);
    expect(result.nodes).toHaveLength(1);
    expect(result.nodes[0]).toMatchObject({
      security: "reality",
      network: "tcp",
      publicKey: "public-key",
      shortId: "abcd",
      spiderX: "/edge",
      fingerprint: "firefox",
      flow: "xtls-rprx-vision",
    });
  });

  it("extracts VLESS links embedded in HTML code blocks with escaped query separators", () => {
    const html = `<tr><td><code>vless://11111111-1111-4111-8111-111111111111@html.example:443?security=tls&amp;type=tcp&amp;sni=html.example#HTML</code></td></tr>`;
    const result = parseVlessPayload(html, source);
    expect(result.nodes).toHaveLength(1);
    expect(result.nodes[0]).toMatchObject({
      address: "html.example",
      security: "tls",
      tlsServerName: "html.example",
    });
  });
});
