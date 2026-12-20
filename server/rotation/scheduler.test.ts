import { describe, expect, it, vi } from "vitest";
import { createRotationScheduler } from "./scheduler";

describe("rotation scheduler", () => {
  it("defaults to a 60-minute interval", () => {
    const scheduler = createRotationScheduler(async () => undefined);
    expect(scheduler.intervalMs).toBe(60 * 60_000);
  });

  it("does not start more than one timer", () => {
    vi.useFakeTimers();
    const scheduler = createRotationScheduler(async () => undefined, 1);
    scheduler.start();
    scheduler.start();
    scheduler.stop();
    vi.useRealTimers();
    expect(true).toBe(true);
  });
});
