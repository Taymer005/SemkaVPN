import { execFileSync, spawn, type ChildProcess } from "node:child_process";
import { once } from "node:events";
import { mkdtemp, rm } from "node:fs/promises";
import { Socket } from "node:net";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import { writePagesRegistryFile } from "../../scripts/prepare-pages-registry";
import { parseVlessPayload } from "./ingest";
import { decodeSubscription } from "./link";
import { refreshVlessPool } from "./refresh";
import { createVlessRegistryStore } from "./registry-store";
import { createStaticVlessArtifacts } from "./static-publish";
import { checkVlessWithXray } from "./xray-check";

/*
 * Real VLESS + REALITY traffic against a throwaway Xray server. It runs only when
 * SEMKAVPN_E2E_XRAY points at an Xray binary and the test address is bound to the
 * loopback interface:  sudo ip addr add 45.45.45.45/32 dev lo
 * Nothing created here is published, and it says nothing about public servers.
 */
const xray = process.env.SEMKAVPN_E2E_XRAY?.trim() ?? "";
const address = process.env.SEMKAVPN_E2E_ADDRESS ?? "45.45.45.45";
const probeUrl = process.env.SEMKAVPN_E2E_PROBE_URL ?? "https://www.gstatic.com/generate_204";
const speedTestUrl = process.env.SEMKAVPN_E2E_SPEED_URL ?? "https://registry.npmjs.org/typescript/-/typescript-5.9.3.tgz";
const port = 8443;

async function waitForServer(): Promise<void> {
  for (let attempt = 0; attempt < 100; attempt += 1) {
    const open = await new Promise<boolean>((resolve) => {
      const socket = new Socket();
      socket.once("connect", () => { socket.destroy(); resolve(true); });
      socket.once("error", () => { socket.destroy(); resolve(false); });
      socket.connect(port, address);
    });
    if (open) return;
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  throw new Error("Test Xray server did not start");
}

describe.skipIf(!xray)("end to end with a real Xray server", () => {
  let server: ChildProcess | undefined;
  let directory = "";

  afterAll(async () => {
    server?.kill("SIGKILL");
    if (directory) await rm(directory, { recursive: true, force: true });
  });

  it("publishes an installer link that connects, drops it while down and restores it", async () => {
    directory = await mkdtemp(join(tmpdir(), "semkavpn-e2e-"));
    const output = execFileSync("bash", ["deploy/scripts/install-xray-node.sh"], {
      env: {
        ...process.env,
        CONFIG_ONLY_DIR: directory,
        XRAY_BIN: xray,
        PUBLIC_ADDRESS: address,
        PORT: String(port),
        REALITY_TARGET: "github.com:443",
        SERVER_LABEL: "E2E test node",
        OPERATOR_NAME: "e2e-test",
        SEMKAVPN_CONSENT: "yes",
      },
      stdio: ["ignore", "pipe", "ignore"],
    }).toString();
    const entry = JSON.parse(output.match(/^SEMKAVPN_ENTRY=(.+)$/m)![1]);
    entry.consentUrl = "https://github.com/Taymer005/SemkaVPN/issues/1";

    const registryFile = join(directory, "registry", "registry.json");
    expect(await writePagesRegistryFile(JSON.stringify({ nodes: [entry] }), registryFile)).toBe(1);
    const store = createVlessRegistryStore(registryFile);
    const check = (node: Parameters<typeof checkVlessWithXray>[0]) =>
      checkVlessWithXray(node, { xrayBinary: xray, probeUrl, speedTestUrl, retries: 1 });
    const refresh = async () => refreshVlessPool([], {
      registeredServers: (await store.load()).servers,
      registryStore: store,
      // GeoIP is the only substitute: the test address has no real location.
      geolocate: async () => ({ address, country: "DE" }),
      checkNode: check,
    });
    const startServer = async () => {
      server = spawn(xray, ["run", "-c", join(directory, "config.json")], {
        env: { ...process.env, XRAY_LOCATION_ASSET: dirname(xray) },
        stdio: "ignore",
      });
      await waitForServer();
    };

    await startServer();
    const working = await refresh();
    expect(working.registeredVerifiedCount).toBe(1);
    expect(working.fastest?.speedKbps).toBeGreaterThan(0);

    const links = decodeSubscription(createStaticVlessArtifacts(working).subscription).filter((line) => line.startsWith("vless://"));
    expect(links).toHaveLength(1);
    // The exact URI a client would import from the subscription must itself connect.
    const imported = parseVlessPayload(links[0], {
      id: "imported", url: "https://example.org/sub", permissionGranted: true, publicAccessGranted: true, allowedProtocols: ["vless"],
    }).nodes[0];
    expect((await check(imported)).status).toBe("verified");
    // A server that connects but cannot transfer data fast enough is not "working".
    const tooSlow = await checkVlessWithXray(imported, { xrayBinary: xray, probeUrl, speedTestUrl, minSpeedKbps: 1e12 });
    expect(tooSlow.status).toBe("failed");

    server!.kill("SIGKILL");
    await once(server!, "close");
    const down = await refresh();
    expect(down.verifiedCount).toBe(0);
    expect(createStaticVlessArtifacts(down).subscription).toBe("");

    await startServer();
    expect((await refresh()).verifiedCount).toBe(1);
  }, 180_000);
});
