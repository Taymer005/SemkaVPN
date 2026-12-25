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
  tlsServerName?: string;
  /** WebSocket HTTP Host header; intentionally independent from TLS SNI. */
  wsHost?: string;
  path?: string;
  serviceName?: string;
  publicKey?: string;
  shortId?: string;
  fingerprint?: string;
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
export const HAPP_PROFILE_UPDATE_DIRECTIVE = `#profile-update-interval: ${HAPP_PROFILE_UPDATE_INTERVAL_HOURS}`;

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
  if (node.wsHost && /[\\r\\n]/.test(node.wsHost)) errors.push("WebSocket Host must not contain line breaks");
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
  const params = new URLSearchParams({ type: node.network, security: node.security, encryption: "none", fp: node.fingerprint ?? "" });
  if ((node.security === "tls" || node.security === "reality") && node.tlsServerName) params.set("sni", node.tlsServerName);
  if (node.network === "ws") {
    const host = node.wsHost ?? node.tlsServerName;
    if (host) params.set("host", host);
  }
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
  const links = nodes.filter((node) => node.healthy && validateVlessNode(node).length === 0).map(buildVlessLink);
  if (links.length === 0) return "";
  return Buffer.from([HAPP_PROFILE_UPDATE_DIRECTIVE, ...links].join("\n"), "utf8").toString("base64");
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
