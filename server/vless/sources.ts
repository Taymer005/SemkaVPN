import { isIP } from "node:net";
import { resolveHostAddresses } from "./dns";
import { isPublicIpAddress } from "./geo";
import { parseVlessPayload, type IngestResult, type VlessSource } from "./ingest";
import { readLimitedResponseText } from "./response";
import { fetchSafeHttps } from "./safe-fetch";

/**
 * Public repositories are discovery candidates, not proof of endpoint rights.
 * Publisher instructions to import a feed do not grant server-operator consent
 * for SemkaVPN to republish credentials or actively probe the endpoints.
 */
export const researchedSources: readonly VlessSource[] = ([
  {
    id: "tiagorrg-vless-checker",
    url: "https://tiagorrg.github.io/vless-checker/keys.json",
    permissionGranted: false,
    publicAccessGranted: false,
    allowedProtocols: ["vless"],
    deniedRegions: ["RU", "BY"],
  },
  {
    id: "gfpcom-free-proxy-list",
    url: "https://raw.githubusercontent.com/gfpcom/free-proxy-list/main/vless.txt",
    permissionGranted: false,
    publicAccessGranted: false,
    allowedProtocols: ["vless"],
    deniedRegions: ["RU", "BY"],
  },
  {
    id: "fastnodes-vless",
    url: "https://raw.githubusercontent.com/rtwo2/FastNodes/outputs/sub/protocols/vless.txt",
    permissionGranted: false,
    publicAccessGranted: false,
    rightsEvidenceUrl: "https://raw.githubusercontent.com/rtwo2/FastNodes/main/DATA-TERMS.md",
    attribution: "FastNodes — https://github.com/rtwo2/FastNodes",
    allowedProtocols: ["vless"],
    deniedRegions: ["RU", "BY"],
  },
  {
    id: "au1rxx-free-vpn-subscriptions",
    url: "https://raw.githubusercontent.com/Au1rxx/free-vpn-subscriptions/main/output/v2ray-base64.txt",
    // The publisher explicitly offers one-click subscription URLs for V2Ray clients.
    // The feed mixes protocols and unknown operators; SemkaVPN extracts VLESS only.
    permissionGranted: true,
    publicAccessGranted: true,
    publicAccessBasis: "publisher-public-share",
    trustWarning: "Public free-node subscription; operators are unknown. Xray checks reachability, not trust. Avoid sensitive accounts and traffic.",
    rightsEvidenceUrl: "https://au1rxx.github.io/free-vpn-subscriptions/",
    publicAccessEvidenceUrl: "https://au1rxx.github.io/free-vpn-subscriptions/",
    attribution: "Au1rxx/free-vpn-subscriptions — https://github.com/Au1rxx/free-vpn-subscriptions",
    allowedProtocols: ["vless"],
    deniedRegions: ["RU", "BY"],
    minRefreshMinutes: 60,
    requireTlsOrReality: true,
  },
  {
    id: "0xradikal-free-v2ray-configs",
    url: "https://raw.githubusercontent.com/0xRadikal/Free-v2ray-Configs/main/verified/configs_base64.txt",
    permissionGranted: false,
    publicAccessGranted: false,
    rightsEvidenceUrl: "https://github.com/0xRadikal/Free-v2ray-Configs",
    attribution: "0xRadikal/Free-v2ray-Configs — https://github.com/0xRadikal/Free-v2ray-Configs",
    allowedProtocols: ["vless"],
    deniedRegions: ["RU", "BY"],
  },
  {
    id: "abc-configs-public-vless",
    url: "https://raw.githubusercontent.com/freeVpnMan/abc-configs-free-vpn-proxy/main/README.md",
    // The publisher releases the published config list under Unlicense and explicitly
    // instructs readers to copy, import, and connect to the publicly shared links.
    // Treat this as a publisher-public-share source, not an operator-controlled fleet.
    permissionGranted: true,
    publicAccessGranted: true,
    publicAccessBasis: "publisher-public-share",
    trustWarning: "Publicly shared third-party endpoints; server operators are unknown. Xray checks reachability, not trust. Avoid sensitive accounts and traffic.",
    rightsEvidenceUrl: "https://github.com/freeVpnMan/abc-configs-free-vpn-proxy#license",
    publicAccessEvidenceUrl: "https://github.com/freeVpnMan/abc-configs-free-vpn-proxy#how-to-use-a-config",
    attribution: "Abc Configs — https://github.com/freeVpnMan/abc-configs-free-vpn-proxy (Unlicense)",
    allowedProtocols: ["vless"],
    deniedRegions: ["RU", "BY"],
    minRefreshMinutes: 1440,
    requireTlsOrReality: true,
  },
  {
    id: "pawdroid-free-servers-vless",
    url: "https://raw.githubusercontent.com/Pawdroid/Free-servers/main/sub",
    // The publisher labels these as free nodes and provides a public subscription
    // URL with client import instructions. The feed mixes protocols; parser admits
    // VLESS only. This is a public-share source, not proof of server ownership.
    permissionGranted: true,
    publicAccessGranted: true,
    publicAccessBasis: "publisher-public-share",
    trustWarning: "Public free-node subscription; operators are unknown. Xray checks reachability, not trust. Avoid sensitive accounts and traffic.",
    rightsEvidenceUrl: "https://github.com/Pawdroid/Free-servers/blob/main/README.md",
    publicAccessEvidenceUrl: "https://github.com/Pawdroid/Free-servers/blob/main/static/README-en.md#subscription-url",
    attribution: "Pawdroid/Free-servers — https://github.com/Pawdroid/Free-servers",
    allowedProtocols: ["vless"],
    deniedRegions: ["RU", "BY"],
    minRefreshMinutes: 360,
    requireTlsOrReality: true,
  },
  {
    id: "nodesradar-free-vless",
    url: "https://radarhub.top/by-protocol/vless.txt",
    // NodesRadar publishes a VLESS-only base64 subscription with client import
    // instructions and refreshes the public snapshot every six hours.
    permissionGranted: true,
    publicAccessGranted: true,
    publicAccessBasis: "publisher-public-share",
    trustWarning: "Public free-node subscription tested from external regions; operators are unknown. Reachability is not a security guarantee.",
    rightsEvidenceUrl: "https://github.com/nodesradar/nodesradar-en",
    publicAccessEvidenceUrl: "https://nodesradar.com/protocol/vless/",
    attribution: "Free Nodes Radar — https://nodesradar.com/protocol/vless/",
    allowedProtocols: ["vless"],
    deniedRegions: ["RU", "BY"],
    minRefreshMinutes: 360,
    requireTlsOrReality: true,
  },
  {
    id: "foxdetector-free-vless",
    url: "https://sub.foxdetector.com/en/protocol/vless/v2ray.txt",
    // FoxDetector exposes a public VLESS-only V2Ray subscription and documents
    // Xray/sing-box HTTPS validation of its own snapshot. SemkaVPN probes again.
    permissionGranted: true,
    publicAccessGranted: true,
    publicAccessBasis: "publisher-public-share",
    trustWarning: "Aggregated public VLESS nodes with unknown operators. The publisher's tests and SemkaVPN's Xray test do not prove operator trust or future availability.",
    rightsEvidenceUrl: "https://www.foxdetector.com/methodology/",
    publicAccessEvidenceUrl: "https://www.foxdetector.com/protocol/vless/",
    attribution: "FoxDetector — https://www.foxdetector.com/protocol/vless/",
    allowedProtocols: ["vless"],
    deniedRegions: ["RU", "BY"],
    minRefreshMinutes: 360,
    requireTlsOrReality: true,
  },
  {
    id: "openray-tested",
    url: "https://raw.githubusercontent.com/sakha1370/OpenRay/main/output/all_valid_proxies.txt",
    permissionGranted: true,
    publicAccessGranted: true,
    publicAccessBasis: "publisher-public-share",
    rightsEvidenceUrl: "https://github.com/sakha1370/OpenRay",
    attribution: "sakha1370/OpenRay — https://github.com/sakha1370/OpenRay",
    trustWarning: "Public list: the server operators are unknown and can see traffic metadata.",
    allowedProtocols: ["vless"],
    deniedRegions: ["RU", "BY"],
    requireTlsOrReality: true,
  },
  {
    id: "barry-far-vless",
    url: "https://raw.githubusercontent.com/barry-far/V2ray-Config/main/Splitted-By-Protocol/vless.txt",
    permissionGranted: true,
    publicAccessGranted: true,
    publicAccessBasis: "publisher-public-share",
    rightsEvidenceUrl: "https://github.com/barry-far/V2ray-Config",
    attribution: "barry-far/V2ray-Config — https://github.com/barry-far/V2ray-Config",
    trustWarning: "Public list: the server operators are unknown and can see traffic metadata.",
    allowedProtocols: ["vless"],
    deniedRegions: ["RU", "BY"],
    requireTlsOrReality: true,
  },
  {
    id: "solispirit-vless",
    url: "https://raw.githubusercontent.com/SoliSpirit/v2ray-configs/main/Protocols/vless.txt",
    permissionGranted: true,
    publicAccessGranted: true,
    publicAccessBasis: "publisher-public-share",
    rightsEvidenceUrl: "https://github.com/SoliSpirit/v2ray-configs",
    attribution: "SoliSpirit/v2ray-configs — https://github.com/SoliSpirit/v2ray-configs",
    trustWarning: "Public list: the server operators are unknown and can see traffic metadata.",
    allowedProtocols: ["vless"],
    deniedRegions: ["RU", "BY"],
    requireTlsOrReality: true,
  },
  {
    id: "matinghanbari-filtered",
    url: "https://raw.githubusercontent.com/MatinGhanbari/v2ray-configs/main/subscriptions/filtered/subs/vless.txt",
    permissionGranted: true,
    publicAccessGranted: true,
    publicAccessBasis: "publisher-public-share",
    rightsEvidenceUrl: "https://github.com/MatinGhanbari/v2ray-configs",
    attribution: "MatinGhanbari/v2ray-configs — https://github.com/MatinGhanbari/v2ray-configs",
    trustWarning: "Public list: the server operators are unknown and can see traffic metadata.",
    allowedProtocols: ["vless"],
    deniedRegions: ["RU", "BY"],
    requireTlsOrReality: true,
  },
  {
    id: "bin-network-vless-pilot",
    url: "https://raw.githubusercontent.com/BIN-Network/Free-VPN-Configs/main/catalog/vless.txt",
    // CC BY 4.0 permits redistribution of the catalog data with attribution.
    // It does not grant rights to the third-party servers behind the routes.
    // All VLESS entries in the inspected manifest were pilot_only, auto_apply=false,
    // and required a BIN acknowledgement, so this source must not enter auto publish.
    permissionGranted: true,
    publicAccessGranted: false,
    rightsEvidenceUrl: "https://github.com/BIN-Network/Free-VPN-Configs/blob/main/DATA-LICENSE.md",
    attribution: "BIN Network — https://github.com/BIN-Network/Free-VPN-Configs (CC BY 4.0 catalog data)",
    trustWarning: "Pilot-only VLESS catalog: requires BIN acknowledgement and manual use; underlying server-operator public access is not independently authorized for SemkaVPN.",
    allowedProtocols: ["vless"],
    deniedRegions: ["RU", "BY"],
  },

  // Newly researched public feeds. They remain fail-closed until endpoint-data
  // redistribution and public end-user access are explicitly authorized.
  {
    id: "mrdevmohamed-vless-public",
    url: "https://raw.githubusercontent.com/mrdevmohamed/v2ray-configs/main/Splitted-By-Protocol/vless.txt",
    permissionGranted: false,
    publicAccessGranted: false,
    rightsEvidenceUrl: "https://github.com/mrdevmohamed/v2ray-configs#license",
    publicAccessEvidenceUrl: "https://github.com/mrdevmohamed/v2ray-configs#subscription-links",
    attribution: "mrdevmohamed/v2ray-configs — https://github.com/mrdevmohamed/v2ray-configs",
    trustWarning: "Public VLESS subscription discovered and tested by its publisher; third-party endpoint redistribution permission is not confirmed.",
    allowedProtocols: ["vless"],
    deniedRegions: ["RU", "BY"],
    requireTlsOrReality: true,
  },
  {
    id: "imnocrew-top100-vless",
    url: "https://raw.githubusercontent.com/imnocrew/vpn-configs/master/top100-vless.txt",
    permissionGranted: false,
    publicAccessGranted: false,
    rightsEvidenceUrl: "https://github.com/imnocrew/vpn-configs#license",
    publicAccessEvidenceUrl: "https://github.com/imnocrew/vpn-configs",
    attribution: "imnocrew/vpn-configs — https://github.com/imnocrew/vpn-configs",
    trustWarning: "Public Base64 VLESS subscription discovered; repository license does not establish rights to redistribute third-party endpoint credentials.",
    allowedProtocols: ["vless"],
    deniedRegions: ["RU", "BY"],
    requireTlsOrReality: true,
  },
  {
    id: "mehrtat-vless-collector",
    url: "https://raw.githubusercontent.com/mehrtat/vless-collector/main/vless.txt",
    permissionGranted: false,
    publicAccessGranted: false,
    rightsEvidenceUrl: "https://github.com/mehrtat/vless-collector",
    publicAccessEvidenceUrl: "https://github.com/mehrtat/vless-collector#subscription",
    attribution: "mehrtat/vless-collector — https://github.com/mehrtat/vless-collector",
    trustWarning: "Public VLESS feed discovered; latest repository update appears stale and endpoint redistribution rights are not confirmed.",
    allowedProtocols: ["vless"],
    deniedRegions: ["RU", "BY"],
    requireTlsOrReality: true,
  },
  {
    id: "captchaq-vless-lite",
    url: "https://raw.githubusercontent.com/CaptchaQ/vless-servers/main/working_lite.txt",
    permissionGranted: false,
    publicAccessGranted: false,
    rightsEvidenceUrl: "https://github.com/CaptchaQ/vless-servers",
    publicAccessEvidenceUrl: "https://github.com/CaptchaQ/vless-servers#subscriptions",
    attribution: "CaptchaQ/vless-servers — https://github.com/CaptchaQ/vless-servers",
    trustWarning: "Public feed contains placeholder entries and XHTTP transports not yet supported by SemkaVPN; endpoint redistribution rights are not confirmed.",
    allowedProtocols: ["vless"],
    deniedRegions: ["RU", "BY"],
    requireTlsOrReality: true,
  },
  {
    id: "agumuzi-crhopper-vless",
    url: "https://raw.githubusercontent.com/Agumuzi/crhopper/main/CR-Hopper.txt",
    permissionGranted: false,
    publicAccessGranted: false,
    rightsEvidenceUrl: "https://github.com/Agumuzi/crhopper#license",
    publicAccessEvidenceUrl: "https://github.com/Agumuzi/crhopper#subscription-urls",
    attribution: "Agumuzi/CR-Hopper — https://github.com/Agumuzi/crhopper",
    trustWarning: "Mixed-protocol public feed; its README explicitly says third-party node data is not relicensed under the project MIT license.",
    allowedProtocols: ["vless"],
    deniedRegions: ["RU", "BY"],
    requireTlsOrReality: true,
  },
  {
    id: "morpheusadam-verified-vless",
    url: "https://raw.githubusercontent.com/morpheusadam/v2ray-config/main/subs/bundles/verified.txt",
    // The publisher exposes this measured bundle as a copy-ready subscription for V2Ray clients.
    // The SemkaVPN parser extracts VLESS only; Xray verifies candidates again before publication.
    permissionGranted: true,
    publicAccessGranted: true,
    publicAccessBasis: "publisher-public-share",
    rightsEvidenceUrl: "https://github.com/morpheusadam/v2ray-config#02-subscription-links",
    publicAccessEvidenceUrl: "https://github.com/morpheusadam/v2ray-config#02-subscription-links",
    attribution: "morpheusadam/v2ray-config — https://github.com/morpheusadam/v2ray-config",
    trustWarning: "Public third-party nodes. A successful upstream test does not establish operator identity or trust; avoid sensitive accounts and traffic.",
    allowedProtocols: ["vless"],
    deniedRegions: ["RU", "BY"],
    minRefreshMinutes: 180,
    requireTlsOrReality: true,
  },
  {
    id: "coloramamoe-vless-internet",
    url: "https://raw.githubusercontent.com/coloramamoe/vless-parser/main/githubmirror/internet.txt",
    // The publisher labels this VLESS output as passing two HTTP checks through the proxy.
    // SemkaVPN repeats its own Xray and throughput checks before adding a node to HAPP.
    permissionGranted: true,
    publicAccessGranted: true,
    publicAccessBasis: "publisher-public-share",
    rightsEvidenceUrl: "https://github.com/coloramamoe/vless-parser",
    publicAccessEvidenceUrl: "https://github.com/coloramamoe/vless-parser#readme",
    attribution: "coloramamoe/vless-parser — https://github.com/coloramamoe/vless-parser (BSD-3-Clause)",
    trustWarning: "Public third-party nodes. Upstream HTTP checks and SemkaVPN Xray checks do not establish operator identity or trust; avoid sensitive accounts and traffic.",
    allowedProtocols: ["vless"],
    deniedRegions: ["RU", "BY"],
    minRefreshMinutes: 60,
    requireTlsOrReality: true,
  },
] as const).map((source) => {
  const hasPublicShareEvidence = source.permissionGranted === true &&
    source.publicAccessGranted === true &&
    source.publicAccessBasis === "publisher-public-share" &&
    Boolean(source.rightsEvidenceUrl && source.publicAccessEvidenceUrl);
  return {
    ...source,
    activeCheckGranted: source.activeCheckGranted ?? hasPublicShareEvidence,
    activeCheckEvidenceUrl: source.activeCheckEvidenceUrl ??
      (hasPublicShareEvidence ? source.publicAccessEvidenceUrl : undefined),
  };
});

export type SourceFetchResult = IngestResult & { fetched: boolean; reason?: string };

type SourceCacheEntry = { fetchedAt: number; result: SourceFetchResult };
const sourceCache = new Map<string, SourceCacheEntry>();
const MAX_SOURCE_CACHE_ENTRIES = 100;

type ConfiguredSource = {
  id: string;
  url: string;
  permissionGranted: true;
  publicAccessGranted: true;
  activeCheckGranted: true;
  publicAccessBasis: "operator-consent";
  rightsEvidenceUrl: string;
  publicAccessEvidenceUrl: string;
  activeCheckEvidenceUrl: string;
  attribution: string;
  minRefreshMinutes?: number;
};

function stripHostBrackets(hostname: string): string {
  return hostname.startsWith("[") && hostname.endsWith("]") ? hostname.slice(1, -1) : hostname;
}

function isHttpsUrl(value: unknown): value is string {
  if (typeof value !== "string") return false;
  try {
    const url = new URL(value);
    const hostname = stripHostBrackets(url.hostname);
    return url.protocol === "https:" &&
      hostname.length > 0 &&
      !url.username &&
      !url.password &&
      !url.hash &&
      (isIP(hostname) === 0 || isPublicIpAddress(hostname));
  } catch {
    return false;
  }
}

function sourceFailure(sourceId: string, reason: string): SourceFetchResult {
  return {
    fetched: false,
    nodes: [],
    rejected: [{ sourceId, reason }],
    reason,
  };
}

const MAX_SOURCE_BYTES = 5_000_000;

/**
 * Additional feeds are operator-configured in SEMKAVPN_VLESS_SOURCES_JSON.
 * Feed publication, public end-user access, and active checks are independent
 * permissions. Custom feeds require HTTPS evidence for each permission; a
 * publisher's public import instructions do not stand in for operator consent.
 */
export function getConfiguredVlessSources(
  raw = process.env.SEMKAVPN_VLESS_SOURCES_JSON,
): VlessSource[] {
  const configured: ConfiguredSource[] = [];
  if (raw?.trim()) {
    let parsed: unknown;
    try {
      parsed = JSON.parse(raw);
    } catch {
      throw new Error("SEMKAVPN_VLESS_SOURCES_JSON must contain valid JSON");
    }
    if (!Array.isArray(parsed) || parsed.length > 100) {
      throw new Error("SEMKAVPN_VLESS_SOURCES_JSON must be an array of at most 100 feeds");
    }
    for (const [index, item] of parsed.entries()) {
      if (!item || typeof item !== "object" || Array.isArray(item)) {
        throw new Error(`VLESS source ${index + 1} must be an object`);
      }
      const source = item as Record<string, unknown>;
      if (source.permissionGranted !== true) {
        throw new Error(`VLESS source ${index + 1} is not explicitly authorized for redistribution`);
      }
      if (source.publicAccessGranted !== true) {
        throw new Error(`VLESS source ${index + 1} has no explicit public end-user access authorization from its server operator`);
      }
      if (source.activeCheckGranted !== true) {
        throw new Error(`VLESS source ${index + 1} has no explicit server-operator authorization for active checks`);
      }
      if (typeof source.id !== "string" || !/^[a-z0-9][a-z0-9._-]{1,63}$/i.test(source.id)) {
        throw new Error(`VLESS source ${index + 1} has an invalid id`);
      }
      if (!isHttpsUrl(source.url)) {
        throw new Error(`VLESS source ${source.id} must use an HTTPS feed URL`);
      }
      if (!isHttpsUrl(source.rightsEvidenceUrl)) {
        throw new Error(`VLESS source ${source.id} must include an HTTPS rights-evidence URL for feed redistribution`);
      }
      if (!isHttpsUrl(source.publicAccessEvidenceUrl)) {
        throw new Error(`VLESS source ${source.id} must include an HTTPS server-operator public-access evidence URL`);
      }
      if (!isHttpsUrl(source.activeCheckEvidenceUrl)) {
        throw new Error(`VLESS source ${source.id} must include an HTTPS server-operator active-check evidence URL`);
      }
      if (typeof source.attribution !== "string" || source.attribution.trim().length < 3 || source.attribution.length > 300) {
        throw new Error(`VLESS source ${source.id} must include a short attribution`);
      }
      if (source.minRefreshMinutes !== undefined && (!Number.isInteger(source.minRefreshMinutes) || Number(source.minRefreshMinutes) < 60 || Number(source.minRefreshMinutes) > 1440)) {
        throw new Error(`VLESS source ${source.id} minRefreshMinutes must be an integer from 60 to 1440`);
      }
      configured.push({
        id: source.id,
        url: source.url,
        permissionGranted: true,
        publicAccessGranted: true,
        activeCheckGranted: true,
        publicAccessBasis: "operator-consent",
        rightsEvidenceUrl: source.rightsEvidenceUrl,
        publicAccessEvidenceUrl: source.publicAccessEvidenceUrl,
        activeCheckEvidenceUrl: source.activeCheckEvidenceUrl,
        attribution: source.attribution.trim(),
        ...(typeof source.minRefreshMinutes === "number" ? { minRefreshMinutes: source.minRefreshMinutes } : {}),
      });
    }
  }

  const seenIds = new Set<string>();
  const seenUrls = new Set<string>();
  const custom: VlessSource[] = [];
  for (const source of configured) {
    const normalizedUrl = new URL(source.url).toString();
    if (seenIds.has(source.id) || seenUrls.has(normalizedUrl)) continue;
    seenIds.add(source.id);
    seenUrls.add(normalizedUrl);
    custom.push({
      ...source,
      allowedProtocols: ["vless"],
      deniedRegions: ["RU", "BY"],
    });
  }
  return [...researchedSources, ...custom];
}

export async function fetchApprovedVlessSource(
  source: VlessSource,
  fetchImpl: typeof fetch = fetch,
  resolveAddresses: (hostname: string) => Promise<string[]> = resolveHostAddresses,
): Promise<SourceFetchResult> {
  if (!source.permissionGranted) {
    return {
      fetched: false,
      nodes: [],
      rejected: [{ sourceId: source.id, reason: "Source permission is not granted" }],
      reason: "disabled until endpoint publication rights are documented",
    };
  }
  if (!source.publicAccessGranted) {
    return {
      fetched: false,
      nodes: [],
      rejected: [{ sourceId: source.id, reason: "Public end-user access is not authorized by the server operator" }],
      reason: "disabled until public access permission is documented",
    };
  }
  const publicSourceMode =
    source.publicAccessBasis === "operator-consent" ||
    source.publicAccessBasis === "publisher-public-share";
  if (
    source.activeCheckGranted !== true ||
    !publicSourceMode ||
    !isHttpsUrl(source.rightsEvidenceUrl) ||
    !isHttpsUrl(source.publicAccessEvidenceUrl) ||
    !isHttpsUrl(source.activeCheckEvidenceUrl)
  ) {
    return {
      fetched: false,
      nodes: [],
      rejected: [{ sourceId: source.id, reason: "The source has no complete HTTPS evidence for public use and active checks" }],
      reason: "disabled until public-feed usage and active-check evidence are configured",
    };
  }
  let feedUrl: URL;
  try {
    feedUrl = new URL(source.url);
  } catch {
    return sourceFailure(source.id, "Source URL is invalid");
  }
  if (!isHttpsUrl(source.url)) return sourceFailure(source.id, "Source must use a public HTTPS URL without embedded credentials");
  let feedAddresses: string[] = [];
  try {
    const hostname = stripHostBrackets(feedUrl.hostname);
    feedAddresses = Array.from(new Set(await resolveAddresses(hostname)));
    if (feedAddresses.length === 0 || feedAddresses.some((address) => !isPublicIpAddress(address))) {
      return sourceFailure(source.id, "Source host resolves to a private, reserved, or non-public IP address");
    }
  } catch {
    return sourceFailure(source.id, "Source host could not be resolved to public IP addresses");
  }
  const cacheKey = `${source.id}|${source.url}`;
  const minRefreshMs = Math.max(0, source.minRefreshMinutes ?? 0) * 60_000;
  const cached = sourceCache.get(cacheKey);
  if (cached && minRefreshMs > 0 && Date.now() - cached.fetchedAt < minRefreshMs) {
    return { ...cached.result, reason: "Reused cached feed within its minimum refresh interval" };
  }
  const response = fetchImpl === fetch
    ? await fetchSafeHttps(feedUrl, { initialAddresses: feedAddresses, resolveAddresses, timeoutMs: 15_000 })
    : await fetchImpl(source.url, {
        headers: { accept: "text/plain, application/json" },
        redirect: "error",
        signal: AbortSignal.timeout(15_000),
      });
  if (!response.ok) {
    return {
      fetched: false,
      nodes: [],
      rejected: [{ sourceId: source.id, reason: `Source returned HTTP ${response.status}` }],
      reason: "source fetch failed",
    };
  }
  const contentLength = Number(response.headers.get("content-length") ?? "0");
  if (contentLength > MAX_SOURCE_BYTES) {
    return {
      fetched: false,
      nodes: [],
      rejected: [{ sourceId: source.id, reason: "Source exceeds 5 MB safety limit" }],
      reason: "source too large",
    };
  }
  let payload: string | null;
  try {
    payload = await readLimitedResponseText(response, MAX_SOURCE_BYTES);
  } catch (error) {
    return sourceFailure(source.id, error instanceof Error ? error.message : "Source response could not be read");
  }
  if (payload === null) {
    return {
      fetched: false,
      nodes: [],
      rejected: [{ sourceId: source.id, reason: "Source exceeds 5 MB safety limit" }],
      reason: "source too large",
    };
  }
  const result: SourceFetchResult = { fetched: true, ...parseVlessPayload(payload, source) };
  if (minRefreshMs > 0) {
    sourceCache.set(cacheKey, { fetchedAt: Date.now(), result });
    if (sourceCache.size > MAX_SOURCE_CACHE_ENTRIES) {
      const oldest = sourceCache.keys().next().value;
      if (oldest) sourceCache.delete(oldest);
    }
  }
  return result;
}
