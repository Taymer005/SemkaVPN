import { randomUUID } from "node:crypto";
import { mkdir, readFile, rename, rm, writeFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { validateVlessNode, type VlessNode } from "./link";
import type { VlessPoolSnapshot } from "./refresh";

export type VlessPoolStore = {
  load: () => Promise<VlessPoolSnapshot | null>;
  save: (snapshot: VlessPoolSnapshot) => Promise<void>;
};

type StoredVlessNode = VlessPoolSnapshot["servers"][number];

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

function isVerifiedNode(value: unknown): value is StoredVlessNode {
  if (!isRecord(value)) return false;
  if (value.verified !== true || value.healthy !== true) return false;
  if (typeof value.country !== "string" || !/^[A-Z]{2}$/.test(value.country) || value.country === "RU" || value.country === "BY") return false;
  if (typeof value.latencyMs !== "number" || !Number.isFinite(value.latencyMs) || value.latencyMs < 0) return false;
  if (typeof value.checkedAt !== "string" || !Number.isFinite(Date.parse(value.checkedAt))) return false;
  return validateVlessNode(value as unknown as VlessNode).length === 0;
}

function isValidSnapshot(value: unknown): value is VlessPoolSnapshot {
  if (!isRecord(value)) return false;
  if (typeof value.checkedAt !== "string" || !Number.isFinite(Date.parse(value.checkedAt))) return false;
  if (typeof value.durationMs !== "number" || !Number.isFinite(value.durationMs) || value.durationMs < 0) return false;
  if (!Array.isArray(value.sourceDiagnostics) || !Array.isArray(value.servers) || typeof value.subscription !== "string") return false;

  const countKeys = [
    "sourceCount",
    "enabledSourceCount",
    "fetchedSourceCount",
    "candidateCount",
    "deduplicatedCount",
    "geolocatedCount",
    "verifiedCount",
    "rejectedCount",
  ] as const;
  for (const key of countKeys) {
    const count = value[key];
    if (typeof count !== "number" || !Number.isInteger(count) || count < 0) return false;
  }

  const servers = value.servers;
  if (!servers.every(isVerifiedNode)) return false;
  const verifiedServers = servers as StoredVlessNode[];
  if (verifiedServers.length !== value.verifiedCount) return false;
  if (verifiedServers.length === 0) return value.fastest === null && value.subscription === "";
  if (!isVerifiedNode(value.fastest) || value.fastest.id !== verifiedServers[0].id) return false;

  const links = Buffer.from(value.subscription, "base64").toString("utf8").split(/\r?\n/).filter(Boolean);
  return links.length === verifiedServers.length && links.every((link) => link.startsWith("vless://"));
}

function parseStoredSnapshot(raw: string): VlessPoolSnapshot | null {
  const parsed: unknown = JSON.parse(raw);
  if (isRecord(parsed) && parsed.version === 1 && "snapshot" in parsed) {
    return isValidSnapshot(parsed.snapshot) ? parsed.snapshot : null;
  }
  return isValidSnapshot(parsed) ? parsed : null;
}

export function createVlessPoolStore(filePath: string): VlessPoolStore {
  const path = resolve(filePath);
  let writeQueue: Promise<void> = Promise.resolve();
  let lastSavedAt = Number.NEGATIVE_INFINITY;
  return {
    async load() {
      try {
        const raw = await readFile(path, "utf8");
        return parseStoredSnapshot(raw);
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code === "ENOENT") return null;
        console.warn("[SemkaVPN] Unable to restore VLESS pool state");
        return null;
      }
    },
    async save(snapshot) {
      if (!isValidSnapshot(snapshot)) throw new Error("Refusing to persist an invalid VLESS pool snapshot");
      const checkedAt = Date.parse(snapshot.checkedAt);
      const write = async () => {
        if (checkedAt < lastSavedAt) return;
        const directory = dirname(path);
        await mkdir(directory, { recursive: true, mode: 0o700 });
        const temporary = `${path}.${process.pid}.${randomUUID()}.tmp`;
        try {
          await writeFile(temporary, JSON.stringify({ version: 1, snapshot }), { encoding: "utf8", mode: 0o600 });
          await rename(temporary, path);
          lastSavedAt = checkedAt;
        } catch (error) {
          await rm(temporary, { force: true }).catch(() => undefined);
          throw error;
        }
      };
      const pending = writeQueue.then(write, write);
      writeQueue = pending.then(() => undefined, () => undefined);
      await pending;
    },
  };
}
