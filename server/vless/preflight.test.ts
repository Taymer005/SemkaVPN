import { describe, expect, it } from "vitest";
import { connectToAnyTcpAddress, takeReachable, tcpReachable } from "./preflight";

describe("preflight", () => {
  it("keeps order, skips dead candidates and stops at the limit", async () => {
    const tried: number[] = [];
    const found = await takeReachable([1, 2, 3, 4, 5, 6, 7, 8], 2, async (value) => { tried.push(value); return value % 2 === 0; }, { concurrency: 4 });
    expect(found).toEqual([2, 4]);
    expect(tried).toEqual([1, 2, 3, 4]);
  });

  it("tries all public DNS answers instead of rejecting after the first failed address", async () => {
    const tried: string[] = [];
    const reachable = await tcpReachable(
      { address: "dual-stack.example", port: 443 },
      500,
      async () => ["2606:4700:4700::1111", "1.1.1.1"],
      async (addresses, port, timeoutMs) => {
        expect(port).toBe(443);
        expect(timeoutMs).toBe(500);
        return connectToAnyTcpAddress(addresses, port, timeoutMs, async (address) => {
          tried.push(address);
          return address === "1.1.1.1";
        });
      },
    );

    expect(reachable).toBe("1.1.1.1");
    expect(tried).toEqual(["2606:4700:4700::1111", "1.1.1.1"]);
  });

  it("returns the exact public IP that accepted TCP", async () => {
    const reachable = await connectToAnyTcpAddress(
      ["2606:4700:4700::1111", "1.1.1.1"],
      443,
      500,
      async (address) => address === "2606:4700:4700::1111",
    );
    expect(reachable).toBe("2606:4700:4700::1111");
  });

  it("cancels losing TCP attempts after the first address succeeds", async () => {
    let observedSignal: AbortSignal | undefined;
    const reachable = await connectToAnyTcpAddress(
      ["1.1.1.1", "1.0.0.1"],
      443,
      500,
      async (address, _port, _timeout, signal) => {
        observedSignal = signal;
        return address === "1.1.1.1";
      },
    );
    expect(reachable).toBe("1.1.1.1");
    expect(observedSignal?.aborted).toBe(true);
  });

  it("returns false when every public DNS answer refuses TCP", async () => {
    const reachable = await connectToAnyTcpAddress(
      ["2606:4700:4700::1111", "1.1.1.1"],
      443,
      500,
      async () => false,
    );
    expect(reachable).toBe(false);
  });

  it("rejects mixed public/private DNS answers before opening any socket", async () => {
    let connectCalled = false;
    const reachable = await tcpReachable(
      { address: "mixed.example", port: 443 },
      100,
      async () => ["1.1.1.1", "10.0.0.1"],
      async () => {
        connectCalled = true;
        return true;
      },
    );
    expect(reachable).toBe(false);
    expect(connectCalled).toBe(false);
  });

  it("never connects to private addresses", async () => {
    expect(await tcpReachable({ address: "127.0.0.1", port: 80 })).toBe(false);
    expect(await tcpReachable({ address: "internal.example", port: 80 }, 100, async () => ["10.0.0.1"])).toBe(false);
  });
});
