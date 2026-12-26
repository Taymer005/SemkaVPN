import { isIP, Socket } from "node:net";
import { resolveHostAddresses } from "./dns";
import { isPublicIpAddress } from "./geo";

/** Cheap first filter: a server that does not accept a TCP connection is not worth an Xray run. */
export async function tcpReachable(
  node: { address: string; port: number },
  timeoutMs = 3_000,
  resolve: (host: string) => Promise<string[]> = resolveHostAddresses,
): Promise<boolean> {
  try {
    const host = node.address.replace(/^\[|\]$/g, "");
    const addresses = isIP(host) ? [host] : await resolve(host);
    // Never connect to private or reserved addresses taken from a third-party list.
    if (addresses.length === 0 || addresses.some((address) => !isPublicIpAddress(address))) return false;
    return await new Promise<boolean>((done) => {
      const socket = new Socket();
      const finish = (open: boolean) => { socket.destroy(); done(open); };
      socket.setTimeout(timeoutMs, () => finish(false));
      socket.once("connect", () => finish(true));
      socket.once("error", () => finish(false));
      socket.connect(node.port, addresses[0]);
    });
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

/** Stable recheck hint when published IPs differ from source hostnames after DNS pinning. */
export function endpointPreferenceKey(node: { uuid: string; port: number }): string {
  return `${node.uuid.toLowerCase()}@*:${node.port}`;
}
