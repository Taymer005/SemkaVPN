import { describe, expect, it } from "vitest";
import { refreshVlessPool } from "./refresh";
import type { VlessSource } from "./ingest";

const sources: VlessSource[] = [{
  id: "approved-test-feed",
  url: "https://feed.example/vless.txt",
  permissionGranted: true,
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
    expect(result.servers.map((node) => node.address)).toEqual(["fast.example", "slow.example"]);
    expect(result.fastest?.latencyMs).toBe(24);
    expect(result.subscription.length).toBeGreaterThan(0);
  });

  it("keeps the Russia and Belarus block mandatory even when extra regions are denied", async () => {
    const payload = "vless://" + uuid + "@blocked.example:443?type=tcp&security=none#Blocked";
    const result = await refreshVlessPool(sources, {
      fetchImpl: async () => new Response(payload, { status: 200 }),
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
    expect(result.verifiedCount).toBe(0);
    expect(result.fastest).toBeNull();
  });
});
