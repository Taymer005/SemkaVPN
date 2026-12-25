import { describe, expect, it } from "vitest";
import { refreshVlessPool } from "./refresh";
import type { VlessSource } from "./ingest";

const sources: VlessSource[] = [{
  id: "approved-test-feed",
  url: "https://feed.example/vless.txt",
  permissionGranted: true,
  publicAccessGranted: true,
  rightsEvidenceUrl: "https://feed.example/terms",
  attribution: "Test feed",
  allowedProtocols: ["vless"],
  deniedRegions: ["RU", "BY"],
}];

const uuid = "550e8400-e29b-41d4-a716-446655440000";

describe("hourly VLESS pool refresh", () => {
  it("filters Russia and Belarus, verifies candidates, and sorts the fastest server first", async () => {
    const payload = [
      "vless://" + uuid + "@fast.example:443?type=tcp&security=none#Fast",
      "vless://" + uuid + "@slow.example:443?type=tcp&security=none#Slow",
      "vless://" + uuid + "@ru.example:443?type=tcp&security=none#Russia",
      "vless://" + uuid + "@by.example:443?type=tcp&security=none#Belarus",
    ].join("\n");

    const result = await refreshVlessPool(sources, {
      fetchImpl: async () => new Response(payload, { status: 200 }),
      resolveSourceAddresses: async () => ["1.1.1.1"],
      geolocate: async (host) => host === "ru.example" ? "RU" : host === "by.example" ? "BY" : "DE",
      checkNode: async (node) => ({
        status: "verified",
        reason: "test",
        probeUrl: "https://probe.example/",
        latencyMs: node.address === "fast.example" ? 24 : 81,
      }),
      now: () => new Date("2026-12-23T00:00:00.000Z"),
    });

    expect(result.verifiedCount).toBe(2);
    expect(result.sourceDiagnostics[0]).toMatchObject({ state: "parsed", fetched: true, candidateCount: 4 });
    expect(result.servers.map((node) => node.address)).toEqual(["fast.example", "slow.example"]);
    expect(result.fastest?.latencyMs).toBe(24);
    expect(result.subscription.length).toBeGreaterThan(0);
    const entries = Buffer.from(result.subscription, "base64").toString("utf8").split("\n");
    expect(entries[0]).toBe("#profile-update-interval: 1");
    const links = entries.filter((entry) => entry.startsWith("vless://"));
    expect(links).toHaveLength(2);
    expect(links[0]).toContain("fast.example");
    expect(links.every((link) => link.startsWith("vless://"))).toBe(true);
  });

  it("reports malformed source URLs instead of aborting the entire refresh", async () => {
    let calls = 0;
    const malformedSource = { ...sources[0], id: "malformed-url", url: "https://[" };
    const result = await refreshVlessPool([malformedSource], {
      fetchImpl: async () => {
        calls += 1;
        return new Response("", { status: 200 });
      },
    });

    expect(calls).toBe(0);
    expect(result.enabledSourceCount).toBe(0);
    expect(result.sourceDiagnostics[0]).toMatchObject({
      state: "rejected",
      fetched: false,
      reason: "Only VLESS feeds on HTTPS URLs are accepted.",
    });
  });

  it("does not fetch feeds unless server-operator public access is confirmed", async () => {
    let calls = 0;
    const result = await refreshVlessPool([{ ...sources[0], publicAccessGranted: false }], {
      fetchImpl: async () => {
        calls += 1;
        return new Response("", { status: 200 });
      },
    });
    expect(calls).toBe(0);
    expect(result.enabledSourceCount).toBe(0);
    expect(result.sourceDiagnostics[0]).toMatchObject({
      state: "disabled",
      reason: expect.stringContaining("Public end-user access"),
    });
    expect(result.verifiedCount).toBe(0);
  });

  it("uses the exact geolocated IP for the Xray probe and published node", async () => {
    const payload = "vless://" + uuid + "@node.example:443?type=tcp&security=none#Pinned";
    let probedAddress = "";
    const result = await refreshVlessPool(sources, {
      fetchImpl: async () => new Response(payload, { status: 200 }),
      resolveSourceAddresses: async () => ["1.1.1.1"],
      geolocate: async () => ({ country: "DE", address: "203.0.113.8" }),
      checkNode: async (node) => {
        probedAddress = node.address;
        return { status: "verified", reason: "test", probeUrl: "https://probe.example/", latencyMs: 21 };
      },
    });
    // 203.0.113.0/24 is reserved and never accepted by the real GeoIP layer;
    // this fixture only proves that the refresh pipeline passes through its supplied pin.
    expect(probedAddress).toBe("203.0.113.8");
    expect(result.servers[0].address).toBe("203.0.113.8");
  });

  it("keeps the Russia and Belarus block mandatory even when extra regions are denied", async () => {
    const payload = "vless://" + uuid + "@blocked.example:443?type=tcp&security=none#Blocked";
    const result = await refreshVlessPool(sources, {
      fetchImpl: async () => new Response(payload, { status: 200 }),
      resolveSourceAddresses: async () => ["1.1.1.1"],
      geolocate: async () => "RU",
      deniedCountries: ["DE"],
      checkNode: async () => ({
        status: "verified",
        reason: "test",
        probeUrl: "https://probe.example/",
        latencyMs: 25,
      }),
    });
    expect(result.verifiedCount).toBe(0);
    expect(result.fastest).toBeNull();
  });

  it("reports region, GeoIP, and Xray outcomes for each source", async () => {
    const payload = [
      "vless://" + uuid + "@blocked.example:443?type=tcp&security=none#Blocked",
      "vless://" + uuid + "@geoerror.example:443?type=tcp&security=none#GeoError",
      "vless://" + uuid + "@xrayfail.example:443?type=tcp&security=none#XrayFailure",
    ].join("\n");

    const result = await refreshVlessPool(sources, {
      fetchImpl: async () => new Response(payload, { status: 200 }),
      resolveSourceAddresses: async () => ["1.1.1.1"],
      geolocate: async (host) => {
        if (host === "blocked.example") return "RU";
        if (host === "geoerror.example") throw new Error("GeoIP unavailable");
        return "DE";
      },
      checkNode: async () => ({
        status: "failed",
        reason: "probe failed",
        probeUrl: "https://probe.example/",
      }),
    });

    expect(result.verifiedCount).toBe(0);
    expect(result.sourceDiagnostics[0]).toMatchObject({
      state: "parsed",
      candidateCount: 3,
      geolocatedCount: 1,
      verifiedCount: 0,
      regionRejectedCount: 1,
      geoErrorCount: 1,
      verificationFailedCount: 1,
      rejectedCount: 3,
    });
    expect(result.sourceDiagnostics[0].reason).toContain("No verified nodes");
  });

  it("does not fetch sources unless publication permission is explicitly enabled", async () => {
    let calls = 0;
    const result = await refreshVlessPool([{ ...sources[0], permissionGranted: false }], {
      fetchImpl: async () => {
        calls += 1;
        return new Response("", { status: 200 });
      },
    });
    expect(calls).toBe(0);
    expect(result.enabledSourceCount).toBe(0);
    expect(result.sourceDiagnostics[0]).toMatchObject({
      state: "disabled",
      fetched: false,
      reason: expect.stringContaining("Feed redistribution permission is not confirmed"),
    });
    expect(result.verifiedCount).toBe(0);
    expect(result.fastest).toBeNull();
  });

  it("applies per-source allowedRegions after GeoIP resolution", async () => {
    const payload = [
      "vless://" + uuid + "@de.example:443?type=tcp&security=none#DE",
      "vless://" + uuid + "@fr.example:443?type=tcp&security=none#FR",
    ].join("\n");
    const result = await refreshVlessPool([{ ...sources[0], allowedRegions: ["DE"] }], {
      fetchImpl: async () => new Response(payload, { status: 200 }),
      resolveSourceAddresses: async () => ["1.1.1.1"],
      geolocate: async (host) => host === "de.example" ? "DE" : "FR",
      checkNode: async () => ({
        status: "verified",
        reason: "test",
        probeUrl: "https://probe.example/",
        latencyMs: 20,
      }),
    });
    expect(result.servers.map((node) => node.address)).toEqual(["de.example"]);
    expect(result.sourceDiagnostics[0].regionRejectedCount).toBe(1);
  });
});
