import { describe, expect, it } from "vitest";
import { fetchApprovedVlessSource, getConfiguredVlessSources, researchedSources } from "./sources";

const response = (body: string, init: ResponseInit = {}) => new Response(body, { status: 200, headers: { "content-type": "text/plain" }, ...init });

describe("VLESS source registry", () => {
  it("keeps researched third-party sources disabled until permission is granted", async () => {
    const result = await fetchApprovedVlessSource(researchedSources[0], async () => response("vless://unused"));
    expect(result.fetched).toBe(false);
    expect(result.nodes).toHaveLength(0);
    expect(result.rejected[0].reason).toContain("permission");
  });

  it("fetches and parses only an explicitly approved source", async () => {
    const source = { ...researchedSources[0], permissionGranted: true };
    const uri = "vless://11111111-1111-4111-8111-111111111111@vpn.example.com:443?type=ws&security=tls&sni=vpn.example.com&path=%2Fedge#DE";
    const result = await fetchApprovedVlessSource(source, async () => response(uri));
    expect(result.fetched).toBe(true);
    expect(result.nodes).toHaveLength(1);
  });

  it("accepts only explicitly authorized HTTPS feeds and forces VLESS-only plus RU/BY exclusion", () => {
    const feeds = getConfiguredVlessSources(JSON.stringify([{
      id: "approved-partner-feed",
      url: "https://partner.example/vless.txt",
      permissionGranted: true,
      rightsEvidenceUrl: "https://partner.example/terms",
      attribution: "Partner feed",
      allowedProtocols: ["vmess", "trojan"],
      deniedRegions: [],
    }]));
    const custom = feeds.find((source) => source.id === "approved-partner-feed");
    expect(custom?.permissionGranted).toBe(true);
    expect(custom?.allowedProtocols).toEqual(["vless"]);
    expect(custom?.deniedRegions).toEqual(["RU", "BY"]);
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
      permissionGranted: true,
      attribution: "Feed",
    }]))).toThrow("rights-evidence");
  });

  it("rejects oversized feeds before parsing", async () => {
    const source = { ...researchedSources[0], permissionGranted: true };
    const result = await fetchApprovedVlessSource(source, async () => response("small", { headers: { "content-length": "5000001" } }));
    expect(result.fetched).toBe(false);
    expect(result.reason).toContain("large");
  });
});
