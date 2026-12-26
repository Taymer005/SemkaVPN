import { createHash } from "node:crypto";
import { parseVlessPayload, vlessNodeKey } from "./ingest";
import type { VlessNode } from "./link";
import {
  createEmptyVlessRegistryState,
  isValidVlessRegistryPermission,
  isValidVlessRegistryState,
  type RegisteredVlessServer,
  type VlessRegistryState,
} from "./registry-store";

const MAX_NODES = 100;

export type OperatorNodeList = { state: VlessRegistryState; rejected: string[] };

/** True for the short format: {"nodes":[{link, operator, consentUrl, ...}]}. */
export function isOperatorNodeList(value: unknown): value is { nodes: unknown[] } {
  return Boolean(value) && typeof value === "object" && Array.isArray((value as { nodes?: unknown }).nodes);
}

function toRecord(entry: unknown, now: string): RegisteredVlessServer {
  if (!entry || typeof entry !== "object") throw new Error("entry must be an object");
  const { link, operator, consentUrl, kind = "volunteer", permissionGranted, publicAccessGranted, activeCheckGranted } =
    entry as Record<string, unknown>;
  if (permissionGranted !== true || publicAccessGranted !== true || activeCheckGranted !== true) {
    throw new Error("permissionGranted, publicAccessGranted and activeCheckGranted must all be true");
  }
  if (typeof link !== "string" || !link.startsWith("vless://")) throw new Error("link must be a vless:// URI");
  if (typeof operator !== "string" || operator.trim().length < 3 || operator.length > 60) throw new Error("operator must be 3-60 characters");
  if (kind !== "own" && kind !== "volunteer") throw new Error("kind must be own or volunteer");

  const permission = {
    permissionGranted: true as const,
    publicAccessGranted: true as const,
    activeCheckGranted: true,
    rightsEvidenceUrl: consentUrl as string,
    publicAccessEvidenceUrl: consentUrl as string,
    activeCheckEvidenceUrl: consentUrl as string,
    attribution: operator.trim(),
  };
  if (!isValidVlessRegistryPermission(permission)) throw new Error("consentUrl must be a public HTTPS URL");
  if (permission.rightsEvidenceUrl.includes("ISSUE_NUMBER")) throw new Error("replace ISSUE_NUMBER in consentUrl with the real consent issue");

  const parsed = parseVlessPayload(link.trim(), {
    id: "operator",
    url: permission.rightsEvidenceUrl,
    permissionGranted: true,
    publicAccessGranted: true,
    allowedProtocols: ["vless"],
    requireTlsOrReality: true,
  });
  if (parsed.nodes.length !== 1) throw new Error(parsed.rejected[0]?.reason ?? "link must contain exactly one VLESS server");

  const { sourceId: _sourceId, verified: _verified, country: _country, ...node } = parsed.nodes[0];
  const id = createHash("sha256").update(vlessNodeKey(node)).digest("hex").slice(0, 32);
  const fragment = link.includes("#") ? node.label.replace(/[\u0000-\u001f\u007f]/g, "").trim() : "";
  const label = (fragment || `Server by ${operator.trim()}`).slice(0, 80);
  const registered: VlessNode = { ...node, id: `registry-${id}`, label, healthy: false };

  return {
    id,
    label,
    kind,
    // JSON round trip drops the optional fields the link did not set.
    node: JSON.parse(JSON.stringify(registered)) as VlessNode,
    permission,
    deniedRegions: ["RU", "BY"],
    country: null,
    status: "pending",
    createdAt: now,
    updatedAt: now,
    lastCheckedAt: null,
    lastSuccessfulCheckAt: null,
    latencyMs: null,
    checkCount: 0,
    successfulCheckCount: 0,
    consecutiveFailures: 0,
  };
}

/**
 * Turns operator-submitted links into registry records. A broken entry is
 * reported and skipped so that it cannot take the other servers offline.
 * Rejection messages never include the link itself.
 */
export function buildRegistryFromOperatorNodes(entries: readonly unknown[], now = new Date()): OperatorNodeList {
  if (entries.length > MAX_NODES) throw new Error(`At most ${MAX_NODES} operator nodes are supported`);
  const state = createEmptyVlessRegistryState();
  const rejected: string[] = [];
  const seen = new Set<string>();
  entries.forEach((entry, index) => {
    try {
      const record = toRecord(entry, now.toISOString());
      if (seen.has(record.id)) throw new Error("duplicate server");
      seen.add(record.id);
      state.servers.push(record);
    } catch (error) {
      rejected.push(`node ${index + 1}: ${error instanceof Error ? error.message : "invalid entry"}`);
    }
  });
  if (!isValidVlessRegistryState(state)) throw new Error("Operator nodes produced an invalid registry state");
  return { state, rejected };
}
