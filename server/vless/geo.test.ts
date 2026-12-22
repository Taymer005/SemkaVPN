import { describe, expect, it, vi } from "vitest";
import { geolocateVlessHost, isPublicIpAddress } from "./geo";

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

  it("fails closed when the geolocation service cannot establish a country", async () => {
    const fetchImpl = vi.fn(async () => new Response(JSON.stringify({ success: false }), { status: 200 }));
    await expect(geolocateVlessHost("1.1.1.1", { fetchImpl })).rejects.toThrow("could not be verified");
  });
});
