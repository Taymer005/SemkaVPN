import { describe, expect, it } from "vitest";
import { refreshVlessPool } from "./refresh";
import { endpointKey, endpointPreferenceKey } from "./preflight";
import type { VlessSource } from "./ingest";

const sources: VlessSource[] = [{
  id: "approved-test-feed",
  url: "https://feed.example/vless.txt",
  permissionGranted: true,
  publicAccessGranted: true,
  activeCheckGranted: true,
  publicAccessBasis: "operator-consent",
  rightsEvidenceUrl: "https://feed.example/terms",
  publicAccessEvidenceUrl: "https://feed.example/public-access-consent",
  activeCheckEvidenceUrl: "https://feed.example/active-check-consent",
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
    expect(entries[0]).toBe("#profile-title: SemkaVPN");
    expect(entries[1]).toBe("#profile-update-interval: 1");
    const links = entries.filter((entry) => entry.startsWith("vless://"));
    expect(links).toHaveLength(2);
    expect(decodeURIComponent(new URL(links[0]).hash.slice(1))).toBe("SemkaVPN - #Германия #1");
    expect(links[0]).toContain("fast.example");
    expect(links.every((link) => link.startsWith("vless://"))).toBe(true);
  });

  it("aggregates extracted links, parsed nodes, duplicates and parser rejection reasons", async () => {
    const payload = [
      `vless://${uuid}@stats.example:443?type=tcp&security=none#First`,
      `vless://${uuid}@stats.example:443?type=tcp&security=none#First`,
      "vless://xxxxxxxxxxxxxxxxxxxxxxxxxxxxxx@invalid.example:443?type=tcp&security=none#Invalid",
    ].join("\n");
    const result = await refreshVlessPool(sources, {
      fetchImpl: async () => new Response(payload, { status: 200 }),
      resolveSourceAddresses: async () => ["1.1.1.1"],
      geolocate: async () => "DE",
      checkNode: async () => ({
        status: "verified",
        reason: "test",
        probeUrl: "https://probe.example/",
        latencyMs: 20,
      }),
    });

    expect(result.linksFound).toBe(3);
    expect(result.parsedCount).toBe(1);
    expect(result.duplicateCount).toBe(1);
    expect(result.parseRejectedCount).toBe(1);
    expect(result.parseRejectionReasons).toEqual({
      invalid_user_id: 1,
      duplicate_configuration: 1,
    });
    expect(result.sourceDiagnostics[0]).toMatchObject({
      linksFound: 3,
      parsedCount: 1,
      duplicateCount: 1,
      parseRejectedCount: 1,
      parseRejectionReasons: {
        invalid_user_id: 1,
        duplicate_configuration: 1,
      },
    });
  });

  it("rechecks previously published endpoints first during the next hourly refresh", async () => {
    const payload = [
      `vless://${uuid}@new.example:443?type=tcp&security=tls&sni=new.example#New`,
      `vless://${uuid}@previous.example:443?type=tcp&security=tls&sni=front.example#Previous`,
    ].join("\n");
    const checked: Array<{ address: string; tlsServerName?: string }> = [];
    const result = await refreshVlessPool(sources, {
      fetchImpl: async () => new Response(payload, { status: 200 }),
      resolveSourceAddresses: async () => ["1.1.1.1"],
      geolocate: async () => ({ country: "DE", address: "203.0.113.8" }),
      // The old HAPP link carries a pinned IP and SNI; the current source feed carries a hostname.
      preferred: new Set([
        endpointKey({ uuid, address: "203.0.113.8", port: 443 }),
        endpointPreferenceKey({
          uuid,
          port: 443,
          network: "tcp",
          security: "tls",
          tlsServerName: "front.example",
          fingerprint: "chrome",
        }),
      ]),
      maxCandidates: 1,
      checkNode: async (node) => {
        checked.push({ address: node.address, tlsServerName: node.tlsServerName });
        return { status: "verified", reason: "test", probeUrl: "https://probe.example/", latencyMs: 20 };
      },
      now: () => new Date("2026-12-23T13:15:00.000Z"),
    });

    expect(checked).toEqual([{ address: "203.0.113.8", tlsServerName: "front.example" }]);
    expect(result.servers[0].address).toBe("203.0.113.8");
    expect(result.servers[0].tlsServerName).toBe("front.example");
  });

  it("distributes the bounded GeoIP/Xray probe budget fairly across enabled feeds", async () => {
    const testSources: VlessSource[] = ["a", "b", "c"].map((id) => ({
      ...sources[0],
      id: `feed-${id}`,
      url: `https://${id}.example/vless.txt`,
    }));
    const payloads = new Map<string, string>();
    for (const id of ["a", "b", "c"]) {
      payloads.set(`https://${id}.example/vless.txt`, [1, 2, 3, 4].map((n) =>
        `vless://${uuid}@${id}-${n}.example:443?type=tcp&security=tls&sni=${id}-${n}.example#${id}-${n}`
      ).join("\n"));
    }
    const geoChecked: string[] = [];
    const result = await refreshVlessPool(testSources, {
      fetchImpl: async (input) => new Response(payloads.get(String(input)) ?? "", { status: 200 }),
      resolveSourceAddresses: async () => ["1.1.1.1"],
      geolocate: async (host) => { geoChecked.push(host); return "DE"; },
      checkNode: async () => ({ status: "verified", reason: "test", probeUrl: "https://probe.example/", latencyMs: 20 }),
      maxCandidates: 5,
      geoConcurrency: 5,
      verifyConcurrency: 5,
    });

    expect(result.candidateCount).toBe(12);
    expect(result.geolocatedCount).toBe(5);
    expect(result.verifiedCount).toBe(5);
    expect(geoChecked).toHaveLength(5);
    expect(geoChecked.filter((host) => host.startsWith("a-")).length).toBe(2);
    expect(geoChecked.filter((host) => host.startsWith("b-")).length).toBe(2);
    expect(geoChecked.filter((host) => host.startsWith("c-")).length).toBe(1);
    expect(result.sourceDiagnostics.map((item) => item.geolocatedCount)).toEqual([2, 2, 1]);
  });
  it("rotates to a different candidate window each UTC hour and is stable within the hour", async () => {
    const payload = Array.from({ length: 12 }, (_, index) =>
      `vless://${uuid}@rotate-${index + 1}.example:443?type=tcp&security=none#Rotate-${index + 1}`
    ).join("\n");
    const runAt = async (timestamp: string) => {
      const checked: string[] = [];
      const result = await refreshVlessPool(sources, {
        fetchImpl: async () => new Response(payload, { status: 200 }),
        resolveSourceAddresses: async () => ["1.1.1.1"],
        geolocate: async () => "DE",
        checkNode: async (node) => {
          checked.push(node.address);
          return { status: "verified", reason: "test", probeUrl: "https://probe.example/", latencyMs: 20 };
        },
        maxCandidates: 4,
        now: () => new Date(timestamp),
      });
      return { checked, result };
    };

    const first = await runAt("2026-12-23T12:15:00.000Z");
    const sameHour = await runAt("2026-12-23T12:45:00.000Z");
    const nextHour = await runAt("2026-12-23T13:15:00.000Z");
    expect(first.checked).toEqual(sameHour.checked);
    expect(first.checked.filter((host) => nextHour.checked.includes(host))).toHaveLength(0);
    expect(first.checked).not.toEqual(nextHour.checked);
    expect(first.result.rotationHour).toBe("2026-12-23T12:00:00.000Z");
    expect(nextHour.result.rotationHour).toBe("2026-12-23T13:00:00.000Z");
  });

  it("requires more than 50% and measures the pass rate before the publication cap", async () => {
    const payload = Array.from({ length: 10 }, (_, index) =>
      `vless://${uuid}@quality-${index + 1}.example:443?type=tcp&security=none#Quality-${index + 1}`
    ).join("\n");
    const result = await refreshVlessPool(sources, {
      fetchImpl: async () => new Response(payload, { status: 200 }),
      resolveSourceAddresses: async () => ["1.1.1.1"],
      geolocate: async () => "DE",
      checkNode: async (node) => ({
        status: ["quality-1.example", "quality-2.example", "quality-3.example", "quality-4.example", "quality-5.example", "quality-6.example"].includes(node.address) ? "verified" : "failed",
        reason: "test",
        probeUrl: "https://probe.example/",
        ...(["quality-1.example", "quality-2.example", "quality-3.example", "quality-4.example", "quality-5.example", "quality-6.example"].includes(node.address) ? { latencyMs: 20 } : {}),
      }),
      maxCandidates: 10,
      maxPublished: 1,
      now: () => new Date("2026-12-23T12:15:00.000Z"),
    });

    expect(result.probeCandidateCount).toBe(10);
    expect(result.probePassedCount).toBe(6);
    expect(result.verifiedCount).toBe(1);
    expect(result.verificationRate).toBe(0.6);
    expect(result.qualityGatePassed).toBe(true);
  });

  it("rejects exactly 50% of Xray probes", async () => {
    const payload = Array.from({ length: 10 }, (_, index) =>
      `vless://${uuid}@half-${index + 1}.example:443?type=tcp&security=none#Half-${index + 1}`
    ).join("\n");
    const result = await refreshVlessPool(sources, {
      fetchImpl: async () => new Response(payload, { status: 200 }),
      resolveSourceAddresses: async () => ["1.1.1.1"],
      geolocate: async () => "DE",
      checkNode: async (node) => ({
        status: ["half-1.example", "half-2.example", "half-3.example", "half-4.example", "half-5.example"].includes(node.address) ? "verified" : "failed",
        reason: "test",
        probeUrl: "https://probe.example/",
        ...(["half-1.example", "half-2.example", "half-3.example", "half-4.example", "half-5.example"].includes(node.address) ? { latencyMs: 20 } : {}),
      }),
      maxCandidates: 10,
    });

    expect(result.probePassedCount).toBe(5);
    expect(result.verificationRate).toBe(0.5);
    expect(result.qualityGatePassed).toBe(false);
  });

  it("rejects a refresh below the 50% Xray pass-rate threshold", async () => {
    const payload = Array.from({ length: 10 }, (_, index) =>
      `vless://${uuid}@below-${index + 1}.example:443?type=tcp&security=none#Below-${index + 1}`
    ).join("\n");
    const result = await refreshVlessPool(sources, {
      fetchImpl: async () => new Response(payload, { status: 200 }),
      resolveSourceAddresses: async () => ["1.1.1.1"],
      geolocate: async () => "DE",
      checkNode: async (node) => ({
        status: ["below-1.example", "below-2.example", "below-3.example", "below-4.example"].includes(node.address) ? "verified" : "failed",
        reason: "test",
        probeUrl: "https://probe.example/",
        ...(["below-1.example", "below-2.example", "below-3.example", "below-4.example"].includes(node.address) ? { latencyMs: 20 } : {}),
      }),
      maxCandidates: 10,
    });

    expect(result.probePassedCount).toBe(4);
    expect(result.verificationRate).toBe(0.4);
    expect(result.qualityGatePassed).toBe(false);
    expect(result.verifiedCount).toBe(4);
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

  it("loads an explicitly published public-share VLESS feed and verifies its candidate", async () => {
    const publicFeed: VlessSource = {
      ...sources[0],
      id: "public-share-test-feed",
      publicAccessBasis: "publisher-public-share",
      activeCheckGranted: true,
      activeCheckEvidenceUrl: "https://feed.example/public-share-usage",
    };
    const payload = `vless://${uuid}@public-share.example:443?type=tcp&security=tls&sni=public-share.example#PublicShare`;
    const result = await refreshVlessPool([publicFeed], {
      fetchImpl: async () => new Response(payload, { status: 200 }),
      resolveSourceAddresses: async () => ["1.1.1.1"],
      geolocate: async () => "DE",
      checkNode: async () => ({
        status: "verified",
        reason: "test",
        probeUrl: "https://probe.example/",
        latencyMs: 35,
      }),
    });

    expect(result.enabledSourceCount).toBe(1);
    expect(result.fetchedSourceCount).toBe(1);
    expect(result.verifiedCount).toBe(1);
    expect(result.sourceDiagnostics[0]).toMatchObject({
      state: "parsed",
      fetched: true,
      candidateCount: 1,
      verifiedCount: 1,
      publicAccessBasis: "publisher-public-share",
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

  it("pins the exact public IP returned by TCP preflight through GeoIP, Xray and HAPP", async () => {
    const payload = `vless://${uuid}@multi.example:443?type=tcp&security=tls&sni=front.example#MultiAddress`;
    const geolocatedHosts: string[] = [];
    const xrayAddresses: string[] = [];
    const result = await refreshVlessPool(sources, {
      fetchImpl: async () => new Response(payload, { status: 200 }),
      resolveSourceAddresses: async () => ["1.1.1.1"],
      preflight: async () => "2606:4700:4700::1111",
      geolocate: async (host) => {
        geolocatedHosts.push(host);
        return { country: "DE", address: host };
      },
      checkNode: async (node) => {
        xrayAddresses.push(node.address);
        return { status: "verified", reason: "test", probeUrl: "https://probe.example/", latencyMs: 18 };
      },
    });

    expect(geolocatedHosts).toEqual(["2606:4700:4700::1111"]);
    expect(xrayAddresses).toEqual(["2606:4700:4700::1111"]);
    expect(result.servers[0].address).toBe("2606:4700:4700::1111");
    const subscriptionText = Buffer.from(result.subscription, "base64").toString("utf8");
    expect(subscriptionText).toContain("@[2606:4700:4700::1111]:443");
    expect(subscriptionText).toContain("sni=front.example");
  });

  it("ignores an invalid or private IP returned by custom TCP preflight", async () => {
    const payload = `vless://${uuid}@invalid-preflight.example:443?type=tcp&security=tls&sni=front.example#InvalidPreflight`;
    const geoCalls: string[] = [];
    const result = await refreshVlessPool(sources, {
      fetchImpl: async () => new Response(payload, { status: 200 }),
      resolveSourceAddresses: async () => ["1.1.1.1"],
      preflight: async () => "10.0.0.1",
      geolocate: async (host) => {
        geoCalls.push(host);
        return { country: "DE", address: "203.0.113.8" };
      },
      checkNode: async () => ({ status: "verified", reason: "test", probeUrl: "https://probe.example/", latencyMs: 18 }),
    });

    expect(geoCalls).toEqual([]);
    expect(result.geolocatedCount).toBe(0);
    expect(result.verifiedCount).toBe(0);
  });

  it("publishes the pinned endpoint IP while preserving original TLS SNI and WebSocket Host", async () => {
    const payload = "vless://" + uuid + "@node.example:443?type=ws&security=tls&sni=front.example&host=origin.example&path=%2Fedge#Pinned";
    let probedAddress = "";
    const result = await refreshVlessPool(sources, {
      fetchImpl: async () => new Response(payload, { status: 200 }),
      resolveSourceAddresses: async () => ["1.1.1.1"],
      geolocate: async () => ({ country: "DE", address: "203.0.113.8" }),
      checkNode: async (node) => {
        probedAddress = node.address;
        expect(node.tlsServerName).toBe("front.example");
        expect(node.wsHost).toBe("origin.example");
        return { status: "verified", reason: "test", probeUrl: "https://probe.example/", latencyMs: 21 };
      },
    });
    // 203.0.113.0/24 is reserved and never accepted by the real GeoIP layer;
    // this fixture verifies that HAPP publishes the same address Xray tested.
    expect(probedAddress).toBe("203.0.113.8");
    expect(result.servers[0].address).toBe("203.0.113.8");
    const subscriptionText = Buffer.from(result.subscription, "base64").toString("utf8");
    expect(subscriptionText).toContain("@203.0.113.8:443");
    expect(subscriptionText).toContain("sni=front.example");
    expect(subscriptionText).toContain("host=origin.example");
    expect(subscriptionText).not.toContain("@node.example:443");
  });

  it("probes the exact HAPP URI after serializing and reparsing TLS, SNI, Host, ALPN, and fingerprint", async () => {
    const payload = "vless://" + uuid + "@roundtrip.example:443?type=ws&security=tls&sni=front.example&host=origin.example&alpn=h2,http%2F1.1&path=%2Fedge#RoundTrip";
    let checked: Record<string, unknown> | undefined;
    const result = await refreshVlessPool(sources, {
      fetchImpl: async () => new Response(payload, { status: 200 }),
      resolveSourceAddresses: async () => ["1.1.1.1"],
      geolocate: async () => ({ country: "DE", address: "203.0.113.8" }),
      checkNode: async (node) => {
        checked = {
          address: node.address,
          network: node.network,
          security: node.security,
          tlsServerName: node.tlsServerName,
          wsHost: node.wsHost,
          path: node.path,
          alpn: node.alpn,
          fingerprint: node.fingerprint,
        };
        return { status: "verified", reason: "test", probeUrl: "https://probe.example/", latencyMs: 19 };
      },
    });

    expect(result.verifiedCount).toBe(1);
    expect(checked).toEqual({
      address: "203.0.113.8",
      network: "ws",
      security: "tls",
      tlsServerName: "front.example",
      wsHost: "origin.example",
      path: "/edge",
      alpn: ["h2", "http/1.1"],
      fingerprint: "chrome",
    });
    const links = Buffer.from(result.subscription, "base64").toString("utf8").split("\n").filter((line) => line.startsWith("vless://"));
    expect(links).toHaveLength(1);
    expect(result.servers[0].address).toBe("203.0.113.8");
    expect(links[0]).toContain("@203.0.113.8:443");
    expect(links[0]).not.toContain("@roundtrip.example:443");
    expect(links[0]).toContain("sni=front.example");
    expect(links[0]).toContain("host=origin.example");
    expect(links[0]).toContain("alpn=h2%2Chttp%2F1.1");
    expect(links[0]).toContain("fp=chrome");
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
      verificationFailureReasons: { xray_failed: 1 },
      rejectedCount: 3,
    });
    expect(result.sourceDiagnostics[0].reason).toContain("No verified nodes");
  });

  it("reports failed complete-download checks with a dedicated reason code", async () => {
    const payload = `vless://${uuid}@download-failed.example:443?type=tcp&security=none#DownloadFailure`;
    const result = await refreshVlessPool(sources, {
      fetchImpl: async () => new Response(payload, { status: 200 }),
      resolveSourceAddresses: async () => ["1.1.1.1"],
      geolocate: async () => "DE",
      checkNode: async () => ({
        status: "failed",
        reason: "Download through the node failed or was too slow",
        probeUrl: "https://probe.example/",
      }),
    });

    expect(result.verifiedCount).toBe(0);
    expect(result.sourceDiagnostics[0].verificationFailureReasons).toEqual({ download_probe_failed: 1 });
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
