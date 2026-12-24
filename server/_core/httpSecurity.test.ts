import type { NextFunction, Request, Response } from "express";
import { describe, expect, it, vi } from "vitest";
import { adminRequestSecurity, createVlessCors, createVlessRateLimit, normalizeVlessCorsOrigin, securityHeaders } from "./httpSecurity";

function mockResponse() {
  const headers: Record<string, string> = {};
  const res = {
    set: vi.fn((name: string, value: string) => {
      headers[name] = value;
      return res;
    }),
    status: vi.fn(() => res),
    json: vi.fn(() => res),
    end: vi.fn(() => res),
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

  it("allows only the configured exact HTTPS origin for VLESS CORS", () => {
    const cors = createVlessCors({ origin: "https://dashboard.example/" });
    const req = { method: "GET", headers: { origin: "https://dashboard.example" } } as Request;
    const { res, headers } = mockResponse();
    const next = vi.fn() as NextFunction;
    cors(req, res, next);
    expect(headers["Access-Control-Allow-Origin"]).toBe("https://dashboard.example");
    expect(headers.Vary).toBe("Origin");
    expect(next).toHaveBeenCalledOnce();

    const rejected = mockResponse();
    cors({ method: "GET", headers: { origin: "https://attacker.example" } } as Request, rejected.res, vi.fn() as NextFunction);
    expect(rejected.headers["Access-Control-Allow-Origin"]).toBeUndefined();
  });

  it("handles VLESS CORS preflight without opening other routes", () => {
    const cors = createVlessCors({ origin: "https://dashboard.example" });
    const { res, headers } = mockResponse();
    const end = vi.fn();
    res.end = end;
    cors({ method: "OPTIONS", headers: { origin: "https://dashboard.example" } } as Request, res, vi.fn() as NextFunction);
    expect(res.status).toHaveBeenCalledWith(204);
    expect(end).toHaveBeenCalledOnce();
    expect(headers["Access-Control-Allow-Methods"]).toBe("GET, OPTIONS");
    expect(() => normalizeVlessCorsOrigin("http://dashboard.example")).toThrow("HTTPS");
    expect(() => normalizeVlessCorsOrigin("https://dashboard.example/path")).toThrow("path");
  });

  it("rejects cross-origin admin mutations and missing browser origins", () => {
    const crossOrigin = mockResponse();
    const next = vi.fn() as NextFunction;
    adminRequestSecurity({
      method: "POST",
      headers: { origin: "https://attacker.example", host: "vpn.example" },
    } as Request, crossOrigin.res, next);
    expect(crossOrigin.res.status).toHaveBeenCalledWith(403);
    expect(next).not.toHaveBeenCalled();

    const missingOrigin = mockResponse();
    adminRequestSecurity({ method: "POST", headers: { host: "vpn.example" } } as Request, missingOrigin.res, next);
    expect(missingOrigin.res.status).toHaveBeenCalledWith(403);

    const bearer = mockResponse();
    adminRequestSecurity({
      method: "POST",
      headers: { host: "vpn.example", authorization: "Bearer offline-token" },
    } as Request, bearer.res, next);
    expect(next).toHaveBeenCalledTimes(1);
  });
});
