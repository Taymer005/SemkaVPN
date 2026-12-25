import { lookup } from "node:dns/promises";
import { isIP } from "node:net";

export async function resolveHostAddresses(hostname: string, timeoutMs = 5_000): Promise<string[]> {
  const normalized = hostname.startsWith("[") && hostname.endsWith("]") ? hostname.slice(1, -1) : hostname;
  if (isIP(normalized) !== 0) return [normalized];
  let timer: NodeJS.Timeout | undefined;
  try {
    const result = await Promise.race([
      lookup(normalized, { all: true, verbatim: true }),
      new Promise<never>((_resolve, reject) => {
        timer = setTimeout(() => reject(new Error("DNS lookup timed out")), Math.max(1, Math.floor(timeoutMs)));
      }),
    ]);
    return result.map((entry) => entry.address);
  } finally {
    if (timer) clearTimeout(timer);
  }
}
