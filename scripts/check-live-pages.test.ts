import { describe, expect, it } from "vitest";
import {
  buildSubscription,
  buildVlessLink,
  renameVlessServersByCountry,
  type VlessNode,
} from "../server/vless/link";
import { validateLivePagesPayload } from "./check-live-pages";

const now = new Date("2026-12-26T20:00:00.000Z");
const baseNode = {
  id: "approved-1",
  label: "Approved node",
  address: "203.0.113.10",
  port: 443,
  uuid: "550e8400-e29b-41d4-a716-446655440000",
  network: "tcp",
  security: "tls",
  tlsServerName: "example.net",
  healthy: true,
  verified: true,
  sourceId: "approved-feed",
  country: "DE",
  latencyMs: 32,
  checkedAt: "2026-12-26T19:55:00.000Z",
} satisfies VlessNode & { sourceId: string; country: string; latencyMs: number; checkedAt: string };

function fixture() {
  const namedNode = renameVlessServersByCountry([baseNode])[0];
  const automaticUri = buildVlessLink({ ...namedNode, label: "SemkaVPN - Auto" });
  const status = {
    checkedAt: "2026-12-26T19:55:00.000Z",
    stale: false,
    lastError: null,
    qualityGatePassed: true,
    verificationRate: 0.8,
    minimumVerificationRate: 0.5,
    probePassedCount: 8,
    probeCandidateCount: 10,
    verifiedCount: 1,
    fastest: { id: namedNode.id, label: "SemkaVPN - Auto" },
    servers: [{
      id: namedNode.id,
      label: namedNode.label,
      address: namedNode.address,
      country: namedNode.country,
      latencyMs: namedNode.latencyMs,
      sourceId: namedNode.sourceId,
      checkedAt: namedNode.checkedAt,
    }],
  };
  const automatic = {
    selection: "fastest-verified",
    server: {
      id: namedNode.id,
      label: "SemkaVPN - Auto",
      uri: automaticUri,
    },
  };
  return { status, automatic, subscription: buildSubscription([baseNode]) };
}

describe("live GitHub Pages verification", () => {
  it("accepts a fresh and internally consistent public HAPP pool", () => {
    const data = fixture();
    expect(validateLivePagesPayload(data.status, data.automatic, data.subscription, now)).toEqual({
      checkedAt: "2026-12-26T19:55:00.000Z",
      availability: "ready",
      verifiedCount: 1,
      probePassedCount: 8,
      probeCandidateCount: 10,
    });
  });

  it("rejects stale or old status data", () => {
    const data = fixture();
    expect(() => validateLivePagesPayload(
      { ...data.status, stale: true },
      data.automatic,
      data.subscription,
      now,
    )).toThrow("empty, redacted subscription");
    expect(() => validateLivePagesPayload(
      { ...data.status, checkedAt: "2026-12-26T18:00:00.000Z" },
      data.automatic,
      data.subscription,
      now,
    )).toThrow("older than 90 minutes");
  });

  it("accepts a fresh fail-closed publication with no subscription credentials", () => {
    const checkedAt = "2026-12-26T19:55:00.000Z";
    const status = {
      checkedAt,
      stale: true,
      lastError: "no_eligible_inputs",
      qualityGatePassed: false,
      sourceCount: 19,
      enabledSourceCount: 0,
      verifiedCount: 0,
      fastest: null,
      servers: [],
    };
    expect(validateLivePagesPayload(status, null, "", now)).toEqual({
      checkedAt,
      availability: "unavailable",
      verifiedCount: 0,
      probePassedCount: 0,
      probeCandidateCount: 0,
    });
  });

  it("rejects a pool that failed the Xray verification quality gate", () => {
    const data = fixture();
    expect(() => validateLivePagesPayload(
      { ...data.status, qualityGatePassed: false },
      data.automatic,
      data.subscription,
      now,
    )).toThrow("quality gate");
  });

  it("rejects inconsistent Xray counters", () => {
    const data = fixture();
    expect(() => validateLivePagesPayload(
      { ...data.status, probePassedCount: 11 },
      data.automatic,
      data.subscription,
      now,
    )).toThrow("counters are inconsistent");
  });

  it("rejects a pool at exactly a 50% Xray pass rate", () => {
    const data = fixture();
    expect(() => validateLivePagesPayload(
      { ...data.status, verificationRate: 0.5, probePassedCount: 5, probeCandidateCount: 10 },
      data.automatic,
      data.subscription,
      now,
    )).toThrow("counters are inconsistent");
  });

  it("rejects a pool that advertises a weaker verification floor", () => {
    const data = fixture();
    expect(() => validateLivePagesPayload(
      { ...data.status, minimumVerificationRate: 0.3 },
      data.automatic,
      data.subscription,
      now,
    )).toThrow("counters are inconsistent");
  });

  it("rejects a mismatch between public metadata and the subscription", () => {
    const data = fixture();
    expect(() => validateLivePagesPayload(
      { ...data.status, verifiedCount: 2 },
      data.automatic,
      data.subscription,
      now,
    )).toThrow("count does not match");
  });

  it("rejects when the auto endpoint does not select the first subscription node", () => {
    const data = fixture();
    const wrongAuto = {
      ...data.automatic,
      server: {
        ...data.automatic.server,
        uri: buildVlessLink({ ...baseNode, address: "203.0.113.11", label: "SemkaVPN - Auto" }),
      },
    };
    expect(() => validateLivePagesPayload(data.status, wrongAuto, data.subscription, now))
      .toThrow("First HAPP subscription entry");
  });

  it("rejects private configuration fields in public status", () => {
    const data = fixture();
    const leaked = {
      ...data.status,
      servers: [{ ...data.status.servers[0], uuid: baseNode.uuid }],
    };
    expect(() => validateLivePagesPayload(leaked, data.automatic, data.subscription, now))
      .toThrow("private VLESS configuration field");
  });

  it("rejects Reality parameters in otherwise public server metadata", () => {
    const data = fixture();
    const leaked = {
      ...data.status,
      servers: [{ ...data.status.servers[0], spiderX: "/secret" }],
    };
    expect(() => validateLivePagesPayload(leaked, data.automatic, data.subscription, now))
      .toThrow("private VLESS configuration field");
  });

  it("rejects a subscription without HAPP profile directives", () => {
    const data = fixture();
    const invalid = Buffer.from(buildVlessLink(baseNode), "utf8").toString("base64");
    expect(() => validateLivePagesPayload(data.status, data.automatic, invalid, now))
      .toThrow("required profile directives");
  });
});
