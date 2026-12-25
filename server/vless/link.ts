import { isIP } from "node:net";

export type VlessNode = {
  id: string;
  label: string;
  address: string;
  port: number;
  uuid: string;
  network: "tcp" | "ws" | "grpc";
  security: "none" | "tls" | "reality";
  healthy: boolean;
  country?: string;
  latencyMs?: number;
  tlsServerName?: string;
  /** WebSocket HTTP Host header; intentionally independent from TLS SNI. */
  wsHost?: string;
  path?: string;
  serviceName?: string;
  publicKey?: string;
  shortId?: string;
  fingerprint?: string;
  /** Explicit ALPN list from the source TLS configuration. */
  alpn?: string[];
  flow?: "xtls-rprx-vision";
};

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

/** Xray accepts a UUID or a printable custom identifier shorter than 30 UTF-8 bytes. */
export function isValidVlessId(value: string): boolean {
  const byteLength = Buffer.byteLength(value, "utf8");
  const hasControlCharacters = Array.from(value).some((character) => {
    const codePoint = character.codePointAt(0) ?? 0;
    return codePoint < 0x20 || (codePoint >= 0x7f && codePoint <= 0x9f);
  });
  return UUID_RE.test(value) || (byteLength > 0 && byteLength < 30 && !hasControlCharacters);
}
const HOST_RE = /^(?=.{1,253}$)[a-z0-9](?:[a-z0-9.-]*[a-z0-9])?$/i;

export const HAPP_PROFILE_UPDATE_INTERVAL_HOURS = 1;
export const HAPP_PROFILE_TITLE_DIRECTIVE = "#profile-title: SemkaVPN";
export const HAPP_PROFILE_UPDATE_DIRECTIVE = `#profile-update-interval: ${HAPP_PROFILE_UPDATE_INTERVAL_HOURS}`;
/** Use HAPP's Xray tunnel on iOS/Android. */
export const HAPP_XRAY_TUN_DIRECTIVE = "#xray-tun-enable: true";
export const SEMKAVPN_AUTO_NODE_LABEL = "SemkaVPN - Auto";

function displayCountryName(country?: string): string {
  const code = (country ?? "").toUpperCase();
  if (!/^[A-Z]{2}$/.test(code)) return "Unknown";
  try {
    return new Intl.DisplayNames(["ru"], { type: "region" }).of(code) ?? code;
  } catch {
    return code;
  }
}

/** Return valid healthy nodes sorted by measured latency and named per country. */
export function renameVlessServersByCountry<T extends VlessNode>(nodes: readonly T[]): T[] {
  const ordered = nodes
    .filter((node) => node.healthy && validateVlessNode(node).length === 0)
    .map((node, index) => ({ node, index }))
    .sort((a, b) => {
      const aLatency = typeof a.node.latencyMs === "number" && Number.isFinite(a.node.latencyMs) ? a.node.latencyMs : Number.POSITIVE_INFINITY;
      const bLatency = typeof b.node.latencyMs === "number" && Number.isFinite(b.node.latencyMs) ? b.node.latencyMs : Number.POSITIVE_INFINITY;
      return aLatency - bLatency || a.index - b.index;
    });
  const counts = new Map<string, number>();
  return ordered.map(({ node }) => {
    const countryCode = /^[A-Z]{2}$/.test((node.country ?? "").toUpperCase()) ? (node.country ?? "").toUpperCase() : "XX";
    const number = (counts.get(countryCode) ?? 0) + 1;
    counts.set(countryCode, number);
    const countryName = countryCode === "XX" ? "Unknown" : displayCountryName(countryCode);
    return { ...node, label: `SemkaVPN - #${countryName} #${number}` } as T;
  });
}

/** A stable alias for the fastest node; its URI changes on each pool refresh. */
export function getSemkaVpnAutoNode<T extends VlessNode>(nodes: readonly T[]): T | null {
  const fastest = renameVlessServersByCountry(nodes)[0];
  return fastest ? ({ ...fastest, label: SEMKAVPN_AUTO_NODE_LABEL } as T) : null;
}

export function normalizeVlessAddress(address: string): string {
  const trimmed = address.trim();
  return trimmed.startsWith("[") && trimmed.endsWith("]") ? trimmed.slice(1, -1) : trimmed;
}

export function validateVlessNode(node: VlessNode): string[] {
  const errors: string[] = [];
  if (!node.id || !node.label) errors.push("Node id and label are required");
  const address = normalizeVlessAddress(node.address);
  if (!HOST_RE.test(address) && isIP(address) === 0) errors.push("Node address must be a hostname or IP address");
  if (node.network !== "tcp" && node.network !== "ws" && node.network !== "grpc") errors.push("Node transport must be tcp, ws, or grpc");
  if (node.security !== "none" && node.security !== "tls" && node.security !== "reality") errors.push("Node security must be none, tls, or reality");
  if (!Number.isInteger(node.port) || node.port < 1 || node.port > 65535) errors.push("Node port is invalid");
  if (!isValidVlessId(node.uuid)) errors.push("VLESS user ID must be a UUID or a printable identifier shorter than 30 bytes");
  if ((node.security === "tls" || node.security === "reality") && !node.tlsServerName) errors.push("TLS server name is required");
  if (node.wsHost && /[\r\n]/.test(node.wsHost)) errors.push("WebSocket Host must not contain line breaks");
  if (node.security === "reality" && node.network === "ws") errors.push("REALITY is not supported with WebSocket transport");
  if (node.flow && (node.flow !== "xtls-rprx-vision" || node.security !== "reality" || node.network !== "tcp")) errors.push("XTLS Vision flow requires VLESS TCP with REALITY");
  if (node.security === "reality" && (!node.publicKey || !node.shortId || !node.fingerprint)) errors.push("Reality public key, short id, and fingerprint are required");
  if (node.network === "ws" && !node.path) errors.push("WebSocket path is required");
  if (node.network === "grpc" && !node.serviceName) errors.push("gRPC service name is required");
  return errors;
}

export function buildVlessLink(node: VlessNode): string {
  const errors = validateVlessNode(node);
  if (errors.length) throw new Error(errors.join("; "));
  // Keep the published HAPP profile identical to the Xray verifier:
  // TLS probes use Chrome uTLS when the source does not specify a fingerprint.
  const defaultFingerprint = node.security === "tls" ? "chrome" : "";
  const params = new URLSearchParams({
    type: node.network,
    security: node.security,
    encryption: "none",
    fp: node.fingerprint ?? defaultFingerprint,
  });
  if ((node.security === "tls" || node.security === "reality") && node.tlsServerName) params.set("sni", node.tlsServerName);
  if (node.network === "ws") {
    const host = node.wsHost ?? node.tlsServerName;
    if (host) params.set("host", host);
  }
  if (node.security === "tls" && node.alpn?.length) params.set("alpn", node.alpn.join(","));
  if (node.flow) params.set("flow", node.flow);
  if (node.network === "ws" && node.path) params.set("path", node.path);
  if (node.network === "grpc" && node.serviceName) params.set("serviceName", node.serviceName);
  if (node.security === "reality") {
    params.set("pbk", node.publicKey!);
    params.set("sid", node.shortId!);
  }
  if (!params.get("fp")) params.delete("fp");
  const normalizedAddress = normalizeVlessAddress(node.address);
  const address = isIP(normalizedAddress) === 6 ? `[${normalizedAddress}]` : normalizedAddress;
  return `vless://${encodeURIComponent(node.uuid)}@${address}:${node.port}?${params.toString()}#${encodeURIComponent(node.label)}`;
}

export function buildSubscription(nodes: VlessNode[]): string {
  const namedNodes = renameVlessServersByCountry(nodes);
  if (namedNodes.length === 0) return "";
  const autoNode = getSemkaVpnAutoNode(namedNodes);
  if (!autoNode) return "";
  const links = namedNodes.map(buildVlessLink);
  return Buffer.from([
    HAPP_PROFILE_TITLE_DIRECTIVE,
    HAPP_PROFILE_UPDATE_DIRECTIVE,
    HAPP_XRAY_TUN_DIRECTIVE,
    ...links,
  ].join("\n"), "utf8").toString("base64");
}

export function decodeSubscription(subscription: string): string[] {
  if (!subscription) return [];
  const normalized = subscription.trim();
  if (!normalized || normalized.length % 4 !== 0 || !/^[A-Za-z0-9+/]*={0,2}$/.test(normalized)) {
    throw new Error("Subscription must be canonical base64");
  }
  const decoded = Buffer.from(normalized, "base64").toString("utf8");
  if (Buffer.from(decoded, "utf8").toString("base64") !== normalized) {
    throw new Error("Subscription must be canonical base64");
  }
  return decoded.split(/\r?\n/).filter(Boolean);
}

export function buildSubscriptionUrl(baseUrl: string, userId: string, token: string): string {
  if (!/^https?:\/\//i.test(baseUrl)) throw new Error("Subscription base URL must use HTTP or HTTPS");
  if (!userId || !token) throw new Error("Subscription user id and token are required");
  return `${baseUrl.replace(/\/$/, "")}/sub/${encodeURIComponent(userId)}?token=${encodeURIComponent(token)}`;
}
