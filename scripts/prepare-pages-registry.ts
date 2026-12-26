import { mkdir, writeFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { buildRegistryFromOperatorNodes, isOperatorNodeList } from "../server/vless/registry-nodes";
import { isValidVlessRegistryState } from "../server/vless/registry-store";

const MAX_REGISTRY_JSON_BYTES = 5_000_000;

export async function writePagesRegistryFile(raw: string, filePath: string): Promise<number> {
  if (Buffer.byteLength(raw, "utf8") > MAX_REGISTRY_JSON_BYTES) {
    throw new Error("VLESS registry secret exceeds the 5 MB safety limit");
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    throw new Error("SEMKAVPN_VLESS_REGISTRY_JSON must contain valid JSON");
  }

  // Short format: a list of operator links, converted here into full registry records.
  if (isOperatorNodeList(parsed)) {
    const { state, rejected } = buildRegistryFromOperatorNodes(parsed.nodes);
    for (const reason of rejected) console.warn(`::warning::Skipped operator ${reason}`);
    parsed = state;
  }

  if (!isValidVlessRegistryState(parsed)) {
    throw new Error("SEMKAVPN_VLESS_REGISTRY_JSON is not a valid version-1 VLESS registry state");
  }

  const target = resolve(filePath);
  await mkdir(dirname(target), { recursive: true, mode: 0o700 });
  await writeFile(target, JSON.stringify(parsed), {
    encoding: "utf8",
    mode: 0o600,
    flag: "wx",
  });

  return parsed.servers.length;
}

async function main(): Promise<void> {
  const raw = process.env.SEMKAVPN_VLESS_REGISTRY_JSON ?? "";
  const target = process.env.SEMKAVPN_VLESS_REGISTRY_FILE?.trim();
  if (!raw.trim()) {
    console.log("No approved-node registry secret configured; skipping registry preparation.");
    return;
  }
  if (!target) {
    throw new Error("SEMKAVPN_VLESS_REGISTRY_FILE must point to a runner-temporary file");
  }

  const count = await writePagesRegistryFile(raw, target);
  console.log(`Prepared ${count} validated registry record(s).`);
}

const invokedPath = process.argv[1] ? pathToFileURL(resolve(process.argv[1])).href : "";
if (import.meta.url === invokedPath) {
  main().catch((error) => {
    console.error("Unable to prepare approved VLESS registry:", error instanceof Error ? error.message : "unknown error");
    process.exitCode = 1;
  });
}
