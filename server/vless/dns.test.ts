import { lookup } from "node:dns/promises";
import { afterEach, describe, expect, it, vi } from "vitest";
import { resolveHostAddresses } from "./dns";

vi.mock("node:dns/promises", () => ({ lookup: vi.fn() }));

describe("VLESS DNS resolution", () => {
  afterEach(() => {
    vi.clearAllMocks();
    vi.useRealTimers();
  });

  it("returns IP literals without a DNS lookup", async () => {
    await expect(resolveHostAddresses("127.0.0.1")).resolves.toEqual(["127.0.0.1"]);
    expect(lookup).not.toHaveBeenCalled();
  });

  it("times out a stalled hostname lookup", async () => {
    vi.useFakeTimers();
    vi.mocked(lookup).mockImplementation(() => new Promise(() => undefined) as never);
    const result = resolveHostAddresses("feed.example", 100);
    const assertion = expect(result).rejects.toThrow("DNS lookup timed out");
    await vi.advanceTimersByTimeAsync(100);
    await assertion;
  });
});
