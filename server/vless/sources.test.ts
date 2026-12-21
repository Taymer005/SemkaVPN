import { describe, expect, it } from "vitest";
import { fetchApprovedVlessSource, researchedSources } from "./sources";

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

  it("rejects oversized feeds before parsing", async () => {
    const source = { ...researchedSources[0], permissionGranted: true };
    const result = await fetchApprovedVlessSource(source, async () => response("small", { headers: { "content-length": "5000001" } }));
    expect(result.fetched).toBe(false);
    expect(result.reason).toContain("large");
  });
});
