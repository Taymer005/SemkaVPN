import { isIP } from "node:net";
import { isValidVlessId, normalizeVlessAddress, type VlessNode } from "./link";

export type VlessSource = {
  id: string;
  url: string;
  permissionGranted: boolean;
  publicAccessGranted: boolean;
  /** Whether access is based on server-owner consent or on an explicitly published public share link. */
  publicAccessBasis?: "operator-consent" | "publisher-public-share";
  trustWarning?: string;
  rightsEvidenceUrl?: string;
  publicAccessEvidenceUrl?: string;
  attribution?: string;
  allowedProtocols: readonly ["vless"];
  allowedRegions?: readonly string[];
  deniedRegions?: readonly string[];
  minRefreshMinutes?: number;
  /** Reject VLESS configs without TLS or REALITY security. */
  requireTlsOrReality?: boolean;
};

export type ParsedVlessNode = VlessNode & {
  sourceId: string;
  country?: string;
  verified: false;
};

export type IngestResult = {
  nodes: ParsedVlessNode[];
  rejected: Array<{ sourceId: string; reason: string }>;
};

function decodeBase64IfNeeded(input: string): string {
  const trimmed = input.trim();
  if (!trimmed) return "";
  if (trimmed.includes("vless://") || trimmed.startsWith("{") || trimmed.startsWith("[")) return trimmed;
  const compact = trimmed.replace(/\s+/g, "");
  if (!/^[A-Za-z0-9+/=_-]+$/.test(compact) || compact.length < 8) return trimmed;
  try {
    const normalized = compact.replace(/-/g, "+").replace(/_/g, "/").padEnd(Math.ceil(compact.length / 4) * 4, "=");
    const decoded = Buffer.from(normalized, "base64").toString("utf8");
    return decoded.includes("vless://") || decoded.trim().startsWith("{") || decoded.trim().startsWith("[") ? decoded : trimmed;
  } catch {
    return trimmed;
  }
}

function requiredUuid(value: string | null): string {
  if (!value || !isValidVlessId(value)) throw new Error("Invalid VLESS user ID");
  return value;
}

function integerPort(value: string | null): number {
  const port = Number(value ?? "");
  if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error("Invalid VLESS port");
  return port;
}

function asString(value: unknown): string | undefined {
  return typeof value === "string" && value.length > 0 ? value : undefined;
}

function fromVlessUri(uri: string, source: VlessSource, index: number): ParsedVlessNode {
  const sourceId = source.id;
  const parsed = new URL(uri.trim());
  if (parsed.protocol !== "vless:") throw new Error("Unsupported protocol");
  const uuid = requiredUuid(decodeURIComponent(parsed.username));
  const address = normalizeVlessAddress(parsed.hostname);
  if (!address) throw new Error("VLESS address is missing");
  // Newer Xray releases and panels call the plain TCP transport "raw".
  const transport = parsed.searchParams.get("type") ?? "tcp";
  const network = (transport === "raw" ? "tcp" : transport) as VlessNode["network"];
  if (!["tcp", "ws", "grpc"].includes(network)) throw new Error(`Unsupported VLESS transport: ${network}`);
  const security = (parsed.searchParams.get("security") ?? "none") as VlessNode["security"];
  if (!["none", "tls", "reality"].includes(security)) throw new Error(`Unsupported VLESS security: ${security}`);
  const encryption = parsed.searchParams.get("encryption") ?? "none";
  if (encryption !== "none") throw new Error(`Unsupported VLESS encryption: ${encryption}`);
  if (source.requireTlsOrReality && security === "none") throw new Error("This feed accepts only TLS or REALITY-secured VLESS nodes");
  const label = decodeURIComponent(parsed.hash.replace(/^#/, "")) || `Imported VLESS #${index + 1}`;
  const node: ParsedVlessNode = {
    id: `${sourceId}-${index + 1}`,
    label,
    address,
    port: integerPort(parsed.port || (security === "none" ? "80" : "443")),
    uuid,
    network,
    security,
    healthy: false,
    sourceId,
    verified: false,
    // Like VPN clients, fall back to the hostname as SNI when a TLS link omits it.
    tlsServerName: asString(parsed.searchParams.get("sni") ?? parsed.searchParams.get("host")) ??
      (security === "tls" && isIP(address) === 0 ? address : undefined),
    wsHost: asString(parsed.searchParams.get("host")),
    path: asString(parsed.searchParams.get("path")),
    serviceName: asString(parsed.searchParams.get("serviceName")),
    publicKey: asString(parsed.searchParams.get("pbk")),
    shortId: asString(parsed.searchParams.get("sid")),
    fingerprint: asString(parsed.searchParams.get("fp")) ?? (security === "reality" ? "chrome" : undefined),
    alpn: security === "tls"
      ? (parsed.searchParams.get("alpn") ?? "").split(",").map((value) => value.trim()).filter(Boolean)
      : undefined,
    flow: asString(parsed.searchParams.get("flow")) as VlessNode["flow"],
  };
  if (security === "tls" && !node.tlsServerName) throw new Error("TLS SNI is missing");
  if (security === "reality" && (!node.publicKey || !node.tlsServerName)) throw new Error("Reality parameters are incomplete");
  if (security === "reality" && network === "ws") throw new Error("REALITY is not supported with WebSocket transport");
  if (node.flow && (node.flow !== "xtls-rprx-vision" || security !== "reality" || network !== "tcp")) throw new Error("Unsupported VLESS flow; XTLS Vision requires TCP with REALITY");
  if (network === "ws" && !node.path) throw new Error("WebSocket path is missing");
  if (network === "grpc" && !node.serviceName) throw new Error("gRPC service name is missing");
  return node;
}

function jsonVlessUris(value: unknown): string[] {
  if (!value || typeof value !== "object") return [];
  if (Array.isArray(value)) return value.flatMap(jsonVlessUris);
  const record = value as Record<string, unknown>;
  const direct = asString(record.uri) ?? asString(record.url);
  const directUris = direct?.startsWith("vless://") ? [direct] : [];
  const outbounds = Array.isArray(record.outbounds) ? record.outbounds : [];
  const fromOutbounds = outbounds.flatMap((entry) => {
    if (!entry || typeof entry !== "object") return [];
    const item = entry as Record<string, unknown>;
    if (item.type !== "vless" || typeof item.server !== "string" || typeof item.server_port !== "number" || typeof item.uuid !== "string") return [];
    const query = new URLSearchParams({ type: "tcp", security: "none" });
    const tls = item.tls as Record<string, unknown> | undefined;
    if (tls?.enabled === true) {
      query.set("security", tls.reality === true ? "reality" : "tls");
      if (typeof tls.server_name === "string") query.set("sni", tls.server_name);
      if (typeof tls.public_key === "string") query.set("pbk", tls.public_key);
      if (typeof tls.short_id === "string") query.set("sid", tls.short_id);
      if (typeof tls.fingerprint === "string") query.set("fp", tls.fingerprint);
      if (Array.isArray(tls.alpn)) {
        const alpn = tls.alpn.filter((value): value is string => typeof value === "string" && value.trim().length > 0);
        if (alpn.length > 0) query.set("alpn", alpn.join(","));
      }
    }
    if (item.flow === "xtls-rprx-vision") query.set("flow", "xtls-rprx-vision");
    const transport = item.transport as Record<string, unknown> | undefined;
    if (transport?.type === "ws") {
      query.set("type", "ws");
      if (typeof transport.path === "string") query.set("path", transport.path);
      const headers = transport.headers as Record<string, unknown> | undefined;
      const host = typeof headers?.Host === "string" ? headers.Host : headers?.host;
      if (typeof host === "string" && host.trim()) query.set("host", host);
    } else if (transport?.type === "grpc") {
      query.set("type", "grpc");
      const serviceName = typeof transport.serviceName === "string" ? transport.serviceName : transport.service_name;
      if (typeof serviceName === "string") query.set("serviceName", serviceName);
    }
    const server = item.server.startsWith("[") && item.server.endsWith("]")
      ? item.server
      : isIP(item.server) === 6 ? `[${item.server}]` : item.server;
    return [`vless://${encodeURIComponent(item.uuid)}@${server}:${item.server_port}?${query.toString()}#${encodeURIComponent(String(item.tag ?? "VLESS"))}`];
  });
  return [...directUris, ...fromOutbounds, ...Object.values(record).flatMap(jsonVlessUris)];
}

export function extractVlessUris(payload: string): string[] {
  const decoded = decodeBase64IfNeeded(payload);
  const uris = Array.from(decoded.matchAll(/vless:\/\/[^\s"'<>]+/gi), (match) => match[0].replace(/[),;]+$/, ""));
  try {
    const jsonUris = jsonVlessUris(JSON.parse(decoded));
    return Array.from(new Set([...uris, ...jsonUris]));
  } catch {
    return uris;
  }
}

export function parseVlessPayload(payload: string, source: VlessSource): IngestResult {
  if (!source.permissionGranted) return { nodes: [], rejected: [{ sourceId: source.id, reason: "Feed redistribution permission is not granted" }] };
  if (!source.publicAccessGranted) return { nodes: [], rejected: [{ sourceId: source.id, reason: "Public end-user access is not authorized by the server operator" }] };
  if (source.allowedProtocols.length !== 1 || source.allowedProtocols[0] !== "vless") return { nodes: [], rejected: [{ sourceId: source.id, reason: "Only VLESS is allowed" }] };
  const nodes: ParsedVlessNode[] = [];
  const rejected: IngestResult["rejected"] = [];
  for (const [index, uri] of extractVlessUris(payload).entries()) {
    try {
      const node = fromVlessUri(uri, source, index);
      nodes.push(node);
    } catch (error) {
      rejected.push({ sourceId: source.id, reason: error instanceof Error ? error.message : "Invalid VLESS configuration" });
    }
  }
  return { nodes: deduplicateVlessNodes(nodes), rejected };
}

export function vlessNodeKey(node: VlessNode): string {
  return [node.address.toLowerCase(), node.port, node.uuid.toLowerCase(), node.network, node.security, node.tlsServerName ?? "", node.wsHost ?? "", node.path ?? "", node.serviceName ?? "", node.fingerprint ?? "", node.alpn?.join(",") ?? "", node.flow ?? "", node.publicKey ?? "", node.shortId ?? ""].join("|");
}

export function deduplicateVlessNodes(nodes: ParsedVlessNode[]): ParsedVlessNode[] {
  const seen = new Set<string>();
  return nodes.filter((node) => {
    const key = vlessNodeKey(node);
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}
