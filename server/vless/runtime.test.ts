import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { refreshVlessPool, type VlessPoolSnapshot } from "./refresh";
import { createVlessPoolStore } from "./persistence";
import {
  getVlessRuntimeStatus,
  refreshVlessRuntime,
  startVlessRefreshRuntime,
  stopVlessRefreshRuntime,
} from "./runtime";

vi.mock("./refresh", () => ({
  refreshVlessPool: vi.fn(),
}));

const refreshMock = vi.mocked(refreshVlessPool);

function snapshot(): VlessPoolSnapshot {
  return {
    checkedAt: new Date().toISOString(),
    durationMs: 4,
    sourceDiagnostics: [],
    sourceCount: 1,
    enabledSourceCount: 1,
    fetchedSourceCount: 1,
    candidateCount: 0,
    deduplicatedCount: 0,
    geolocatedCount: 0,
    verifiedCount: 0,
    rejectedCount: 0,
    fastest: null,
    servers: [],
    subscription: "",
  };
}

async function flushPromises(): Promise<void> {
  for (let index = 0; index < 8; index += 1) await Promise.resolve();
}

describe("VLESS refresh runtime", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-12-23T01:00:00.000Z"));
    refreshMock.mockReset();
    process.env.SEMKAVPN_VLESS_STATE_FILE = "";
    stopVlessRefreshRuntime();
  });

  afterEach(() => {
    stopVlessRefreshRuntime();
    delete process.env.SEMKAVPN_VLESS_STATE_FILE;
    vi.restoreAllMocks();
    vi.useRealTimers();
  });

  it("refreshes immediately and waits a full interval after successful completion", async () => {
    refreshMock.mockResolvedValue(snapshot());

    startVlessRefreshRuntime(60);
    await flushPromises();
    expect(refreshMock).toHaveBeenCalledTimes(1);

    await vi.advanceTimersByTimeAsync(60 * 60_000 - 1);
    expect(refreshMock).toHaveBeenCalledTimes(1);

    await vi.advanceTimersByTimeAsync(1);
    expect(refreshMock).toHaveBeenCalledTimes(2);
  });

  it("exposes parser counters through the live runtime status endpoint", async () => {
    const parsedSnapshot: VlessPoolSnapshot = {
      ...snapshot(),
      linksFound: 3,
      parsedCount: 1,
      duplicateCount: 1,
      parseRejectedCount: 1,
      parseRejectionReasons: { duplicate_configuration: 1, invalid_user_id: 1 },
      sourceDiagnostics: [{
        id: "approved-feed",
        state: "parsed",
        publicAccessBasis: "publisher-public-share",
        attribution: "Approved feed",
        trustWarning: null,
        fetched: true,
        linksFound: 3,
        parsedCount: 1,
        duplicateCount: 1,
        parseRejectedCount: 1,
        parseRejectionReasons: { duplicate_configuration: 1, invalid_user_id: 1 },
        candidateCount: 1,
        rejectedCount: 2,
        geolocatedCount: 1,
        verifiedCount: 1,
        regionRejectedCount: 0,
        geoErrorCount: 0,
        verificationFailedCount: 0,
        verificationFailureReasons: {},
        reason: null,
      }],
    };
    refreshMock.mockResolvedValue(parsedSnapshot);

    await refreshVlessRuntime();

    expect(getVlessRuntimeStatus()).toMatchObject({
      linksFound: 3,
      parsedCount: 1,
      duplicateCount: 1,
      parseRejectedCount: 1,
      parseRejectionReasons: { duplicate_configuration: 1, invalid_user_id: 1 },
    });
  });

  it("retries a failed first refresh after one minute instead of waiting an hour", async () => {
    refreshMock.mockRejectedValueOnce(new Error("temporary GeoIP outage"));
    refreshMock.mockResolvedValueOnce(snapshot());
    vi.spyOn(console, "error").mockImplementation(() => undefined);

    startVlessRefreshRuntime(60);
    await flushPromises();
    expect(refreshMock).toHaveBeenCalledTimes(1);
    expect(getVlessRuntimeStatus().lastError).toContain("GeoIP outage");

    await vi.advanceTimersByTimeAsync(60_000 - 1);
    expect(refreshMock).toHaveBeenCalledTimes(1);

    await vi.advanceTimersByTimeAsync(1);
    expect(refreshMock).toHaveBeenCalledTimes(2);
    expect(getVlessRuntimeStatus().lastError).toBeNull();
    expect(getVlessRuntimeStatus().lastAttemptStartedAt).not.toBeNull();
    expect(getVlessRuntimeStatus().lastRefreshDurationMs).toBe(4);
  });

  it("does not start another refresh while the current refresh is still running", async () => {
    let finishRefresh!: (value: VlessPoolSnapshot) => void;
    refreshMock.mockReturnValue(new Promise((resolve) => {
      finishRefresh = resolve;
    }));

    startVlessRefreshRuntime(1);
    await flushPromises();
    expect(refreshMock).toHaveBeenCalledTimes(1);

    await vi.advanceTimersByTimeAsync(10 * 60_000);
    expect(refreshMock).toHaveBeenCalledTimes(1);

    finishRefresh(snapshot());
    await flushPromises();
    await vi.advanceTimersByTimeAsync(60_000);
    expect(refreshMock).toHaveBeenCalledTimes(2);
  });

  it("persists a successful refresh to the configured state file", async () => {
    const directory = await mkdtemp(join(tmpdir(), "semkavpn-runtime-"));
    const path = join(directory, "pool.json");
    process.env.SEMKAVPN_VLESS_STATE_FILE = path;
    const expected = snapshot();
    refreshMock.mockResolvedValue(expected);
    try {
      await refreshVlessRuntime();
      expect(await createVlessPoolStore(path).load()).toEqual(expected);
      expect(getVlessRuntimeStatus().persistenceEnabled).toBe(true);
    } finally {
      await rm(directory, { recursive: true, force: true });
    }
  });

  it("retains stale last-successful metadata after a failed refresh", async () => {
    const successful = { ...snapshot(), sourceCount: 3, durationMs: 7 };
    refreshMock.mockResolvedValueOnce(successful);
    await refreshVlessRuntime();
    refreshMock.mockRejectedValueOnce(new Error("temporary outage"));
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    await expect(refreshVlessRuntime()).rejects.toThrow("temporary outage");

    const status = getVlessRuntimeStatus();
    expect(status.stale).toBe(true);
    expect(status.checkedAt).toBeNull();
    expect(status.lastSuccessfulRefreshAt).toBe(successful.checkedAt);
    expect(status.sourceCount).toBe(3);
    expect(status.lastRefreshDurationMs).toBe(7);
    expect(status.verifiedCount).toBe(0);
  });

  it("rejects invalid refresh intervals", () => {
    expect(() => startVlessRefreshRuntime(0)).toThrow("interval");
    expect(() => startVlessRefreshRuntime(Number.NaN)).toThrow("interval");
  });
});
