import { existsSync, readFileSync, statSync } from "node:fs";
import { resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { decodeSubscription, HAPP_PROFILE_TITLE_DIRECTIVE, HAPP_PROFILE_UPDATE_DIRECTIVE, HAPP_XRAY_TUN_DIRECTIVE } from "../server/vless/link";

export function validateStaticArtifacts(
  output = resolve("dist/public"),
  base = process.env.VITE_SEMKAVPN_BASE ?? "/",
) {
  const baseUrl = new URL(base, "https://semkavpn.invalid");
  const basePath = baseUrl.pathname;
  if (!basePath.endsWith("/")) throw new Error("VITE_SEMKAVPN_BASE must end with a slash");

  const html = readFileSync(resolve(output, "index.html"), "utf8");
  const fallbackPath = resolve(output, "404.html");
  if (!existsSync(fallbackPath) || readFileSync(fallbackPath, "utf8") !== html) {
    throw new Error("SPA 404 fallback must match index.html");
  }
  const references = Array.from(html.matchAll(/(?:src|href)="([^"]+)"/g), (match) => match[1]);
  for (const reference of references) {
    if (/^(?:https?:|data:|#)/.test(reference)) continue;
    const resolved = new URL(reference, new URL(basePath, baseUrl.origin));
    if (resolved.origin !== baseUrl.origin) continue;
    if (!resolved.pathname.startsWith(basePath)) throw new Error(`Asset ${reference} escapes base path ${basePath}`);
    const relativePath = resolved.pathname.slice(basePath.length);
    const file = resolve(output, relativePath);
    if (file !== output && !file.startsWith(output + sep)) throw new Error(`Asset ${reference} escapes output directory`);
    if (!existsSync(file) || !statSync(file).isFile()) throw new Error(`Static asset is missing: ${reference}`);
  }

  const status = JSON.parse(readFileSync(resolve(output, "api/vless/status.json"), "utf8"));
  const automatic = JSON.parse(readFileSync(resolve(output, "api/vless/auto.json"), "utf8"));
  const subscription = readFileSync(resolve(output, "sub/auto.txt"), "utf8");
  let entries: string[];
  try {
    entries = decodeSubscription(subscription);
  } catch {
    throw new Error("Subscription artifact must contain canonical base64");
  }

  const privateFields = new Set([
    "uuid", "publickey", "shortid", "spiderx", "fingerprint", "tlsservername", "wshost",
    "path", "servicename", "alpn", "flow", "password", "token", "secret", "privatekey", "uri",
  ]);
  const checkPublicStatus = (value: unknown) => {
    if (Array.isArray(value)) {
      value.forEach(checkPublicStatus);
      return;
    }
    if (value === null || typeof value !== "object") return;
    for (const [key, nested] of Object.entries(value as Record<string, unknown>)) {
      const normalized = key.replace(/[-_]/g, "").toLowerCase();
      if (privateFields.has(normalized)) throw new Error("Public status contains private VLESS configuration fields");
      checkPublicStatus(nested);
    }
  };
  checkPublicStatus(status);
  if (status.stale) {
    if (status.verifiedCount !== 0 || status.servers.length !== 0 || automatic !== null || subscription !== "") {
      throw new Error("Stale artifacts must not expose configurations");
    }
  } else if (status.verifiedCount === 0) {
    if (automatic !== null || subscription !== "") throw new Error("Empty pool must not publish a subscription");
  } else {
    const links = entries.filter((entry) => entry.startsWith("vless://"));
    const directives = entries.filter((entry) => entry.startsWith("#"));
    if (
      entries[0] !== HAPP_PROFILE_TITLE_DIRECTIVE ||
      entries[1] !== HAPP_PROFILE_UPDATE_DIRECTIVE ||
      entries[2] !== HAPP_XRAY_TUN_DIRECTIVE ||
      directives.length !== 3
    ) {
      throw new Error("HAPP subscription must include its title, request a one-hour profile update interval, and enable Xray TUN");
    }
    if (entries.some((entry) => !entry.startsWith("vless://") && !entry.startsWith("#"))) {
      throw new Error("Subscription contains an unsupported entry");
    }
    if (status.servers.length !== status.verifiedCount || links.length !== status.verifiedCount) {
      throw new Error("Verified metadata and subscription counts differ");
    }
    if (!automatic?.server?.uri?.startsWith("vless://")) throw new Error("Missing fastest VLESS URI");
    const normalizedFirst = links[0].split("#", 1)[0];
    const normalizedFastest = automatic.server.uri.split("#", 1)[0];
    if (normalizedFirst !== normalizedFastest) throw new Error("Fastest VLESS URI does not match subscription order");
    if (automatic.server.label !== "SemkaVPN - Auto") throw new Error("Missing fastest-node dashboard alias");
    const numberedLabels = links.map((link) => decodeURIComponent(new URL(link).hash.slice(1)));
    if (numberedLabels.some((label, index) => label !== status.servers[index]?.label)) {
      throw new Error("Country server labels do not match public status metadata");
    }
    if (status.fastest?.id !== status.servers[0]?.id) throw new Error("Fastest node does not match subscription order");
  }

  return { base: basePath, assets: references.length, stale: status.stale, verifiedCount: status.verifiedCount };
}

const entryPath = process.argv[1] ? resolve(process.argv[1]) : "";
if (entryPath && entryPath === resolve(fileURLToPath(import.meta.url))) {
  console.log(JSON.stringify(validateStaticArtifacts()));
}
