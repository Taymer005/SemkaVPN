import { mkdtemp, readFile, rm, stat, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { buildSubscription } from "./link";
import { createVlessPoolStore, isValidVlessPoolSnapshot } from "./persistence";
import type { VlessPoolSnapshot } from "./refresh";

const node = {
  id: "approved-1",
  label: "Approved node",
  address: "8.8.8.8",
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
  checkedAt: "2026-12-24T00:00:00.000Z",
};

const snapshot: VlessPoolSnapshot = {
  checkedAt: node.checkedAt,
  durationMs: 10,
  sourceDiagnostics: [],
  sourceCount: 1,
  enabledSourceCount: 1,
  fetchedSourceCount: 1,
  candidateCount: 1,
  deduplicatedCount: 0,
  geolocatedCount: 1,
  verifiedCount: 1,
  rejectedCount: 0,
  fastest: node,
  servers: [node],
  subscription: buildSubscription([node]),
  probeCandidateCount: 1,
  probePassedCount: 1,
  verificationRate: 1,
  qualityGatePassed: true,
};

describe("VLESS pool persistence", () => {
  let directory: string;

  beforeEach(async () => {
    directory = await mkdtemp(join(tmpdir(), "semkavpn-pool-"));
  });

  afterEach(async () => {
    vi.restoreAllMocks();
    await rm(directory, { recursive: true, force: true });
  });

  it("round-trips a valid snapshot with private file permissions", async () => {
    const path = join(directory, "pool.json");
    const store = createVlessPoolStore(path);
    await store.save(snapshot);
    expect(await store.load()).toEqual(snapshot);
    if (process.platform !== "win32") {
      expect((await stat(path)).mode & 0o777).toBe(0o600);
    }
  });

  it("refuses to persist an inconsistent snapshot", async () => {
    const store = createVlessPoolStore(join(directory, "pool.json"));
    await expect(store.save({ ...snapshot, verifiedCount: 0 })).rejects.toThrow("invalid");
    await expect(store.save({ ...snapshot, subscription: buildSubscription([]) })).rejects.toThrow("invalid");
  });

  it("validates the probe pass rate independently from the published-node cap", () => {
    const capped = {
      ...snapshot,
      probeCandidateCount: 10,
      probePassedCount: 6,
      verificationRate: 0.6,
      verifiedCount: 1,
    };
    expect(isValidVlessPoolSnapshot(capped)).toBe(true);
    expect(isValidVlessPoolSnapshot({ ...capped, probePassedCount: 11 })).toBe(false);
    expect(isValidVlessPoolSnapshot({ ...capped, probePassedCount: 5, verificationRate: 0.5 })).toBe(false);
    expect(isValidVlessPoolSnapshot({ ...capped, probePassedCount: 2, verificationRate: 0.2 })).toBe(false);
  });

  it("validates parser counters and their rejection-reason totals", () => {
    const withParserStats = {
      ...snapshot,
      linksFound: 12,
      parsedCount: 9,
      duplicateCount: 2,
      parseRejectedCount: 1,
      parseRejectionReasons: { duplicate_configuration: 2, invalid_user_id: 1 },
    };
    expect(isValidVlessPoolSnapshot(withParserStats)).toBe(true);
    expect(isValidVlessPoolSnapshot({ ...withParserStats, linksFound: 11 })).toBe(false);
    expect(isValidVlessPoolSnapshot({
      ...withParserStats,
      parseRejectionReasons: { duplicate_configuration: 1, invalid_user_id: 1 },
    })).toBe(false);
    expect(isValidVlessPoolSnapshot({ ...withParserStats, parseRejectedCount: -1 })).toBe(false);
  });

  it("fails closed when the state file is corrupted without logging its contents", async () => {
    const path = join(directory, "pool.json");
    await writeFile(path, "not-json", "utf8");
    const warning = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    const store = createVlessPoolStore(path);
    expect(await store.load()).toBeNull();
    expect(warning).toHaveBeenCalledWith("[SemkaVPN] Unable to restore VLESS pool state");
    expect(warning.mock.calls.flat().join(" ")).not.toContain("not-json");
    warning.mockRestore();
  });

  it("loads legacy raw snapshots and writes versioned envelopes", async () => {
    const path = join(directory, "pool.json");
    await writeFile(path, JSON.stringify(snapshot), "utf8");
    const store = createVlessPoolStore(path);
    expect(await store.load()).toEqual(snapshot);
    await store.save(snapshot);
    const stored = JSON.parse(await readFile(path, "utf8")) as { version: number; snapshot: VlessPoolSnapshot };
    expect(stored.version).toBe(1);
    expect(stored.snapshot).toEqual(snapshot);
  });

  it("prevents an older concurrent save from replacing a newer snapshot", async () => {
    const store = createVlessPoolStore(join(directory, "pool.json"));
    const older = { ...snapshot, checkedAt: "2026-12-24T00:00:00.000Z" };
    const newer = { ...snapshot, checkedAt: "2026-12-24T00:01:00.000Z" };
    await Promise.all([store.save(newer), store.save(older)]);
    expect((await store.load())?.checkedAt).toBe(newer.checkedAt);
  });
});
