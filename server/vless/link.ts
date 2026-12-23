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
  path?: string;
  serviceName?: string;
  publicKey?: string;
  shortId?: string;
  fingerprint?: string;
  flow?: "xtls-rprx-vision";
};

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const HOST_RE = /^(?=.{1,253}$)[a-z0-9](?:[a-z0-9.-]*[a-z0-9])?$/i;

export function validateVlessNode(node: VlessNode): string[] {
  const errors: string[] = [];
  if (!node.id || !node.label) errors.push("Node id and label are required");
  if (!HOST_RE.test(node.address) && isIP(node.address) === 0) errors.push("Node address must be a hostname or IP address");
  if (!Number.isInteger(node.port) || node.port < 1 || node.port > 65535) errors.push("Node port is invalid");
  if (!UUID_RE.test(node.uuid)) errors.push("A valid user UUID is required");
  if (node.security === "tls" && !node.tlsServerName) errors.push("TLS server name is required");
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
  if (node.tlsServerName) params.set("sni", node.tlsServerName);
  if (node.flow) params.set("flow", node.flow);
  if (node.network === "ws" && node.path) params.set("path", node.path);
  if (node.network === "grpc" && node.serviceName) params.set("serviceName", node.serviceName);
  if (node.security === "reality") {
    params.set("pbk", node.publicKey!);
    params.set("sid", node.shortId!);
  }
  if (!params.get("fp")) params.delete("fp");
  const address = isIP(node.address) === 6 ? `[${node.address}]` : node.address;
  return `vless://${node.uuid}@${address}:${node.port}?${params.toString()}#${encodeURIComponent(node.label)}`;
}

export function buildSubscription(nodes: VlessNode[]): string {
  const links = nodes.filter((node) => node.healthy && validateVlessNode(node).length === 0).map(buildVlessLink);
  return Buffer.from(links.join("\n"), "utf8").toString("base64");
}

export function buildSubscriptionUrl(baseUrl: string, userId: string, token: string): string {
  if (!/^https?:\/\//i.test(baseUrl)) throw new Error("Subscription base URL must use HTTP or HTTPS");
  if (!userId || !token) throw new Error("Subscription user id and token are required");
  return `${baseUrl.replace(/\/$/, "")}/sub/${encodeURIComponent(userId)}?token=${encodeURIComponent(token)}`;
}
