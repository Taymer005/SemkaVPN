import { randomUUID } from "node:crypto";
import { mkdir, readFile, rename, rm, writeFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { buildSubscription, validateVlessNode, type VlessNode } from "./link";
import { compareByPerformance } from "./ranking";
import { MINIMUM_VLESS_VERIFICATION_RATE, type VlessPoolSnapshot } from "./refresh";

export type VlessPoolStore = {
  load: () => Promise<VlessPoolSnapshot | null>;
  save: (snapshot: VlessPoolSnapshot) => Promise<void>;
};

type StoredVlessNode = VlessPoolSnapshot["servers"][number];

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

function isRegisteredDiagnostic(value: unknown): boolean {
  if (!isRecord(value) || typeof value.serverId !== "string" || !value.serverId) return false;
  if (value.state !== "pending" && value.state !== "verified" && value.state !== "unverified" && value.state !== "failed" && value.state !== "disabled") return false;
  if (value.reasonCode !== null && (typeof value.reasonCode !== "string" || !/^[a-z][a-z0-9_]{0,63}$/.test(value.reasonCode))) return false;
  if (value.lastCheckedAt !== null && (typeof value.lastCheckedAt !== "string" || !Number.isFinite(Date.parse(value.lastCheckedAt)))) return false;
  if (value.latencyMs !== null && (typeof value.latencyMs !== "number" || !Number.isFinite(value.latencyMs) || value.latencyMs < 0)) return false;
  return value.country === null || (typeof value.country === "string" && /^[A-Z]{2}$/.test(value.country));
}

function isVerifiedNode(value: unknown): value is StoredVlessNode {
  if (!isRecord(value)) return false;
  if (value.verified !== true || value.healthy !== true) return false;
  if (typeof value.country !== "string" || !/^[A-Z]{2}$/.test(value.country) || value.country === "RU" || value.country === "BY") return false;
  if (typeof value.latencyMs !== "number" || !Number.isFinite(value.latencyMs) || value.latencyMs < 0) return false;
  if (value.speedKbps !== undefined && (typeof value.speedKbps !== "number" || !Number.isFinite(value.speedKbps) || value.speedKbps <= 0)) return false;
  if (typeof value.checkedAt !== "string" || !Number.isFinite(Date.parse(value.checkedAt))) return false;
  return validateVlessNode(value as unknown as VlessNode).length === 0;
}

export function isValidVlessPoolSnapshot(value: unknown): value is VlessPoolSnapshot {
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
  for (const key of ["linksFound", "parsedCount", "duplicateCount", "parseRejectedCount"] as const) {
    const count = value[key];
    if (count !== undefined && (typeof count !== "number" || !Number.isInteger(count) || count < 0)) return false;
  }
  if (value.parseRejectionReasons !== undefined) {
    if (!isRecord(value.parseRejectionReasons)) return false;
    let totalReasons = 0;
    for (const count of Object.values(value.parseRejectionReasons)) {
      if (typeof count !== "number" || !Number.isInteger(count) || count < 0) return false;
      totalReasons += count;
    }
    if (typeof value.duplicateCount === "number" && typeof value.parseRejectedCount === "number" &&
        totalReasons !== value.duplicateCount + value.parseRejectedCount) return false;
  }
  if (
    typeof value.linksFound === "number" &&
    typeof value.parsedCount === "number" &&
    typeof value.duplicateCount === "number" &&
    typeof value.parseRejectedCount === "number" &&
    value.linksFound !== value.parsedCount + value.duplicateCount + value.parseRejectedCount
  ) return false;
  for (const key of ["registeredServerCount", "registeredCandidateCount", "registeredVerifiedCount"] as const) {
    const count = value[key];
    if (count !== undefined && (typeof count !== "number" || !Number.isInteger(count) || count < 0)) return false;
  }
  if (value.rotationHour !== undefined &&
      (typeof value.rotationHour !== "string" || !Number.isFinite(Date.parse(value.rotationHour)))) return false;
  if (value.probeCandidateCount !== undefined &&
      (typeof value.probeCandidateCount !== "number" || !Number.isInteger(value.probeCandidateCount) || value.probeCandidateCount < 0)) return false;
  if (value.probePassedCount !== undefined &&
      (typeof value.probePassedCount !== "number" || !Number.isInteger(value.probePassedCount) || value.probePassedCount < 0)) return false;
  if (value.verificationRate !== undefined &&
      (typeof value.verificationRate !== "number" || !Number.isFinite(value.verificationRate) || value.verificationRate < 0 || value.verificationRate > 1)) return false;
  if (value.qualityGatePassed !== undefined && typeof value.qualityGatePassed !== "boolean") return false;
  if (value.verificationRate !== undefined && value.probeCandidateCount !== undefined) {
    const probeCandidateCount = value.probeCandidateCount;
    const verificationRate = value.verificationRate;
    const verifiedCount = value.verifiedCount;
    const probePassedCount = value.probePassedCount ?? verifiedCount;
    if (typeof probeCandidateCount !== "number" || typeof verificationRate !== "number" ||
        typeof verifiedCount !== "number" || typeof probePassedCount !== "number" || probePassedCount > probeCandidateCount) return false;
    const measuredRate = probeCandidateCount > 0 ? probePassedCount / probeCandidateCount : 0;
    if (Math.abs(verificationRate - measuredRate) > 0.000001) return false;
    if (value.qualityGatePassed === true &&
        (probeCandidateCount === 0 || probePassedCount === 0 || measuredRate <= MINIMUM_VLESS_VERIFICATION_RATE)) return false;
  }
  if (value.registeredDiagnostics !== undefined &&
      (!Array.isArray(value.registeredDiagnostics) || !value.registeredDiagnostics.every(isRegisteredDiagnostic))) return false;
  if (value.registeredServerCount !== undefined && value.registeredDiagnostics !== undefined &&
      value.registeredDiagnostics.length !== value.registeredServerCount) return false;

  const servers = value.servers;
  if (!servers.every(isVerifiedNode)) return false;
  const verifiedServers = servers as StoredVlessNode[];
  if (verifiedServers.length !== value.verifiedCount) return false;
  if (verifiedServers.length === 0) return value.fastest === null && value.subscription === "";
  const fastest = value.fastest;
  const first = verifiedServers[0];
  if (!isVerifiedNode(fastest) || fastest.id !== first.id ||
      fastest.latencyMs !== first.latencyMs || fastest.country !== first.country ||
      fastest.checkedAt !== first.checkedAt || fastest.sourceId !== first.sourceId ||
      buildSubscription([fastest]) !== buildSubscription([first])) return false;

  for (let index = 1; index < verifiedServers.length; index += 1) {
    const previous = verifiedServers[index - 1];
    const current = verifiedServers[index];
    if (compareByPerformance(previous, current) > 0) return false;
  }
  return value.subscription === buildSubscription(verifiedServers);
}

function parseStoredSnapshot(raw: string): VlessPoolSnapshot | null {
  const parsed: unknown = JSON.parse(raw);
  if (isRecord(parsed) && parsed.version === 1 && "snapshot" in parsed) {
    return isValidVlessPoolSnapshot(parsed.snapshot) ? parsed.snapshot : null;
  }
  return isValidVlessPoolSnapshot(parsed) ? parsed : null;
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
      if (!isValidVlessPoolSnapshot(snapshot)) throw new Error("Refusing to persist an invalid VLESS pool snapshot");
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
