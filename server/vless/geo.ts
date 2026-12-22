import { lookup } from "node:dns/promises";
import { isIP } from "node:net";

export type GeoLookupOptions = {
  fetchImpl?: typeof fetch;
  resolveAddresses?: (host: string) => Promise<string[]>;
  timeoutMs?: number;
};

function isPublicIpv4(address: string): boolean {
  const parts = address.split(".").map(Number);
  if (parts.length !== 4 || parts.some((part) => !Number.isInteger(part) || part < 0 || part > 255)) return false;
  const [a, b, c] = parts;
  if (a === 0 || a === 10 || a === 127 || a >= 224) return false;
  if (a === 100 && b >= 64 && b <= 127) return false;
  if (a === 169 && b === 254) return false;
  if (a === 172 && b >= 16 && b <= 31) return false;
  if (a === 192 && (b === 0 || (b === 88 && c === 99) || (b === 168) || (b === 0 && c === 2))) return false;
  if (a === 192 && b === 0 && c === 2) return false;
  if (a === 198 && (b === 18 || b === 19 || (b === 51 && c === 100))) return false;
  if (a === 203 && b === 0 && c === 113) return false;
  return true;
}

export function isPublicIpAddress(address: string): boolean {
  const value = address.replace(/^\[|\]$/g, "").split("%")[0].toLowerCase();
  const family = isIP(value);
  if (family === 4) return isPublicIpv4(value);
  if (family !== 6) return false;
  if (value.startsWith("::") || value.startsWith("fc") || value.startsWith("fd") || value.startsWith("fe8") || value.startsWith("fe9") || value.startsWith("fea") || value.startsWith("feb") || value.startsWith("ff")) return false;
  if (value.startsWith("2001:db8:") || value.startsWith("2001:0:") || value.startsWith("2001:10:")) return false;
  return value.startsWith("2") || value.startsWith("3");
}

async function resolveHostAddresses(host: string): Promise<string[]> {
  const result = await lookup(host, { all: true, verbatim: true });
  return result.map((entry) => entry.address);
}

const COUNTRY_CACHE_TTL_MS = 24 * 60 * 60 * 1_000;
const COUNTRY_CACHE_MAX_ENTRIES = 5_000;
const countryCache = new Map<string, { country: string; expiresAt: number }>();
let nextGeoRequestAt = 0;

async function countryForIp(ip: string, fetchImpl: typeof fetch, timeoutMs: number): Promise<string> {
  const cached = countryCache.get(ip);
  if (cached && cached.expiresAt > Date.now()) return cached.country;

  // The no-key public endpoint is deliberately queried serially at a conservative rate.
  const waitMs = Math.max(0, nextGeoRequestAt - Date.now());
  if (waitMs > 0) await new Promise((resolve) => setTimeout(resolve, waitMs));
  nextGeoRequestAt = Date.now() + 1_100;

  const url = "https://ipwho.is/" + encodeURIComponent(ip) + "?fields=success,country_code";
  const response = await fetchImpl(url, {
    headers: { accept: "application/json" },
    signal: AbortSignal.timeout(timeoutMs),
  });
  if (!response.ok) throw new Error("Geolocation service returned HTTP " + response.status);
  const payload = (await response.json()) as { success?: boolean; country_code?: string };
  const countryCode = payload.country_code?.toUpperCase();
  if (payload.success !== true || !countryCode || !/^[A-Z]{2}$/.test(countryCode)) {
    throw new Error("Geolocation could not be verified");
  }
  countryCache.set(ip, { country: countryCode, expiresAt: Date.now() + COUNTRY_CACHE_TTL_MS });
  if (countryCache.size > COUNTRY_CACHE_MAX_ENTRIES) {
    const oldest = countryCache.keys().next().value;
    if (oldest) countryCache.delete(oldest);
  }
  return countryCode;
}

/**
 * Resolves the endpoint and determines its country from public IP geolocation.
 * URI query parameters such as ?country=DE are deliberately ignored.
 * Any private, reserved, unresolved, or geographically ambiguous address fails closed.
 */
export async function geolocateVlessHost(host: string, options: GeoLookupOptions = {}): Promise<string> {
  const normalizedHost = host.replace(/^\[|\]$/g, "").trim();
  if (!normalizedHost) throw new Error("VLESS host is empty");
  const addresses = isIP(normalizedHost)
    ? [normalizedHost]
    : await (options.resolveAddresses ?? resolveHostAddresses)(normalizedHost);
  const uniqueAddresses = Array.from(new Set(addresses));
  if (uniqueAddresses.length === 0) throw new Error("VLESS host did not resolve");
  if (uniqueAddresses.some((address) => !isPublicIpAddress(address))) {
    throw new Error("VLESS host resolved to a private or non-public IP address");
  }

  const fetchImpl = options.fetchImpl ?? fetch;
  const timeoutMs = Math.max(1_000, options.timeoutMs ?? 5_000);
  const countries: string[] = [];
  for (const address of uniqueAddresses) {
    countries.push(await countryForIp(address, fetchImpl, timeoutMs));
  }
  const uniqueCountries = Array.from(new Set(countries));
  if (uniqueCountries.length !== 1) throw new Error("VLESS host resolves to multiple countries");
  return uniqueCountries[0];
}
