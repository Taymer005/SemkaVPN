import { describe, expect, it, vi } from "vitest";
import { geolocateVlessEndpoint, geolocateVlessHost, isPublicIpAddress } from "./geo";

describe("VLESS endpoint geolocation", () => {
  it("accepts public IP addresses and rejects private or reserved ranges", () => {
    expect(isPublicIpAddress("1.1.1.1")).toBe(true);
    expect(isPublicIpAddress("8.8.8.8")).toBe(true);
    expect(isPublicIpAddress("192.168.1.10")).toBe(false);
    expect(isPublicIpAddress("10.0.0.1")).toBe(false);
    expect(isPublicIpAddress("127.0.0.1")).toBe(false);
    expect(isPublicIpAddress("203.0.113.10")).toBe(false);
    expect(isPublicIpAddress("::1")).toBe(false);
    expect(isPublicIpAddress("2001:db8::1")).toBe(false);
    expect(isPublicIpAddress("2001:0db8:0:0:0:0:0:1")).toBe(false);
    expect(isPublicIpAddress("2002::1")).toBe(false);
    expect(isPublicIpAddress("3fff::1")).toBe(false);
    expect(isPublicIpAddress("2001:4860:4860::8888")).toBe(true);
  });

  it("uses resolved public IP geolocation rather than URI metadata", async () => {
    const fetchImpl = vi.fn(async () => new Response(JSON.stringify({ success: true, country_code: "DE" }), { status: 200 }));
    const country = await geolocateVlessHost("fast.example", {
      resolveAddresses: async () => ["1.1.1.1"],
      fetchImpl,
    });
    expect(country).toBe("DE");
    expect(fetchImpl).toHaveBeenCalledOnce();
  });

  it("fails closed when a host resolves to a private address", async () => {
    const fetchImpl = vi.fn();
    await expect(geolocateVlessHost("internal.example", {
      resolveAddresses: async () => ["1.1.1.1", "192.168.1.2"],
      fetchImpl: fetchImpl as unknown as typeof fetch,
    })).rejects.toThrow("private or non-public");
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it("returns a pinned public IP together with the verified country", async () => {
    const endpoint = await geolocateVlessEndpoint("node.example", {
      resolveAddresses: async () => ["2606:4700:4700::1111", "1.1.1.1"],
      fetchImpl: async (input) => {
        const url = String(input);
        const country = url.includes("2606:4700:4700") ? "DE" : "DE";
        return new Response(JSON.stringify({ success: true, country_code: country }), { status: 200 });
      },
    });
    expect(endpoint).toEqual({ address: "1.1.1.1", country: "DE" });
  });

  it("fails closed when DNS answers span multiple countries", async () => {
    await expect(geolocateVlessEndpoint("split.example", {
      resolveAddresses: async () => ["8.8.8.8", "1.1.1.1"],
      fetchImpl: async (input) => {
        const address = String(input);
        const country = address.includes("8.8.8.8") ? "US" : "AU";
        return new Response(JSON.stringify({ success: true, country_code: country }), { status: 200 });
      },
    })).rejects.toThrow("multiple countries");
  });

  it("rejects an oversized geolocation response before parsing it", async () => {
    await expect(geolocateVlessHost("4.4.4.4", {
      fetchImpl: async () => new Response(new Uint8Array(20_000), { status: 200 }),
    })).rejects.toThrow("too large");
  });

  it("fails closed when the geolocation service cannot establish a country", async () => {
    const fetchImpl = vi.fn(async () => new Response(JSON.stringify({ success: false }), { status: 200 }));
    await expect(geolocateVlessHost("9.9.9.9", { fetchImpl })).rejects.toThrow("could not be verified");
  });
});
