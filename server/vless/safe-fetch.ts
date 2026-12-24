import { lookup } from "node:dns/promises";
import { isIP } from "node:net";
import { request as httpsRequest } from "node:https";
import { Readable } from "node:stream";
import { isPublicIpAddress } from "./geo";

export type SafeHttpsRequest = (url: URL, address: string, signal: AbortSignal) => Promise<Response>;

export type SafeHttpsOptions = {
  resolveAddresses?: (hostname: string) => Promise<string[]>;
  requestImpl?: SafeHttpsRequest;
  initialAddresses?: readonly string[];
  maxRedirects?: number;
  timeoutMs?: number;
};

const REDIRECT_STATUSES = new Set([301, 302, 303, 307, 308]);

function stripHostBrackets(hostname: string): string {
  return hostname.startsWith("[") && hostname.endsWith("]") ? hostname.slice(1, -1) : hostname;
}

function validateHttpsUrl(url: URL): string {
  if (url.protocol !== "https:" || url.username || url.password || url.hash) {
    throw new Error("Safe HTTPS URL must use HTTPS without credentials or fragments");
  }
  const hostname = stripHostBrackets(url.hostname);
  if (!hostname || (isIP(hostname) !== 0 && !isPublicIpAddress(hostname))) {
    throw new Error("Safe HTTPS URL has an invalid or non-public host");
  }
  return hostname;
}

async function defaultResolveAddresses(hostname: string): Promise<string[]> {
  if (isIP(hostname) !== 0) return [hostname];
  const addresses = await lookup(hostname, { all: true, verbatim: true });
  return addresses.map((entry) => entry.address);
}

function requestWithPinnedAddress(url: URL, address: string, signal: AbortSignal): Promise<Response> {
  return new Promise((resolve, reject) => {
    const hostname = stripHostBrackets(url.hostname);
    const request = httpsRequest(url, {
      method: "GET",
      headers: { accept: "text/plain, application/json", host: url.host },
      servername: isIP(hostname) === 0 ? hostname : undefined,
      lookup: (_hostname, _options, callback) => callback(null, address, isIP(address)),
      signal,
    }, (response) => {
      const headers = new Headers();
      for (const [name, value] of Object.entries(response.headers)) {
        if (Array.isArray(value)) {
          for (const item of value) headers.append(name, item);
        } else if (value !== undefined) {
          headers.set(name, value);
        }
      }
      const status = response.statusCode ?? 500;
      const body = status === 204 || status === 205 || status === 304
        ? null
        : Readable.toWeb(response) as unknown as ReadableStream<Uint8Array>;
      resolve(new Response(body, { status, headers }));
    });
    request.once("error", reject);
    request.end();
  });
}

export async function fetchSafeHttps(input: string | URL, options: SafeHttpsOptions = {}): Promise<Response> {
  const resolveAddresses = options.resolveAddresses ?? defaultResolveAddresses;
  const requestImpl = options.requestImpl ?? requestWithPinnedAddress;
  const maxRedirects = Math.max(0, Math.floor(options.maxRedirects ?? 3));
  const timeoutMs = Math.max(1, Math.floor(options.timeoutMs ?? 15_000));
  const controller = new AbortController();
  let current = new URL(input);

  const run = async (): Promise<Response> => {
    for (let redirectCount = 0; ; redirectCount += 1) {
      const hostname = validateHttpsUrl(current);
      const addresses = redirectCount === 0 && options.initialAddresses
        ? [...options.initialAddresses]
        : Array.from(new Set(await resolveAddresses(hostname)));
      if (addresses.length === 0 || addresses.some((address) => !isPublicIpAddress(address))) {
        throw new Error("Safe HTTPS host resolved to a private or non-public IP address");
      }

      const response = await requestImpl(current, addresses[0], controller.signal);
      if (!REDIRECT_STATUSES.has(response.status)) return response;

      const location = response.headers.get("location");
      await response.body?.cancel().catch(() => undefined);
      if (redirectCount >= maxRedirects) throw new Error("Safe HTTPS redirect limit exceeded");
      if (!location) throw new Error("Safe HTTPS redirect is missing Location");
      current = new URL(location, current);
    }
  };

  let timer: NodeJS.Timeout | undefined;
  const timeout = new Promise<never>((_resolve, reject) => {
    timer = setTimeout(() => {
      controller.abort();
      reject(new Error("Safe HTTPS request timed out"));
    }, timeoutMs);
  });
  try {
    return await Promise.race([run(), timeout]);
  } finally {
    if (timer) clearTimeout(timer);
  }
}
