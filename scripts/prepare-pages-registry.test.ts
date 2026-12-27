import { mkdtemp, readFile, rm, stat, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { createEmptyVlessRegistryState } from "../server/vless/registry-store";
import { writePagesRegistryFile } from "./prepare-pages-registry";

const directories: string[] = [];

async function makeTarget(): Promise<string> {
  const directory = await mkdtemp(join(tmpdir(), "semkavpn-pages-registry-test-"));
  directories.push(directory);
  return join(directory, "private", "registry.json");
}

afterEach(async () => {
  await Promise.all(directories.splice(0).map((directory) => rm(directory, { recursive: true, force: true })));
});

describe("Pages registry preparation", () => {
  it("writes a valid registry to a private runner file", async () => {
    const target = await makeTarget();
    const raw = JSON.stringify(createEmptyVlessRegistryState());

    expect(await writePagesRegistryFile(raw, target)).toBe(0);
    expect(JSON.parse(await readFile(target, "utf8"))).toEqual(createEmptyVlessRegistryState());
    if (process.platform !== "win32") {
      expect((await stat(target)).mode & 0o777).toBe(0o600);
    }
  });

  it("rejects malformed JSON without creating a file", async () => {
    const target = await makeTarget();

    await expect(writePagesRegistryFile("{", target)).rejects.toThrow("valid JSON");
    await expect(readFile(target, "utf8")).rejects.toThrow();
  });

  it("rejects a JSON object that is not a valid registry state", async () => {
    const target = await makeTarget();

    await expect(writePagesRegistryFile(JSON.stringify({ version: 1, servers: [], history: "invalid" }), target))
      .rejects.toThrow("valid version-1 VLESS registry state");
    await expect(readFile(target, "utf8")).rejects.toThrow();
  });

  it("refuses to overwrite an existing registry file", async () => {
    const target = await makeTarget();
    const original = "keep";
    const raw = JSON.stringify(createEmptyVlessRegistryState());
    const { mkdir } = await import("node:fs/promises");
    const { dirname } = await import("node:path");
    await mkdir(dirname(target), { recursive: true });
    await writeFile(target, original, "utf8");

    await expect(writePagesRegistryFile(raw, target)).rejects.toThrow();
    expect(await readFile(target, "utf8")).toBe(original);
  });

  it("rejects oversized registry input", async () => {
    const target = await makeTarget();

    await expect(writePagesRegistryFile(" ".repeat(5_000_001), target)).rejects.toThrow("5 MB");
  });
});
