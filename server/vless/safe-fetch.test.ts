import { describe, expect, it, vi } from "vitest";
import { createPinnedLookup, fetchSafeHttps } from "./safe-fetch";

const redirect = (location: string) => new Response(null, { status: 302, headers: { location } });

describe("pinned DNS lookup callback", () => {
  it("returns an address record array when Node requests all addresses", () => {
    const lookup = createPinnedLookup("1.1.1.1");
    const calls: unknown[][] = [];
    lookup("feed.example", { all: true }, (...args) => calls.push(args));
    expect(calls).toEqual([[null, [{ address: "1.1.1.1", family: 4 }]]]);
  });

  it("returns the legacy single-address tuple for ordinary lookups", () => {
    const lookup = createPinnedLookup("2606:4700:4700::1111");
    const calls: unknown[][] = [];
    lookup("feed.example", { all: false }, (...args) => calls.push(args));
    expect(calls).toEqual([[null, "2606:4700:4700::1111", 6]]);
  });

  it("rejects a value that is not an IP address", () => {
    expect(() => createPinnedLookup("not-an-ip")).toThrow("Invalid pinned IP address");
  });
});

describe("safe HTTPS feed fetching", () => {
  it("rejects private DNS answers before making a request", async () => {
    const request = vi.fn(async () => new Response("ok"));
    await expect(fetchSafeHttps("https://feed.example/test", {
      resolveAddresses: async () => ["1.1.1.1", "127.0.0.1"],
      requestImpl: request,
    })).rejects.toThrow("private");
    expect(request).not.toHaveBeenCalled();
  });

  it("rejects DNS rebinding to a private address after redirect", async () => {
    const resolveAddresses = vi.fn()
      .mockResolvedValueOnce(["1.1.1.1"])
      .mockResolvedValueOnce(["127.0.0.1"]);
    const request = vi.fn().mockResolvedValueOnce(redirect("https://other.example/feed"));
    await expect(fetchSafeHttps("https://feed.example/test", {
      resolveAddresses,
      requestImpl: request,
    })).rejects.toThrow("private");
    expect(request).toHaveBeenCalledTimes(1);
  });

  it("rejects redirects to HTTP or private IP targets", async () => {
    const request = vi.fn().mockResolvedValueOnce(redirect("http://127.0.0.1/admin"));
    await expect(fetchSafeHttps("https://feed.example/test", {
      resolveAddresses: async () => ["1.1.1.1"],
      requestImpl: request,
    })).rejects.toThrow("HTTPS");
    expect(request).toHaveBeenCalledTimes(1);
  });

  it("pins each validated address during a successful redirect", async () => {
    const resolveAddresses = vi.fn()
      .mockResolvedValueOnce(["1.1.1.1"])
      .mockResolvedValueOnce(["8.8.8.8"]);
    const request = vi.fn()
      .mockResolvedValueOnce(redirect("https://other.example/feed"))
      .mockResolvedValueOnce(new Response("ok"));
    const response = await fetchSafeHttps("https://feed.example/test", {
      resolveAddresses,
      requestImpl: request,
    });
    expect(await response.text()).toBe("ok");
    expect(request.mock.calls.map((call) => call[1])).toEqual(["1.1.1.1", "8.8.8.8"]);
  });

  it("enforces the redirect limit", async () => {
    const request = vi.fn().mockImplementation(async () => redirect("https://feed.example/next"));
    await expect(fetchSafeHttps("https://feed.example/test", {
      resolveAddresses: async () => ["1.1.1.1"],
      requestImpl: request,
      maxRedirects: 1,
    })).rejects.toThrow("redirect limit");
    expect(request).toHaveBeenCalledTimes(2);
  });

  it("cancels a response body that arrives after the timeout", async () => {
    const cancel = vi.fn();
    const body = new ReadableStream<Uint8Array>({ cancel });
    const request = vi.fn(() => new Promise<Response>((resolve) => {
      setTimeout(() => resolve(new Response(body, { status: 200 })), 30);
    }));
    await expect(fetchSafeHttps("https://feed.example/test", {
      resolveAddresses: async () => ["1.1.1.1"],
      requestImpl: request,
      timeoutMs: 5,
    })).rejects.toThrow("timed out");
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(cancel).toHaveBeenCalledOnce();
  });

  it("aborts requests that exceed the timeout", async () => {
    const request = vi.fn((_url: URL, _address: string, signal: AbortSignal) => new Promise<Response>((_resolve, reject) => {
      signal.addEventListener("abort", () => reject(new Error("aborted")), { once: true });
    }));
    await expect(fetchSafeHttps("https://feed.example/test", {
      resolveAddresses: async () => ["1.1.1.1"],
      requestImpl: request,
      timeoutMs: 10,
    })).rejects.toThrow("timed out");
  });
});
