import type { NextFunction, Request, Response } from "express";

export function securityHeaders(_req: Request, res: Response, next: NextFunction): void {
  res.set("X-Content-Type-Options", "nosniff");
  res.set("Referrer-Policy", "no-referrer");
  res.set("X-Frame-Options", "DENY");
  next();
}

export function requestLogger(req: Request, res: Response, next: NextFunction): void {
  const started = process.hrtime.bigint();
  res.on("finish", () => {
    if (!req.path.startsWith("/api/") && req.path !== "/sub/auto") return;
    const durationMs = Number(process.hrtime.bigint() - started) / 1e6;
    console.log(JSON.stringify({
      event: "http_request",
      method: req.method,
      path: req.path,
      status: res.statusCode,
      durationMs: Math.round(durationMs * 100) / 100,
    }));
  });
  next();
}

type RateLimitOptions = {
  windowMs?: number;
  maxRequests?: number;
  maxEntries?: number;
  now?: () => number;
};

export function createVlessRateLimit(options: RateLimitOptions = {}) {
  const windowMs = options.windowMs ?? 60_000;
  const maxRequests = options.maxRequests ?? 120;
  const maxEntries = options.maxEntries ?? 10_000;
  const now = options.now ?? Date.now;
  const buckets = new Map<string, { count: number; resetAt: number }>();

  return function vlessRateLimit(req: Request, res: Response, next: NextFunction): void {
    const timestamp = now();
    if (buckets.size >= maxEntries) {
      for (const [key, bucket] of buckets) {
        if (bucket.resetAt <= timestamp) buckets.delete(key);
      }
      if (buckets.size >= maxEntries) {
        const oldest = buckets.keys().next().value;
        if (oldest) buckets.delete(oldest);
      }
    }

    const key = `${req.ip ?? "unknown"}:${req.path}`;
    let bucket = buckets.get(key);
    if (!bucket || bucket.resetAt <= timestamp) {
      bucket = { count: 0, resetAt: timestamp + windowMs };
      buckets.set(key, bucket);
    }
    bucket.count += 1;

    const remaining = Math.max(0, maxRequests - bucket.count);
    const resetSeconds = Math.max(0, Math.ceil((bucket.resetAt - timestamp) / 1000));
    res.set("RateLimit-Limit", String(maxRequests));
    res.set("RateLimit-Remaining", String(remaining));
    res.set("RateLimit-Reset", String(resetSeconds));
    if (bucket.count > maxRequests) {
      res.set("Retry-After", String(resetSeconds));
      res.status(429).json({ error: "Rate limit exceeded" });
      return;
    }
    next();
  };
}

export const vlessRateLimit = createVlessRateLimit();

export function normalizeVlessCorsOrigin(value: string): string {
  let parsed: URL;
  try {
    parsed = new URL(value);
  } catch {
    throw new Error("SEMKAVPN_CORS_ORIGIN must be a valid HTTPS origin");
  }
  if (parsed.protocol !== "https:" || parsed.username || parsed.password || parsed.pathname !== "/" || parsed.search || parsed.hash) {
    throw new Error("SEMKAVPN_CORS_ORIGIN must be an HTTPS origin without a path, credentials, query, or fragment");
  }
  return parsed.origin;
}

export function adminRequestSecurity(req: Request, res: Response, next: NextFunction): void {
  const origin = req.headers.origin;
  const hasBearer = typeof req.headers.authorization === "string" && req.headers.authorization.startsWith("Bearer ");
  if (origin) {
    try {
      if (!req.headers.host || new URL(origin).host !== req.headers.host) {
        res.status(403).json({ error: "Cross-origin admin request rejected" });
        return;
      }
    } catch {
      res.status(403).json({ error: "Invalid admin request origin" });
      return;
    }
  } else if (req.method !== "GET" && req.method !== "HEAD" && !hasBearer) {
    res.status(403).json({ error: "Admin mutation origin is required" });
    return;
  }
  next();
}

export function createVlessCors(options: { origin?: string } = {}) {
  const allowedOrigin = options.origin?.trim() ? normalizeVlessCorsOrigin(options.origin) : null;
  return function vlessCors(req: Request, res: Response, next: NextFunction): void {
    if (!allowedOrigin) {
      next();
      return;
    }
    res.set("Vary", "Origin");
    const origin = req.headers.origin;
    if (req.method === "OPTIONS") {
      if (origin !== allowedOrigin) {
        res.status(403).json({ error: "Origin is not allowed" });
        return;
      }
      res.set("Access-Control-Allow-Origin", allowedOrigin);
      res.set("Access-Control-Allow-Methods", "GET, OPTIONS");
      res.set("Access-Control-Allow-Headers", "Accept");
      res.status(204).end();
      return;
    }
    if (!origin || origin === allowedOrigin) res.set("Access-Control-Allow-Origin", allowedOrigin);
    next();
  };
}
