import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { refreshVlessPool, type VlessPoolSnapshot } from "./refresh";
import {
  getVlessRuntimeStatus,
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
    stopVlessRefreshRuntime();
  });

  afterEach(() => {
    stopVlessRefreshRuntime();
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

  it("rejects invalid refresh intervals", () => {
    expect(() => startVlessRefreshRuntime(0)).toThrow("interval");
    expect(() => startVlessRefreshRuntime(Number.NaN)).toThrow("interval");
  });
});
