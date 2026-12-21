import { parseVlessPayload, type IngestResult, type VlessSource } from "./ingest";

export const researchedSources: readonly VlessSource[] = [
  { id: "tiagorrg-vless-checker", url: "https://tiagorrg.github.io/vless-checker/keys.json", permissionGranted: false, allowedProtocols: ["vless"], deniedRegions: ["RU", "BY", "KZ", "AM", "AZ", "GE", "KG", "MD", "TJ", "TM", "UZ"] },
  { id: "gfpcom-free-proxy-list", url: "https://raw.githubusercontent.com/gfpcom/free-proxy-list/main/vless.txt", permissionGranted: false, allowedProtocols: ["vless"], deniedRegions: ["RU", "BY", "KZ", "AM", "AZ", "GE", "KG", "MD", "TJ", "TM", "UZ"] },
  { id: "fastnodes-vless", url: "https://raw.githubusercontent.com/rtwo2/FastNodes/outputs/protocols/vless.txt", permissionGranted: false, rightsEvidenceUrl: "https://raw.githubusercontent.com/rtwo2/FastNodes/main/DATA-TERMS.md", attribution: "FastNodes — https://github.com/rtwo2/FastNodes", allowedProtocols: ["vless"], deniedRegions: ["RU", "BY", "KZ", "AM", "AZ", "GE", "KG", "MD", "TJ", "TM", "UZ"] },
  { id: "au1rxx-free-vpn-subscriptions", url: "https://raw.githubusercontent.com/Au1rxx/free-vpn-subscriptions/main/output/v2ray-base64.txt", permissionGranted: false, allowedProtocols: ["vless"], deniedRegions: ["RU", "BY", "KZ", "AM", "AZ", "GE", "KG", "MD", "TJ", "TM", "UZ"] },
  { id: "0xradikal-free-v2ray-configs", url: "https://raw.githubusercontent.com/0xRadikal/Free-v2ray-Configs/main/verified/configs_base64.txt", permissionGranted: false, rightsEvidenceUrl: "https://github.com/0xRadikal/Free-v2ray-Configs", attribution: "0xRadikal/Free-v2ray-Configs — https://github.com/0xRadikal/Free-v2ray-Configs", allowedProtocols: ["vless"], deniedRegions: ["RU", "BY", "KZ", "AM", "AZ", "GE", "KG", "MD", "TJ", "TM", "UZ"] },
];

export type SourceFetchResult = IngestResult & { fetched: boolean; reason?: string };

export async function fetchApprovedVlessSource(source: VlessSource, fetchImpl: typeof fetch = fetch): Promise<SourceFetchResult> {
  if (!source.permissionGranted) return { fetched: false, nodes: [], rejected: [{ sourceId: source.id, reason: "Source permission is not granted" }], reason: "disabled until endpoint publication rights are documented" };
  const response = await fetchImpl(source.url, { headers: { accept: "text/plain, application/json" }, redirect: "error" });
  if (!response.ok) return { fetched: false, nodes: [], rejected: [{ sourceId: source.id, reason: `Source returned HTTP ${response.status}` }], reason: "source fetch failed" };
  const contentLength = Number(response.headers.get("content-length") ?? "0");
  if (contentLength > 5_000_000) return { fetched: false, nodes: [], rejected: [{ sourceId: source.id, reason: "Source exceeds 5 MB safety limit" }], reason: "source too large" };
  const payload = await response.text();
  if (payload.length > 5_000_000) return { fetched: false, nodes: [], rejected: [{ sourceId: source.id, reason: "Source exceeds 5 MB safety limit" }], reason: "source too large" };
  return { fetched: true, ...parseVlessPayload(payload, source) };
}
