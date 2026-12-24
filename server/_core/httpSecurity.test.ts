import type { NextFunction, Request, Response } from "express";
import { describe, expect, it, vi } from "vitest";
import { createVlessRateLimit, securityHeaders } from "./httpSecurity";

function mockResponse() {
  const headers: Record<string, string> = {};
  const res = {
    set: vi.fn((name: string, value: string) => {
      headers[name] = value;
      return res;
    }),
    status: vi.fn(() => res),
    json: vi.fn(() => res),
  } as unknown as Response;
  return { res, headers };
}

describe("HTTP security middleware", () => {
  it("sets baseline browser security headers", () => {
    const { res, headers } = mockResponse();
    const next = vi.fn() as NextFunction;
    securityHeaders({} as Request, res, next);
    expect(headers["X-Content-Type-Options"]).toBe("nosniff");
    expect(headers["Referrer-Policy"]).toBe("no-referrer");
    expect(headers["X-Frame-Options"]).toBe("DENY");
    expect(next).toHaveBeenCalledOnce();
  });

  it("rate limits public VLESS endpoints and returns Retry-After", () => {
    const limit = createVlessRateLimit({ maxRequests: 2, windowMs: 1_000, now: () => 1_000 });
    const req = { ip: "127.0.0.1", path: "/api/vless/status" } as Request;
    const { res, headers } = mockResponse();
    const next = vi.fn() as NextFunction;

    limit(req, res, next);
    limit(req, res, next);
    expect(next).toHaveBeenCalledTimes(2);
    limit(req, res, next);

    expect(next).toHaveBeenCalledTimes(2);
    expect(res.status).toHaveBeenCalledWith(429);
    expect(headers["Retry-After"]).toBe("1");
    expect(headers["RateLimit-Remaining"]).toBe("0");
  });
});
