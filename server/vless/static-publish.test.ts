import { describe, expect, it } from "vitest";
import { buildSubscription } from "./link";
import { createStaticVlessArtifacts, createUnavailableStaticVlessArtifacts, evaluatePreviousPoolRetention, getFreshPreviousPoolCount, hasNoEligibleVlessInputs } from "./static-publish";
import type { VlessPoolSnapshot } from "./refresh";

const node = {
  id: "approved-1",
  label: "Approved node",
  address: "203.0.113.10",
  port: 443,
  uuid: "550e8400-e29b-41d4-a716-446655440000",
  network: "tcp" as const,
  security: "tls" as const,
  tlsServerName: "example.net",
  healthy: true as const,
  verified: true as const,
  sourceId: "approved-feed",
  country: "DE",
  latencyMs: 32,
  checkedAt: "2026-12-23T00:00:00.000Z",
};

const subscription = buildSubscription([node]);

function snapshot(overrides: Partial<VlessPoolSnapshot> = {}): VlessPoolSnapshot {
  return {
    checkedAt: "2026-12-23T00:00:00.000Z",
    durationMs: 450,
    sourceDiagnostics: [],
    sourceCount: 1,
    enabledSourceCount: 1,
    fetchedSourceCount: 1,
    candidateCount: 1,
    deduplicatedCount: 0,
    geolocatedCount: 1,
    verifiedCount: 1,
    rejectedCount: 0,
    rotationHour: "2026-12-23T00:00:00.000Z",
    probeCandidateCount: 1,
    probePassedCount: 1,
    verificationRate: 1,
    qualityGatePassed: true,
    fastest: node,
    servers: [node],
    subscription,
    ...overrides,
  };
}

describe("previous VLESS pool retention", () => {
  const generatedAt = new Date("2026-12-23T01:00:00.000Z");

  it("uses only a fresh, internally consistent previous public pool as a baseline", () => {
    const status = {
      stale: false,
      qualityGatePassed: true,
      lastError: null,
      checkedAt: "2026-12-23T00:00:00.000Z",
      verifiedCount: 6,
      servers: Array.from({ length: 5 }, (_, index) => ({ id: `node-${index + 1}` })),
    };

    expect(getFreshPreviousPoolCount(status, generatedAt)).toBe(5);
    expect(getFreshPreviousPoolCount({ ...status, stale: true }, generatedAt)).toBe(0);
    expect(getFreshPreviousPoolCount({ ...status, checkedAt: "2026-12-22T23:00:00.000Z" }, generatedAt)).toBe(0);
    expect(getFreshPreviousPoolCount({ ...status, checkedAt: "2026-12-23T01:01:00.000Z" }, generatedAt)).toBe(0);
    expect(getFreshPreviousPoolCount({ ...status, qualityGatePassed: false }, generatedAt)).toBe(0);
    expect(getFreshPreviousPoolCount({ ...status, lastError: "refresh_failed" }, generatedAt)).toBe(0);
  });

  it("blocks replacement when the current pool loses more than 25% of nodes", () => {
    const regressed = evaluatePreviousPoolRetention(58, 43);
    expect(regressed).toMatchObject({
      shouldBlockReplacement: true,
      previousVerifiedCount: 58,
      currentVerifiedCount: 43,
      minimumAcceptableCount: 44,
    });
    expect(regressed.retentionRatio).toBeCloseTo(43 / 58);
  });

  it("accepts a replacement at the 75% retention threshold and skips missing baselines", () => {
    expect(evaluatePreviousPoolRetention(58, 44)).toMatchObject({
      shouldBlockReplacement: false,
      minimumAcceptableCount: 44,
    });
    expect(evaluatePreviousPoolRetention(0, 0)).toMatchObject({
      shouldBlockReplacement: false,
      minimumAcceptableCount: 0,
      retentionRatio: null,
    });
    expect(evaluatePreviousPoolRetention(58, 46, 0.8).shouldBlockReplacement).toBe(true);
  });
});

describe("static VLESS artifacts", () => {
  it("publishes safe status metadata and the fastest link separately", () => {
    const generatedAt = new Date("2026-12-23T00:05:00.000Z");
    const result = createStaticVlessArtifacts(snapshot(), generatedAt, 60);

    expect(result.status.verifiedCount).toBe(1);
    expect(result.status.lastKnownVerifiedCount).toBe(1);
    expect(result.status.nextRefreshAt).toBe("2026-12-23T01:05:00.000Z");
    expect(result.status.snapshotAgeMs).toBe(300000);
    expect(result.status.fastest).toMatchObject({ label: "SemkaVPN - Auto", country: "DE", latencyMs: 32 });
    expect(result.status.servers[0].label).toBe("SemkaVPN - #Германия #1");
    expect(result.auto?.server.label).toBe("SemkaVPN - Auto");
    expect(JSON.stringify(result.status)).not.toContain(node.uuid);
    expect(result.auto?.server.uri).toContain(node.uuid);
    expect(decodeURIComponent(new URL(result.auto!.server.uri).hash.slice(1))).toBe("SemkaVPN - Auto");
    expect(result.subscription).toBe(subscription);
    const subscriptionLines = Buffer.from(result.subscription, "base64").toString("utf8").split("\n");
    const vlessLine = subscriptionLines.find((line) => line.startsWith("vless://"));
    expect(subscriptionLines.filter((line) => line.startsWith("vless://"))).toHaveLength(1);
    expect(vlessLine).toBeDefined();
    expect(decodeURIComponent(new URL(vlessLine!).hash.slice(1))).toBe("SemkaVPN - #Германия #1");
  });

  it("publishes parser counters and per-source rejection reason totals", () => {
    const sourceDiagnostic = {
      id: "approved-feed",
      state: "parsed" as const,
      publicAccessBasis: "publisher-public-share" as const,
      attribution: "Approved public share",
      trustWarning: null,
      fetched: true,
      linksFound: 3,
      parsedCount: 1,
      duplicateCount: 1,
      parseRejectedCount: 1,
      parseRejectionReasons: { invalid_user_id: 1, duplicate_configuration: 1 },
      candidateCount: 1,
      rejectedCount: 2,
      geolocatedCount: 1,
      verifiedCount: 1,
      regionRejectedCount: 0,
      geoErrorCount: 0,
      verificationFailedCount: 0,
      verificationFailureReasons: {},
      reason: null,
    };
    const result = createStaticVlessArtifacts(snapshot({
      linksFound: 3,
      parsedCount: 1,
      duplicateCount: 1,
      parseRejectedCount: 1,
      parseRejectionReasons: { invalid_user_id: 1, duplicate_configuration: 1 },
      sourceDiagnostics: [sourceDiagnostic],
    }), new Date("2026-12-23T00:05:00.000Z"));

    expect(result.status).toMatchObject({
      linksFound: 3,
      parsedCount: 1,
      duplicateCount: 1,
      parseRejectedCount: 1,
      parseRejectionReasons: { invalid_user_id: 1, duplicate_configuration: 1 },
    });
    expect(result.status.sourceDiagnostics[0]).toMatchObject({
      linksFound: 3,
      parsedCount: 1,
      duplicateCount: 1,
      parseRejectedCount: 1,
      parseRejectionReasons: { invalid_user_id: 1, duplicate_configuration: 1 },
    });
  });

  it("publishes an empty auto selection and subscription when no node is verified", () => {
    const empty = snapshot({ fastest: null, servers: [], verifiedCount: 0, subscription: "", probeCandidateCount: 0, verificationRate: 0, qualityGatePassed: false });
    const result = createStaticVlessArtifacts(empty);

    expect(result.auto).toBeNull();
    expect(result.subscription).toBe("");
    expect(result.status.verifiedCount).toBe(0);
  });

  it("fails closed when the snapshot did not pass the quality gate", () => {
    const belowThreshold = snapshot({ probeCandidateCount: 5, probePassedCount: 2, verificationRate: 0.4, qualityGatePassed: false });
    const result = createStaticVlessArtifacts(belowThreshold, new Date("2026-12-23T00:05:00.000Z"), 60);

    expect(result.status.stale).toBe(false);
    expect(result.status.verificationRate).toBe(0.4);
    expect(result.status.minimumVerificationRate).toBe(0.5);
    expect(result.status.qualityGatePassed).toBe(false);
    expect(result.status.lastKnownVerifiedCount).toBe(1);
    expect(result.status.verifiedCount).toBe(0);
    expect(result.auto).toBeNull();
    expect(result.subscription).toBe("");
    expect(result.status.servers).toEqual([]);
  });

  it("fails closed at the exact 50% verification threshold", () => {
    const half = snapshot({
      probeCandidateCount: 10,
      probePassedCount: 5,
      verificationRate: 0.5,
      qualityGatePassed: false,
    });
    const result = createStaticVlessArtifacts(half, new Date("2026-12-23T00:05:00.000Z"), 60);

    expect(result.status.qualityGatePassed).toBe(false);
    expect(result.status.probePassedCount).toBe(5);
    expect(result.status.verificationRate).toBe(0.5);
    expect(result.status.verifiedCount).toBe(0);
    expect(result.auto).toBeNull();
    expect(result.subscription).toBe("");
  });

  it("publishes when more than 50% of Xray probes pass", () => {
    const passing = snapshot({
      probeCandidateCount: 10,
      probePassedCount: 6,
      verificationRate: 0.6,
      qualityGatePassed: true,
    });
    const result = createStaticVlessArtifacts(passing, new Date("2026-12-23T00:05:00.000Z"), 60);

    expect(result.status.qualityGatePassed).toBe(true);
    expect(result.status.probePassedCount).toBe(6);
    expect(result.status.verificationRate).toBe(0.6);
    expect(result.status.verifiedCount).toBe(1);
    expect(result.subscription).toBe(subscription);
  });

  it("fails closed and removes all configs when the pool snapshot is stale", () => {
    const generatedAt = new Date("2026-12-23T02:00:00.000Z");
    const oldSnapshot = snapshot({ checkedAt: "2026-12-23T00:00:00.000Z" });
    const result = createStaticVlessArtifacts(oldSnapshot, generatedAt, 60);

    expect(result.status.stale).toBe(true);
    expect(result.status.candidateCount).toBe(0);
    expect(result.status.geolocatedCount).toBe(0);
    expect(result.status.verifiedCount).toBe(0);
    expect(result.status.lastKnownVerifiedCount).toBe(1);
    expect(result.status.servers).toEqual([]);
    expect(result.status.fastest).toBeNull();
    expect(result.auto).toBeNull();
    expect(result.subscription).toBe("");
  });

  it("fails closed when the pool snapshot is future-dated", () => {
    const generatedAt = new Date("2026-12-23T00:00:00.000Z");
    const futureSnapshot = snapshot({ checkedAt: "2026-12-23T00:05:00.000Z" });
    const result = createStaticVlessArtifacts(futureSnapshot, generatedAt, 60);

    expect(result.status.stale).toBe(true);
    expect(result.status.verifiedCount).toBe(0);
    expect(result.auto).toBeNull();
    expect(result.subscription).toBe("");
  });

  it("distinguishes missing eligible inputs from failed Xray probes", () => {
    const empty = snapshot({
      sourceCount: 19,
      enabledSourceCount: 0,
      fetchedSourceCount: 0,
      candidateCount: 0,
      deduplicatedCount: 0,
      geolocatedCount: 0,
      verifiedCount: 0,
      rejectedCount: 0,
      fastest: null,
      servers: [],
      subscription: "",
      probeCandidateCount: 0,
      probePassedCount: 0,
      verificationRate: 0,
      qualityGatePassed: false,
      registeredCandidateCount: 0,
    });

    expect(hasNoEligibleVlessInputs(empty)).toBe(true);
    expect(hasNoEligibleVlessInputs({ enabledSourceCount: 1, registeredCandidateCount: 0 })).toBe(false);
    expect(hasNoEligibleVlessInputs({ enabledSourceCount: 0, registeredCandidateCount: 1 })).toBe(false);

    const result = createStaticVlessArtifacts(
      empty,
      new Date("2026-12-23T00:05:00.000Z"),
      60,
      "no_eligible_inputs",
    );
    expect(result.status.lastError).toBe("no_eligible_inputs");
    expect(result.status.stale).toBe(true);
    expect(result.status.sourceCount).toBe(19);
    expect(result.status.enabledSourceCount).toBe(0);
    expect(result.status.verifiedCount).toBe(0);
    expect(result.auto).toBeNull();
    expect(result.subscription).toBe("");
  });

  it("fails closed when the pool timestamp is invalid", () => {
    const result = createStaticVlessArtifacts(snapshot({ checkedAt: "not-a-date" }));

    expect(result.status.stale).toBe(true);
    expect(result.status.verifiedCount).toBe(0);
    expect(result.auto).toBeNull();
    expect(result.subscription).toBe("");
  });

  it("fails closed with an empty pool if refresh throws", () => {
    const result = createUnavailableStaticVlessArtifacts("Invalid source configuration", new Date("2026-12-23T00:00:00.000Z"));

    expect(result.auto).toBeNull();
    expect(result.subscription).toBe("");
    expect(result.status.verifiedCount).toBe(0);
    expect(result.status.lastKnownVerifiedCount).toBe(0);
    expect(result.status.lastError).toBe("refresh_failed");
    expect(result.status.consecutiveFailures).toBe(1);
    expect(result.status.stale).toBe(true);
  });

  it("keeps only an allow-listed failure code in public status", () => {
    const result = createStaticVlessArtifacts(
      snapshot(),
      new Date("2026-12-23T00:05:00.000Z"),
      60,
      "refresh failed for vless://550e8400-e29b-41d4-a716-446655440000@host.example",
    );

    expect(result.status.stale).toBe(true);
    expect(result.status.lastError).toBe("refresh_failed");
    expect(result.status.verifiedCount).toBe(0);
    expect(result.auto).toBeNull();
    expect(result.subscription).toBe("");
    expect(JSON.stringify(result.status)).not.toContain("550e8400-e29b-41d4-a716-446655440000");
  });

  it("fails closed when verified metadata and subscription disagree", () => {
    const result = createStaticVlessArtifacts(snapshot({ verifiedCount: 0, fastest: null, servers: [], subscription: "dmxlc3M6Ly8=" }));
    expect(result.status.stale).toBe(true);
    expect(result.auto).toBeNull();
    expect(result.subscription).toBe("");
  });
});
