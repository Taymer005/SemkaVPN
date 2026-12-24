import { isIP } from "node:net";
import { resolveHostAddresses } from "./dns";
import { readLimitedResponseText } from "./response";

export type GeoLookupOptions = {
  fetchImpl?: typeof fetch;
  resolveAddresses?: (host: string) => Promise<string[]>;
  timeoutMs?: number;
};

export type GeolocatedVlessEndpoint = {
  address: string;
  country: string;
};

function isPublicIpv4(address: string): boolean {
  const parts = address.split(".").map(Number);
  if (parts.length !== 4 || parts.some((part) => !Number.isInteger(part) || part < 0 || part > 255)) return false;
  const [a, b, c] = parts;
  if (a === 0 || a === 10 || a === 127 || a >= 224) return false;
  if (a === 100 && b >= 64 && b <= 127) return false;
  if (a === 169 && b === 254) return false;
  if (a === 172 && b >= 16 && b <= 31) return false;
  if (a === 192 && b === 0) return false;
  if (a === 192 && b === 168) return false;
  if (a === 198 && (b === 18 || b === 19 || (b === 51 && c === 100))) return false;
  if (a === 203 && b === 0 && c === 113) return false;
  return true;
}

function canonicalIpv6(address: string): string | null {
  try {
    const hostname = new URL(`http://[${address}]/`).hostname;
    return hostname.startsWith("[") && hostname.endsWith("]") ? hostname.slice(1, -1) : hostname;
  } catch {
    return null;
  }
}

export function isPublicIpAddress(address: string): boolean {
  const value = address.replace(/^\[|\]$/g, "").split("%")[0].toLowerCase();
  const family = isIP(value);
  if (family === 4) return isPublicIpv4(value);
  if (family !== 6) return false;
  const canonical = canonicalIpv6(value);
  if (!canonical) return false;
  const [first = "", second = "0"] = canonical.split(":");
  const firstHex = Number.parseInt(first, 16);
  const secondHex = Number.parseInt(second || "0", 16);
  if (!Number.isFinite(firstHex) || firstHex < 0x2000 || firstHex > 0x3fff) return false;
  if (firstHex === 0x2001 && (secondHex <= 0x01ff || secondHex === 0x0db8)) return false;
  if (firstHex === 0x2002 || firstHex === 0x3fff) return false;
  return true;
}

const MAX_GEO_RESPONSE_BYTES = 16_384;
const COUNTRY_CACHE_TTL_MS = 24 * 60 * 60 * 1_000;
const COUNTRY_CACHE_MAX_ENTRIES = 5_000;
const countryCache = new Map<string, { country: string; expiresAt: number }>();
let nextGeoRequestAt = 0;

async function countryForIp(ip: string, fetchImpl: typeof fetch, timeoutMs: number): Promise<string> {
  const cached = countryCache.get(ip);
  if (cached && cached.expiresAt > Date.now()) return cached.country;

  // Serialize uncached requests to avoid bursts against the no-key GeoIP endpoint.
  const waitMs = Math.max(0, nextGeoRequestAt - Date.now());
  if (waitMs > 0) await new Promise((resolve) => setTimeout(resolve, waitMs));
  nextGeoRequestAt = Date.now() + 1_100;

  const url = "https://ipwho.is/" + encodeURIComponent(ip) + "?fields=success,country_code";
  const response = await fetchImpl(url, {
    headers: { accept: "application/json" },
    signal: AbortSignal.timeout(timeoutMs),
  });
  if (!response.ok) throw new Error("Geolocation service returned HTTP " + response.status);
  const text = await readLimitedResponseText(response, MAX_GEO_RESPONSE_BYTES);
  if (text === null) throw new Error("Geolocation service response is too large");
  const payload = JSON.parse(text) as { success?: boolean; country_code?: string };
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
 * Resolves a VLESS endpoint, rejects private/reserved or geographically ambiguous
 * answers, and returns a concrete public IP. Callers must use this returned IP
 * for the actual Xray connection to prevent DNS rebinding between lookup and probe.
 */
export async function geolocateVlessEndpoint(
  host: string,
  options: GeoLookupOptions = {},
): Promise<GeolocatedVlessEndpoint> {
  const normalizedHost = host.replace(/^\[|\]$/g, "").trim();
  if (!normalizedHost) throw new Error("VLESS host is empty");
  const addresses = isIP(normalizedHost)
    ? [normalizedHost]
    : await (options.resolveAddresses ?? resolveHostAddresses)(normalizedHost);
  const uniqueAddresses = Array.from(new Set(addresses.map((address) => address.replace(/^\[|\]$/g, "").split("%")[0])));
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

  // Prefer IPv4 for broader client compatibility while pinning the verified address.
  const selectedAddress = uniqueAddresses.find((address) => isIP(address) === 4) ?? uniqueAddresses[0];
  return { address: selectedAddress, country: uniqueCountries[0] };
}

/** Backward-compatible country-only helper for callers that do not open a connection. */
export async function geolocateVlessHost(host: string, options: GeoLookupOptions = {}): Promise<string> {
  return (await geolocateVlessEndpoint(host, options)).country;
}
