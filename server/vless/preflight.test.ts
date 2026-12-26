import { describe, expect, it } from "vitest";
import { takeReachable, tcpReachable } from "./preflight";

describe("preflight", () => {
  it("keeps order, skips dead candidates and stops at the limit", async () => {
    const tried: number[] = [];
    const found = await takeReachable([1, 2, 3, 4, 5, 6, 7, 8], 2, async (value) => { tried.push(value); return value % 2 === 0; }, { concurrency: 4 });
    expect(found).toEqual([2, 4]);
    expect(tried).toEqual([1, 2, 3, 4]);
  });

  it("never connects to private addresses", async () => {
    expect(await tcpReachable({ address: "127.0.0.1", port: 80 })).toBe(false);
    expect(await tcpReachable({ address: "internal.example", port: 80 }, 100, async () => ["10.0.0.1"])).toBe(false);
  });
});
