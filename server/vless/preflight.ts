import { isIP, Socket } from "node:net";
import { resolveHostAddresses } from "./dns";
import { isPublicIpAddress } from "./geo";

type TcpAddressConnector = (address: string, port: number, timeoutMs: number, signal?: AbortSignal) => Promise<boolean>;

const MAX_PREFLIGHT_ADDRESSES = 8;

function connectTcpAddress(address: string, port: number, timeoutMs: number, signal?: AbortSignal): Promise<boolean> {
  return new Promise<boolean>((resolve) => {
    const socket = new Socket();
    let settled = false;
    const finish = (connected: boolean) => {
      if (settled) return;
      settled = true;
      signal?.removeEventListener("abort", onAbort);
      socket.destroy();
      resolve(connected);
    };
    socket.setTimeout(timeoutMs, () => finish(false));
    socket.once("connect", () => finish(true));
    socket.once("error", () => finish(false));
    const onAbort = () => finish(false);
    signal?.addEventListener("abort", onAbort, { once: true });
    if (signal?.aborted) {
      finish(false);
      return;
    }
    try {
      socket.connect(port, address);
    } catch {
      finish(false);
    }
  });
}

/** Try up to eight public DNS answers concurrently; one reachable address is enough. */
export async function connectToAnyTcpAddress(
  addresses: readonly string[],
  port: number,
  timeoutMs = 3_000,
  connect: TcpAddressConnector = connectTcpAddress,
): Promise<string | false> {
  if (addresses.length === 0 || addresses.some((address) => !isPublicIpAddress(address))) return false;
  const controller = new AbortController();
  const attempts = addresses.slice(0, MAX_PREFLIGHT_ADDRESSES).map(async (address) => {
    if (await connect(address, port, timeoutMs, controller.signal)) return address;
    throw new Error("TCP connection failed");
  });
  try {
    const reachableAddress = await Promise.any(attempts);
    // Close all losing sockets as soon as the first public address succeeds.
    controller.abort();
    return reachableAddress;
  } catch {
    controller.abort();
    return false;
  }
}

/** Cheap first filter: a server that does not accept a TCP connection is not worth an Xray run. */
export async function tcpReachable(
  node: { address: string; port: number },
  timeoutMs = 3_000,
  resolve: (host: string) => Promise<string[]> = resolveHostAddresses,
  connect: typeof connectToAnyTcpAddress = connectToAnyTcpAddress,
): Promise<string | false> {
  try {
    const host = node.address.replace(/^\[|\]$/g, "");
    const addresses = Array.from(new Set(isIP(host) ? [host] : await resolve(host)));
    // Never connect to private or reserved addresses taken from a third-party list.
    if (addresses.length === 0 || addresses.some((address) => !isPublicIpAddress(address))) return false;
    return await connect(addresses, node.port, timeoutMs);
  } catch {
    return false;
  }
}

/** Walks candidates in order, in batches, until enough reachable ones are found. */
export async function takeReachable<T>(
  candidates: readonly T[],
  limit: number,
  reachable: (candidate: T) => Promise<boolean>,
  { concurrency = 150, maxAttempts = 6_000 } = {},
): Promise<T[]> {
  const found: T[] = [];
  const end = Math.min(candidates.length, maxAttempts);
  for (let start = 0; start < end && found.length < limit; start += concurrency) {
    const batch = candidates.slice(start, Math.min(end, start + concurrency));
    const open = await Promise.all(batch.map(reachable));
    batch.forEach((candidate, index) => { if (open[index]) found.push(candidate); });
  }
  return found.slice(0, limit);
}

/** Identity used to recognise a server that was published by the previous run. */
export function endpointKey(node: { uuid: string; address: string; port: number }): string {
  return `${node.uuid}@${node.address.replace(/^\[|\]$/g, "").toLowerCase()}:${node.port}`;
}

/** Stable recheck hint that ignores the pinned endpoint IP but retains VLESS session identity. */
export function endpointPreferenceKey(node: {
  uuid: string;
  port: number;
  network?: string;
  security?: string;
  tlsServerName?: string;
  wsHost?: string;
  path?: string;
  serviceName?: string;
  publicKey?: string;
  shortId?: string;
  spiderX?: string;
  fingerprint?: string;
  alpn?: string | readonly string[];
  flow?: string;
}): string {
  const network = node.network ?? "tcp";
  const security = node.security ?? "none";
  const host = node.wsHost ?? (network === "ws" ? node.tlsServerName : undefined);
  const fingerprint = node.fingerprint ?? (security === "tls" || security === "reality" ? "chrome" : "");
  const alpn = Array.isArray(node.alpn) ? node.alpn.join(",") : node.alpn ?? "";
  return JSON.stringify([
    node.uuid.toLowerCase(),
    node.port,
    network,
    security,
    node.tlsServerName?.toLowerCase() ?? "",
    host?.toLowerCase() ?? "",
    node.path ?? "",
    node.serviceName ?? "",
    node.publicKey ?? "",
    node.shortId ?? "",
    node.spiderX ?? "",
    fingerprint,
    alpn,
    node.flow ?? "",
  ]);
}
