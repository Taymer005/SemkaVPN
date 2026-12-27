import { isIP } from "node:net";
import { isValidVlessId, normalizeVlessAddress, type VlessNode } from "./link";

export type VlessSource = {
  id: string;
  url: string;
  permissionGranted: boolean;
  publicAccessGranted: boolean;
  /** Active Xray checks require separate, explicit server-operator consent. */
  activeCheckGranted?: boolean;
  activeCheckEvidenceUrl?: string;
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
  /** Unique VLESS link candidates extracted from the payload before validation. */
  linksFound?: number;
  /** Valid, unique nodes produced by the parser. */
  parsedCount?: number;
  /** Duplicate configurations discarded during parsing. */
  duplicateCount?: number;
};

function looksLikeSupportedPayload(value: string): boolean {
  const trimmed = value.trim();
  return trimmed.includes("vless://") ||
    trimmed.startsWith("{") ||
    trimmed.startsWith("[") ||
    /^proxies\s*:/m.test(trimmed);
}

function decodeBase64IfNeeded(input: string): string {
  const trimmed = input.trim();
  if (!trimmed || looksLikeSupportedPayload(trimmed)) return trimmed;
  const compact = trimmed.replace(/\s+/g, "");
  if (!/^[A-Za-z0-9+/=_-]+$/.test(compact) || compact.length < 8) return trimmed;
  try {
    const normalized = compact.replace(/-/g, "+").replace(/_/g, "/").padEnd(Math.ceil(compact.length / 4) * 4, "=");
    const decoded = Buffer.from(normalized, "base64").toString("utf8");
    // Reject binary-looking data instead of feeding corrupted UTF-8 to the parsers.
    const printable = Array.from(decoded).filter((character) => {
      const code = character.codePointAt(0) ?? 0;
      return code === 9 || code === 10 || code === 13 || code >= 0x20;
    }).length;
    if (decoded.length > 0 && printable / decoded.length > 0.98 && looksLikeSupportedPayload(decoded)) return decoded;
    return trimmed;
  } catch {
    return trimmed;
  }
}

function requiredUuid(value: string | null): string {
  if (!value) throw new Error("Invalid VLESS user ID");
  // Some panels export the same 128-bit UUID without dashes.
  const normalized = /^[0-9a-f]{32}$/i.test(value)
    ? value.replace(/^([0-9a-f]{8})([0-9a-f]{4})([0-9a-f]{4})([0-9a-f]{4})([0-9a-f]{12})$/i, "$1-$2-$3-$4-$5")
    : value;
  if (!isValidVlessId(normalized)) throw new Error("Invalid VLESS user ID");
  return normalized;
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
    spiderX: asString(parsed.searchParams.get("spx")),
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

function makeVlessUri(
  serverValue: unknown,
  portValue: unknown,
  uuidValue: unknown,
  query: URLSearchParams,
  labelValue: unknown,
): string[] {
  if (typeof serverValue !== "string" || !serverValue.trim() || typeof uuidValue !== "string") return [];
  const port = Number(portValue);
  if (!Number.isInteger(port) || port < 1 || port > 65535) return [];
  const server = serverValue.trim();
  const normalizedServer = server.startsWith("[") && server.endsWith("]")
    ? server
    : isIP(server) === 6 ? `[${server}]` : server;
  const label = typeof labelValue === "string" && labelValue.trim() ? labelValue : "VLESS";
  return [`vless://${encodeURIComponent(uuidValue)}@${normalizedServer}:${port}?${query.toString()}#${encodeURIComponent(label)}`];
}

function singBoxVlessUris(record: Record<string, unknown>): string[] {
  const outbounds = Array.isArray(record.outbounds) ? record.outbounds : [];
  return outbounds.flatMap((entry) => {
    if (!entry || typeof entry !== "object") return [];
    const item = entry as Record<string, unknown>;
    if (item.type !== "vless") return [];
    const tls = item.tls && typeof item.tls === "object" ? item.tls as Record<string, unknown> : {};
    const reality = tls.reality && typeof tls.reality === "object" ? tls.reality as Record<string, unknown> : {};
    const realityEnabled = reality.enabled === true || tls.reality === true;
    const security = tls.enabled === true ? (realityEnabled ? "reality" : "tls") : "none";
    const query = new URLSearchParams({ type: "tcp", security, encryption: "none" });
    if (typeof tls.server_name === "string") query.set("sni", tls.server_name);
    const utls = tls.utls && typeof tls.utls === "object" ? tls.utls as Record<string, unknown> : {};
    const fingerprint = asString(utls.fingerprint) ?? asString(tls.fingerprint);
    if (fingerprint) query.set("fp", fingerprint);
    const publicKey = asString(reality.public_key) ?? asString(tls.public_key);
    const shortId = asString(reality.short_id) ?? asString(tls.short_id);
    const spiderX = asString(reality.spider_x) ?? asString(tls.spider_x);
    if (spiderX) query.set("spx", spiderX);
    if (publicKey) query.set("pbk", publicKey);
    if (shortId) query.set("sid", shortId);
    if (Array.isArray(tls.alpn)) {
      const alpn = tls.alpn.filter((value): value is string => typeof value === "string" && value.trim().length > 0);
      if (alpn.length > 0) query.set("alpn", alpn.join(","));
    }
    if (item.flow === "xtls-rprx-vision") query.set("flow", "xtls-rprx-vision");
    const transport = item.transport && typeof item.transport === "object" ? item.transport as Record<string, unknown> : {};
    if (transport.type === "ws") {
      query.set("type", "ws");
      if (typeof transport.path === "string") query.set("path", transport.path);
      const headers = transport.headers && typeof transport.headers === "object" ? transport.headers as Record<string, unknown> : {};
      const host = asString(headers.Host) ?? asString(headers.host);
      if (host) query.set("host", host);
    } else if (transport.type === "grpc") {
      query.set("type", "grpc");
      const serviceName = asString(transport.service_name) ?? asString(transport.serviceName);
      if (serviceName) query.set("serviceName", serviceName);
    }
    return makeVlessUri(item.server, item.server_port, item.uuid, query, item.tag);
  });
}

function xrayVlessUris(record: Record<string, unknown>): string[] {
  const outbounds = Array.isArray(record.outbounds) ? record.outbounds : [];
  return outbounds.flatMap((entry) => {
    if (!entry || typeof entry !== "object") return [];
    const outbound = entry as Record<string, unknown>;
    if (outbound.protocol !== "vless") return [];
    const settings = outbound.settings && typeof outbound.settings === "object"
      ? outbound.settings as Record<string, unknown>
      : {};
    const legacyServers = Array.isArray(settings.vnext) ? settings.vnext : [];
    // Newer Xray versions use a flat VLESS endpoint in settings. Keep the
    // legacy vnext/users form for older configs and accept both safely.
    const servers: unknown[] = legacyServers.length > 0
      ? legacyServers
      : typeof settings.address === "string" &&
          Number.isInteger(settings.port) &&
          typeof settings.id === "string"
        ? [{
            address: settings.address,
            port: settings.port,
            users: [{
              id: settings.id,
              encryption: settings.encryption,
              flow: settings.flow,
            }],
          }]
        : [];
    const stream = outbound.streamSettings && typeof outbound.streamSettings === "object"
      ? outbound.streamSettings as Record<string, unknown>
      : {};
    const networkValue = typeof stream.network === "string" ? stream.network : "tcp";
    const network = networkValue === "raw" ? "tcp" : networkValue;
    const securityValue = typeof stream.security === "string" ? stream.security : "none";
    if (!["tcp", "ws", "grpc"].includes(network) || !["none", "tls", "reality"].includes(securityValue)) return [];
    const security = securityValue;
    const tls = stream.tlsSettings && typeof stream.tlsSettings === "object"
      ? stream.tlsSettings as Record<string, unknown>
      : {};
    const reality = stream.realitySettings && typeof stream.realitySettings === "object"
      ? stream.realitySettings as Record<string, unknown>
      : {};
    const ws = stream.wsSettings && typeof stream.wsSettings === "object"
      ? stream.wsSettings as Record<string, unknown>
      : {};
    const wsHeaders = ws.headers && typeof ws.headers === "object"
      ? ws.headers as Record<string, unknown>
      : {};
    const grpc = stream.grpcSettings && typeof stream.grpcSettings === "object"
      ? stream.grpcSettings as Record<string, unknown>
      : {};
    const serverName = security === "reality" ? asString(reality.serverName) : asString(tls.serverName);
    const fingerprint = security === "reality" ? asString(reality.fingerprint) : asString(tls.fingerprint);
    const publicKey = asString(reality.publicKey);
    const shortId = asString(reality.shortId);
    const spiderX = asString(reality.spiderX);
    return servers.flatMap((entryServer) => {
      if (!entryServer || typeof entryServer !== "object") return [];
      const server = entryServer as Record<string, unknown>;
      const users = Array.isArray(server.users) ? server.users : [];
      return users.flatMap((entryUser) => {
        if (!entryUser || typeof entryUser !== "object") return [];
        const user = entryUser as Record<string, unknown>;
        const encryption = asString(user.encryption) ?? asString(settings.encryption) ?? "none";
        if (encryption !== "none") return [];
        const query = new URLSearchParams({ type: network, security, encryption: "none" });
        if (serverName) query.set("sni", serverName);
        if (fingerprint) query.set("fp", fingerprint);
        if (publicKey) query.set("pbk", publicKey);
        if (shortId) query.set("sid", shortId);
        if (spiderX) query.set("spx", spiderX);
        if (Array.isArray(tls.alpn)) {
          const alpn = tls.alpn.filter((value): value is string => typeof value === "string" && value.trim().length > 0);
          if (alpn.length > 0) query.set("alpn", alpn.join(","));
        }
        const flow = asString(user.flow) ?? asString(settings.flow);
        if (flow) query.set("flow", flow);
        if (network === "ws") {
          if (typeof ws.path === "string") query.set("path", ws.path);
          const host = asString(wsHeaders.Host) ?? asString(wsHeaders.host);
          if (host) query.set("host", host);
        }
        if (network === "grpc" && typeof grpc.serviceName === "string") query.set("serviceName", grpc.serviceName);
        return makeVlessUri(server.address, server.port, user.id, query, user.email ?? outbound.tag);
      });
    });
  });
}

function jsonVlessUris(value: unknown): string[] {
  if (!value || typeof value !== "object") return [];
  if (Array.isArray(value)) return value.flatMap(jsonVlessUris);
  const record = value as Record<string, unknown>;
  const direct = asString(record.uri) ?? asString(record.url);
  const directUris = direct?.startsWith("vless://") ? [direct] : [];
  const ownUris = [...singBoxVlessUris(record), ...xrayVlessUris(record)];
  const nested = Object.values(record).flatMap(jsonVlessUris);
  return Array.from(new Set([...directUris, ...ownUris, ...nested]));
}

function yamlScalar(value: string): string {
  const trimmed = value.trim().replace(/\s+#.*$/, "");
  if (trimmed.length >= 2 && trimmed.startsWith('"') && trimmed.endsWith('"')) {
    try { return JSON.parse(trimmed) as string; } catch { return trimmed.slice(1, -1); }
  }
  if (trimmed.length >= 2 && trimmed.startsWith("'") && trimmed.endsWith("'")) {
    return trimmed.slice(1, -1).replace(/''/g, "'");
  }
  return trimmed;
}

function clashYamlUris(input: string): string[] {
  const lines = input.split(/\r?\n/);
  const start = lines.findIndex((line) => /^proxies\s*:\s*$/.test(line.trim()));
  if (start < 0) return [];
  const uris: string[] = [];
  let block: string[] = [];
  const flush = () => {
    if (block.length === 0) return;
    const fields: Record<string, string> = {};
    const nested: Record<string, Record<string, string>> = {};
    const listValues: Record<string, string[]> = {};
    let section = "";
    let subsection = "";
    for (const line of block) {
      const top = line.match(/^\s{2,4}([A-Za-z0-9_-]+):\s*(.*)$/);
      const child = line.match(/^\s{6}([A-Za-z0-9_-]+):\s*(.*)$/);
      const grandchild = line.match(/^\s{8}([A-Za-z0-9_-]+):\s*(.*)$/);
      const list = line.match(/^\s{6}-\s*(.+)$/);
      if (top) {
        const key = top[1];
        const raw = top[2].trim();
        if (!raw) {
          section = key;
          subsection = "";
          if (key === "alpn") listValues.alpn = [];
          else nested[key] = {};
        } else {
          fields[key] = yamlScalar(raw);
          section = "";
          subsection = "";
        }
        continue;
      }
      if (child && section) {
        const raw = child[2].trim();
        if (!raw) {
          subsection = child[1];
          nested[section] ??= {};
        } else {
          nested[section] ??= {};
          nested[section][child[1]] = yamlScalar(raw);
        }
        continue;
      }
      if (grandchild && section) {
        nested[section] ??= {};
        nested[section][`${subsection}.${grandchild[1]}`] = yamlScalar(grandchild[2]);
        continue;
      }
      if (list && section === "alpn") {
        listValues.alpn ??= [];
        listValues.alpn.push(yamlScalar(list[1]));
      }
    }
    if (fields.type !== "vless") { block = []; return; }
    const reality = nested["reality-opts"] ?? {};
    const ws = nested["ws-opts"] ?? {};
    const grpc = nested["grpc-opts"] ?? {};
    const tlsEnabled = fields.tls === "true" || Boolean(reality["public-key"]);
    const security = reality["public-key"] ? "reality" : tlsEnabled ? "tls" : "none";
    const query = new URLSearchParams({ type: fields.network || "tcp", security, encryption: "none" });
    const serverName = fields.servername ?? fields["server-name"] ?? fields.sni;
    if (serverName) query.set("sni", serverName);
    if (fields["client-fingerprint"]) query.set("fp", fields["client-fingerprint"]);
    if (reality["public-key"]) query.set("pbk", reality["public-key"]);
    if (reality["short-id"]) query.set("sid", reality["short-id"]);
    if (reality["spider-x"]) query.set("spx", reality["spider-x"]);
    if (fields.flow) query.set("flow", fields.flow);
    if (listValues.alpn?.length) query.set("alpn", listValues.alpn.join(","));
    if (fields.network === "ws") {
      if (ws.path) query.set("path", ws.path);
      if (ws["headers.Host"]) query.set("host", ws["headers.Host"]);
    }
    if (fields.network === "grpc" && grpc["grpc-service-name"]) query.set("serviceName", grpc["grpc-service-name"]);
    uris.push(...makeVlessUri(fields.server, fields.port, fields.uuid, query, fields.name));
    block = [];
  };
  for (let index = start + 1; index < lines.length; index += 1) {
    const line = lines[index];
    if (/^\S/.test(line) && line.trim() && !/^#/.test(line)) break;
    const item = line.match(/^\s{2,4}-\s*(.*)$/);
    if (item) {
      flush();
      block.push(`    ${item[1]}`);
    } else if (block.length > 0) {
      block.push(line);
    }
  }
  flush();
  return uris;
}
function collectVlessUris(payload: string): string[] {
  // GitHub README feeds expose URI query separators as HTML entities inside <code> blocks.
  const decoded = decodeBase64IfNeeded(payload).replace(/&amp;/gi, "&").replace(/&#0*38;/gi, "&").replace(/&#x0*26;/gi, "&");
  const uris = Array.from(decoded.matchAll(/vless:\/\/[^\s"'<>]+/gi), (match) => match[0].replace(/[),;]+$/, ""));
  let jsonUris: string[] = [];
  try {
    jsonUris = jsonVlessUris(JSON.parse(decoded));
  } catch {
    // Most feeds are URI text or Clash YAML, not JSON.
  }
  // A VLESS URI stored in a JSON "uri"/"url" property is also found by
  // the raw-text matcher above. Count that literal once, while preserving
  // repeated raw entries and repeated entries produced by structured parsers.
  const rawUriSet = new Set(uris);
  const structuredUris = [...jsonUris, ...clashYamlUris(decoded)]
    .filter((uri) => !rawUriSet.has(uri));
  return [...uris, ...structuredUris];
}

export function extractVlessUris(payload: string): string[] {
  return Array.from(new Set(collectVlessUris(payload)));
}

export function parseVlessPayload(payload: string, source: VlessSource): IngestResult {
  const blocked = (reason: string): IngestResult => ({
    nodes: [],
    rejected: [{ sourceId: source.id, reason }],
    linksFound: 0,
    parsedCount: 0,
    duplicateCount: 0,
  });
  if (!source.permissionGranted) return blocked("Feed redistribution permission is not granted");
  if (!source.publicAccessGranted) return blocked("Public end-user access is not authorized by the server operator");
  if (source.allowedProtocols.length !== 1 || source.allowedProtocols[0] !== "vless") return blocked("Only VLESS is allowed");

  const uris = collectVlessUris(payload);
  const parsedNodes: ParsedVlessNode[] = [];
  const rejected: IngestResult["rejected"] = [];
  for (const [index, uri] of uris.entries()) {
    try {
      parsedNodes.push(fromVlessUri(uri, source, index));
    } catch (error) {
      rejected.push({ sourceId: source.id, reason: error instanceof Error ? error.message : "Invalid VLESS configuration" });
    }
  }
  const nodes = deduplicateVlessNodes(parsedNodes);
  const duplicateCount = parsedNodes.length - nodes.length;
  for (let index = 0; index < duplicateCount; index += 1) {
    rejected.push({ sourceId: source.id, reason: "Duplicate VLESS configuration" });
  }
  return {
    nodes,
    rejected,
    linksFound: uris.length,
    parsedCount: nodes.length,
    duplicateCount,
  };
}

export function vlessNodeKey(node: VlessNode): string {
  return [node.address.toLowerCase(), node.port, node.uuid.toLowerCase(), node.network, node.security, node.tlsServerName ?? "", node.wsHost ?? "", node.path ?? "", node.serviceName ?? "", node.fingerprint ?? "", node.alpn?.join(",") ?? "", node.flow ?? "", node.publicKey ?? "", node.shortId ?? "", node.spiderX ?? ""].join("|");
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
