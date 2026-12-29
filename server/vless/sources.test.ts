import { describe, expect, it } from "vitest";
import { fetchApprovedVlessSource, getConfiguredVlessSources, researchedSources } from "./sources";
import type { VlessSource } from "./ingest";

const response = (body: string, init: ResponseInit = {}) => new Response(body, { status: 200, headers: { "content-type": "text/plain" }, ...init });
const publicResolve = async () => ["1.1.1.1"];
const approvedSource = (overrides: Partial<VlessSource> = {}): VlessSource => ({
  id: "operator-approved-test",
  url: "https://partner.example/vless.txt",
  permissionGranted: true,
  publicAccessGranted: true,
  activeCheckGranted: true,
  publicAccessBasis: "operator-consent",
  rightsEvidenceUrl: "https://partner.example/feed-redistribution",
  publicAccessEvidenceUrl: "https://partner.example/public-access-consent",
  activeCheckEvidenceUrl: "https://partner.example/active-check-consent",
  attribution: "Authorized test feed",
  allowedProtocols: ["vless"],
  deniedRegions: ["RU", "BY"],
  ...overrides,
});

describe("VLESS source registry", () => {
  it("tracks the current FastNodes VLESS output path but keeps the feed disabled", () => {
    const source = researchedSources.find((item) => item.id === "fastnodes-vless");
    expect(source).toBeDefined();
    if (!source) throw new Error("FastNodes source missing from source registry");

    expect(source.url).toBe("https://raw.githubusercontent.com/rtwo2/FastNodes/outputs/sub/protocols/vless.txt");
    expect(source.permissionGranted).toBe(false);
    expect(source.publicAccessGranted).toBe(false);
    expect(source.rightsEvidenceUrl).toContain("DATA-TERMS.md");
  });

  it("tracks the BIN Network pilot catalogue but never auto-fetches its VLESS entries", async () => {
    const source = researchedSources.find((item) => item.id === "bin-network-vless-pilot");
    expect(source).toBeDefined();
    if (!source) throw new Error("BIN Network pilot source missing from source registry");

    expect(source.permissionGranted).toBe(true);
    expect(source.publicAccessGranted).toBe(false);
    expect(source.url).toBe("https://raw.githubusercontent.com/BIN-Network/Free-VPN-Configs/main/catalog/vless.txt");
    expect(source.rightsEvidenceUrl).toContain("DATA-LICENSE.md");
    expect(source.trustWarning.toLowerCase()).toContain("pilot-only");

    let fetchCalls = 0;
    const result = await fetchApprovedVlessSource(source, async () => {
      fetchCalls += 1;
      return response("vless://must-not-be-fetched");
    }, publicResolve);

    expect(result.fetched).toBe(false);
    expect(result.nodes).toHaveLength(0);
    expect(result.reason).toContain("public access");
    expect(fetchCalls).toBe(0);
  });

  it("fetches public-share feeds when the publisher provides a client-import feed and HTTPS evidence", async () => {
    const sourceIds = [
      "au1rxx-free-vpn-subscriptions",
      "nodesradar-free-vless",
      "foxdetector-free-vless",
    ] as const;
    const uri = "vless://11111111-1111-4111-8111-111111111111@vpn.example.com:443?type=tcp&security=tls&sni=vpn.example.com#Test";
    for (const sourceId of sourceIds) {
      const source = researchedSources.find((item) => item.id === sourceId);
      expect(source).toBeDefined();
      if (!source) throw new Error(`Public-share source missing: ${sourceId}`);

      expect(source.permissionGranted).toBe(true);
      expect(source.publicAccessGranted).toBe(true);
      expect(source.publicAccessBasis).toBe("publisher-public-share");
      expect(source.activeCheckGranted).toBe(true);
      expect(source.activeCheckEvidenceUrl).toContain("https://");

      let fetchCalls = 0;
      const result = await fetchApprovedVlessSource(source, async () => {
        fetchCalls += 1;
        return response(uri);
      }, publicResolve);

      expect(result.fetched).toBe(true);
      expect(result.nodes).toHaveLength(1);
      expect(result.nodes[0].address).toBe("vpn.example.com");
      expect(fetchCalls).toBe(1);
    }
  });
  it("keeps researched third-party sources disabled until permission is granted", async () => {
    const result = await fetchApprovedVlessSource(researchedSources[0], async () => response("vless://unused"));
    expect(result.fetched).toBe(false);
    expect(result.nodes).toHaveLength(0);
    expect(result.rejected[0].reason).toContain("permission");
  });

  it("treats an openly published Unlicense config list as a publisher public-share feed", async () => {
    const source = researchedSources.find((item) => item.id === "abc-configs-public-vless");
    expect(source).toBeDefined();
    if (!source) throw new Error("Public VLESS source missing from source registry");

    expect(source.permissionGranted).toBe(true);
    expect(source.publicAccessGranted).toBe(true);
    expect(source.publicAccessBasis).toBe("publisher-public-share");
    expect(source.rightsEvidenceUrl).toContain("freeVpnMan/abc-configs-free-vpn-proxy");
    expect(source.publicAccessEvidenceUrl).toContain("freeVpnMan/abc-configs-free-vpn-proxy");
    expect(source.activeCheckGranted).toBe(true);
    expect(source.activeCheckEvidenceUrl).toContain("https://");
    expect(source.minRefreshMinutes).toBe(1440);
    expect(source.requireTlsOrReality).toBe(true);

    const result = await fetchApprovedVlessSource(
      source,
      async () => response("vless://11111111-1111-4111-8111-111111111111@vpn.example.com:443?type=tcp&security=tls&sni=vpn.example.com#Test"),
      publicResolve,
    );

    expect(result.fetched).toBe(true);
    expect(result.nodes).toHaveLength(1);
    expect(result.nodes[0].sourceId).toBe("abc-configs-public-vless");
  });
  it("fetches the Pawdroid public subscription through the publisher-share path", async () => {
    const source = researchedSources.find((item) => item.id === "pawdroid-free-servers-vless");
    expect(source).toBeDefined();
    if (!source) throw new Error("Pawdroid source missing from source registry");

    expect(source.permissionGranted).toBe(true);
    expect(source.publicAccessGranted).toBe(true);
    expect(source.publicAccessBasis).toBe("publisher-public-share");
    expect(source.activeCheckGranted).toBe(true);
    expect(source.activeCheckEvidenceUrl).toContain("https://");
    expect(source.minRefreshMinutes).toBe(360);
    expect(source.requireTlsOrReality).toBe(true);

    const result = await fetchApprovedVlessSource(
      source,
      async () => response("vless://11111111-1111-4111-8111-111111111111@vpn.example.com:443?type=tcp&security=tls&sni=vpn.example.com#Test"),
      publicResolve,
    );

    expect(result.fetched).toBe(true);
    expect(result.nodes).toHaveLength(1);
  });
  it("rejects plaintext VLESS when an authorized source requires TLS or REALITY", async () => {
    const source = approvedSource({ requireTlsOrReality: true });
    const plaintext = "vless://11111111-1111-4111-8111-111111111111@plain.example:443?type=tcp&security=none#plain";
    const tls = "vless://22222222-2222-4222-8222-222222222222@tls.example:443?type=tcp&security=tls&sni=tls.example#TLS";
    const result = await fetchApprovedVlessSource(source, async () => response(plaintext + "\n" + tls), publicResolve);

    expect(result.fetched).toBe(true);
    expect(result.nodes).toHaveLength(1);
    expect(result.nodes[0].security).toBe("tls");
    expect(result.nodes[0].address).toBe("tls.example");
    expect(result.rejected.some((item) => item.reason.includes("TLS or REALITY"))).toBe(true);
  });

  it("fetches and parses only an explicitly approved source", async () => {
    const source = approvedSource();
    const uri = "vless://11111111-1111-4111-8111-111111111111@vpn.example.com:443?type=ws&security=tls&sni=vpn.example.com&path=%2Fedge#DE";
    const result = await fetchApprovedVlessSource(source, async () => response(uri), publicResolve);
    expect(result.fetched).toBe(true);
    expect(result.nodes).toHaveLength(1);
  });

  it("does not fetch an approved feed until server-operator public access is confirmed", async () => {
    let calls = 0;
    const source = approvedSource({ publicAccessGranted: false });
    const result = await fetchApprovedVlessSource(source, async () => {
      calls += 1;
      return response("vless://unused");
    }, publicResolve);
    expect(result.fetched).toBe(false);
    expect(result.reason).toContain("public access");
    expect(calls).toBe(0);
  });

  it("caches a feed within its declared minimum refresh interval", async () => {
    const source = approvedSource({ id: "cache-window-test", minRefreshMinutes: 720 });
    let calls = 0;
    const fetchImpl = async () => {
      calls += 1;
      return response("vless://11111111-1111-4111-8111-111111111111@vpn.example.com:443?type=ws&security=tls&sni=vpn.example.com&path=%2Fedge#DE");
    };
    const first = await fetchApprovedVlessSource(source, fetchImpl, publicResolve);
    const second = await fetchApprovedVlessSource(source, fetchImpl, publicResolve);
    expect(first.fetched).toBe(true);
    expect(second.fetched).toBe(true);
    expect(calls).toBe(1);
    expect(second.reason).toContain("cached");
  });

  it("accepts only explicitly authorized HTTPS feeds and forces VLESS-only plus RU/BY exclusion", () => {
    const feeds = getConfiguredVlessSources(JSON.stringify([{
      id: "approved-partner-feed",
      url: "https://partner.example/vless.txt",
      permissionGranted: true, publicAccessGranted: true,
      activeCheckGranted: true,
      activeCheckEvidenceUrl: "https://partner.example/active-check-consent",
      publicAccessBasis: "operator-consent",
      rightsEvidenceUrl: "https://partner.example/terms",
      publicAccessEvidenceUrl: "https://partner.example/server-operator-consent",
      attribution: "Partner feed",
      minRefreshMinutes: 720,
      allowedProtocols: ["vmess", "trojan"],
      deniedRegions: [],
    }]));
    const custom = feeds.find((source) => source.id === "approved-partner-feed");
    expect(custom?.permissionGranted).toBe(true);
    expect(custom?.publicAccessGranted).toBe(true);
    expect(custom?.activeCheckGranted).toBe(true);
    expect(custom?.publicAccessBasis).toBe("operator-consent");
    expect(custom?.allowedProtocols).toEqual(["vless"]);
    expect(custom?.deniedRegions).toEqual(["RU", "BY"]);
    expect(custom?.minRefreshMinutes).toBe(720);
  });

  it("rejects invalid source refresh intervals", () => {
    expect(() => getConfiguredVlessSources(JSON.stringify([{
      id: "too-fast-feed",
      url: "https://feed.example/vless.txt",
      permissionGranted: true, publicAccessGranted: true,
      activeCheckGranted: true,
      activeCheckEvidenceUrl: "https://feed.example/active-check-consent",
      publicAccessBasis: "operator-consent",
      rightsEvidenceUrl: "https://feed.example/terms",
      publicAccessEvidenceUrl: "https://feed.example/operator-consent",
      attribution: "Feed",
      minRefreshMinutes: 5,
    }]))).toThrow("minRefreshMinutes");
  });

  it("rejects custom feeds without explicit permission or rights evidence", () => {
    expect(() => getConfiguredVlessSources(JSON.stringify([{
      id: "unapproved-feed",
      url: "https://feed.example/vless.txt",
      permissionGranted: false,
      rightsEvidenceUrl: "https://feed.example/terms",
      attribution: "Feed",
    }]))).toThrow("not explicitly authorized");
    expect(() => getConfiguredVlessSources(JSON.stringify([{
      id: "no-terms-feed",
      url: "https://feed.example/vless.txt",
      permissionGranted: true, publicAccessGranted: true,
      activeCheckGranted: true,
      activeCheckEvidenceUrl: "https://feed.example/active-check-consent",
      publicAccessBasis: "operator-consent",
      attribution: "Feed",
    }]))).toThrow("rights-evidence");
    expect(() => getConfiguredVlessSources(JSON.stringify([{
      id: "no-server-access",
      url: "https://feed.example/vless.txt",
      permissionGranted: true,
      activeCheckGranted: true,
      activeCheckEvidenceUrl: "https://feed.example/active-check-consent",
      publicAccessBasis: "operator-consent",
      rightsEvidenceUrl: "https://feed.example/terms",
      attribution: "Feed",
    }]))).toThrow("public end-user access");
    expect(() => getConfiguredVlessSources(JSON.stringify([{
      id: "no-server-evidence",
      url: "https://feed.example/vless.txt",
      permissionGranted: true,
      publicAccessGranted: true,
      activeCheckGranted: true,
      activeCheckEvidenceUrl: "https://feed.example/active-check-consent",
      publicAccessBasis: "operator-consent",
      rightsEvidenceUrl: "https://feed.example/terms",
      attribution: "Feed",
    }]))).toThrow("server-operator public-access evidence");
    expect(() => getConfiguredVlessSources(JSON.stringify([{
      id: "no-active-check-consent",
      url: "https://feed.example/vless.txt",
      permissionGranted: true,
      publicAccessGranted: true,
      rightsEvidenceUrl: "https://feed.example/terms",
      publicAccessEvidenceUrl: "https://feed.example/operator-consent",
      attribution: "Feed",
    }]))).toThrow("authorization for active checks");
  });

  it("rejects feeds that resolve to private addresses before making an HTTP request", async () => {
    const source = approvedSource();
    let fetchCalls = 0;
    const result = await fetchApprovedVlessSource(
      source,
      async () => {
        fetchCalls += 1;
        return response("vless://unused");
      },
      async () => ["1.1.1.1", "127.0.0.1"],
    );
    expect(result.fetched).toBe(false);
    expect(result.reason).toContain("private");
    expect(fetchCalls).toBe(0);
  });

  it("rejects oversized feeds before parsing", async () => {
    const source = approvedSource();
    const result = await fetchApprovedVlessSource(source, async () => response("small", { headers: { "content-length": "5000001" } }), publicResolve);
    expect(result.fetched).toBe(false);
    expect(result.reason).toContain("large");
  });

  it("stops reading a streamed response when it exceeds the size limit", async () => {
    const source = approvedSource();
    let reads = 0;
    let cancelled = false;
    const streamResponse = {
      ok: true,
      headers: new Headers(),
      body: {
        getReader: () => ({
          read: async () => {
            reads += 1;
            if (reads === 1) {
              return { done: false, value: { byteLength: 5_000_001 } as Uint8Array };
            }
            return { done: true, value: undefined };
          },
          cancel: async () => { cancelled = true; },
        }),
      },
    } as unknown as Response;
    const result = await fetchApprovedVlessSource(source, async () => streamResponse, publicResolve);
    expect(result.fetched).toBe(false);
    expect(result.reason).toContain("too large");
    expect(reads).toBe(1);
    expect(cancelled).toBe(true);
  });

  it("tracks additional public feeds but never republishes their endpoints without rights evidence", async () => {
    const ids = [
      "mrdevmohamed-vless-public",
      "imnocrew-top100-vless",
      "mehrtat-vless-collector",
      "captchaq-vless-lite",
      "agumuzi-crhopper-vless",
    ];
    for (const id of ids) {
      const source = researchedSources.find((item) => item.id === id);
      expect(source).toBeDefined();
      if (!source) throw new Error(`Missing researched feed: ${id}`);
      expect(source.permissionGranted).toBe(false);
      expect(source.publicAccessGranted).toBe(false);
      expect(source.activeCheckGranted).toBe(false);
      expect(source.rightsEvidenceUrl).toContain("https://");
      let calls = 0;
      const result = await fetchApprovedVlessSource(source, async () => {
        calls += 1;
        return response("vless://unused");
      }, publicResolve);
      expect(result.fetched).toBe(false);
      expect(result.nodes).toHaveLength(0);
      expect(calls).toBe(0);
    }
  });
  it("fetches only the explicitly enabled public-share sources and keeps discovery-only feeds disabled", async () => {
    expect(researchedSources.length).toBeGreaterThan(0);
    expect(new Set(researchedSources.map((source) => source.id)).size).toBe(researchedSources.length);

    const enabled = researchedSources.filter((source) => source.activeCheckGranted === true);
    expect(enabled.map((source) => source.id)).toContain("morpheusadam-verified-vless");
    expect(enabled.map((source) => source.id)).toContain("coloramamoe-vless-internet");

    let fetchCalls = 0;
    for (const source of researchedSources) {
      const testSource = { ...source, id: source.id + "-registry-test" };
      const result = await fetchApprovedVlessSource(
        testSource,
        async () => {
          fetchCalls += 1;
          return response("vless://11111111-1111-4111-8111-111111111111@vpn.example.com:443?type=tcp&security=tls&sni=vpn.example.com#PublicShareTest");
        },
        publicResolve,
      );

      if (source.activeCheckGranted === true) {
        expect(result.fetched, source.id).toBe(true);
      } else {
        expect(result.fetched, source.id).toBe(false);
      }
      expect(result.nodes, source.id).toHaveLength(source.activeCheckGranted === true ? 1 : 0);
    }

    expect(fetchCalls).toBe(enabled.length);
  });
});
