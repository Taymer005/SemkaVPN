# SemkaVPN

SemkaVPN is a mobile-first, **VLESS-only** VPN control plane. WireGuard, OpenVPN, Shadowsocks, Hysteria2, VMess, Trojan, and other protocols are not supported.

## Current status

The repository contains a responsive dashboard, VLESS ingestion and subscription builders, a permission-gated source registry, Xray-based connectivity checks, GitHub Pages publishing, and deployment templates. The Pages workflow does not provision VLESS servers or issue server credentials. Built-in third-party feeds stay disabled until separate rights to redistribute feed data, offer public access, and perform active checks are documented.

The live status artifact at [`api/vless/status.json`](https://taymer005.github.io/SemkaVPN/api/vless/status.json) reports the current published snapshot. Check its `checkedAt` timestamp and `stale` field before using a subscription. GitHub Pages is static: if its scheduled workflow does not run, it cannot expire a previously published HAPP file by itself. The dashboard calculates freshness from `checkedAt`, but the HAPP URL needs a later deployment to remove an old pool.

## Verification limits and trust

The Xray check runs from a GitHub-hosted runner and tests a specific HTTPS route at that point in time. The post-deployment Pages check confirms that the published status, auto-selection artifact, and HAPP subscription are internally consistent. Neither check proves that a node works from a particular iPhone, mobile carrier, Wi-Fi network, or HAPP client, nor that it will remain available.

SemkaVPN does not own third-party servers. A publisher's public-share instructions do not establish server-operator permission for redistribution or active checks. A successful probe is not a security or privacy audit.

A syntactically valid VLESS URI, a successful Xray probe from CI, and a working HAPP connection on a user's device are three different levels of evidence. The project must not describe a server as guaranteed to work on a device unless that exact client-and-network path has been tested.

## Source ingestion and verification

`server/vless/ingest.ts` parses supported VLESS URI, Base64, and structured configuration inputs, validates transport and security fields, applies region filters, and deduplicates entries. `server/vless/sources.ts` keeps research candidates disabled until the feed owner permits data redistribution and the server operator permits both public access and active Xray checks. Custom feeds need three separate HTTPS evidence URLs and attribution; missing or invalid permission data fails closed.

The Xray checker starts a local Xray instance and tests an HTTPS route through it. This is stronger than accepting a feed's own "working" label, but it remains a point-in-time test from the runner's network. Source diagnostics should be read alongside the aggregate counters: a large parsed-candidate count is not the same as a large number of unique published nodes.

## Live VLESS pool refresh

The GitHub Pages workflow refreshes its static snapshot on a schedule, filters and deduplicates parsed entries, and publishes only entries that pass the configured checks. If refresh, permission, quality, or retention checks fail, it publishes a redacted status with no server metadata, a null auto selection, and an empty subscription. A missed workflow run cannot update a static file; the dashboard still reports its age from `checkedAt`.

The fastest entry is selected by the measured probe latency in the current snapshot. This does not force HAPP or another client to reconnect or switch an already active connection. CI success and subscription parsing are not evidence of an iPhone/HAPP connection.

### Contribute an own or volunteer server

Operators who own a VLESS node or are authorized by its owner can offer it through the [volunteer server issue form](.github/ISSUE_TEMPLATE/volunteer-vless-server.yml). The public form records authority, redistribution/public-access/active-check consent, evidence URLs, and capacity limits. **Never post VLESS URIs, UUIDs, Reality keys, SSH credentials, or private subscription links in a public issue.** A contribution is reviewed manually and is not published until permissions are accepted and the real Xray check succeeds.

### Approved own and volunteer servers

Set `SEMKAVPN_VLESS_REGISTRY_FILE` on a persistent volume to enable the authenticated `/admin` registry. Admins can register own or volunteer servers with offline VLESS validation, record independent permission/public-access/active-check evidence, run authorized checks, inspect latency/uptime/history, and delete registrations. Registry files and admin responses do not expose credentials in logs or public status. The backend subscription merges currently verified registered servers with approved feeds. The Pages workflow can also load a valid registry export from the protected Actions secret SEMKAVPN_VLESS_REGISTRY_JSON, validate it in a temporary private file, and publish only verified nodes. See [node onboarding](docs/node-onboarding.md), [the production runbook](docs/production.md), and [release checklist](docs/release-checklist.md).

## VLESS user flow

`GET /api/vless/auto` returns the fastest node from the current verified pool. `GET /sub/auto` is a shared pool subscription containing all currently verified nodes, sorted by measured latency with the fastest first. The current implementation does not issue unique per-user UUIDs or private subscriptions. The dashboard can open the fastest VLESS link in HAPP and provides both a direct-node QR and a separate HAPP subscription QR when verified nodes exist.

Compatible clients include v2rayNG, v2rayN, Hiddify, NekoBox, and other clients that support the selected VLESS transport and security settings. Import compatibility must be tested against the actual client and server profile before a configuration is marked ready.

## Rotation

The deployed backend performs an initial pool refresh at startup, then starts another refresh 60 minutes after the previous cycle completes (configurable with `SEMKAVPN_VLESS_REFRESH_MINUTES`). Each completed cycle replaces the published snapshot and sorts verified nodes by measured probe latency. The API's auto-selection points to the fastest node in that snapshot. This does not force HAPP or another client to reconnect or switch an already active connection; the client must refresh its subscription and apply the new selection according to its own behavior.

## Payment wallet

The configured public TON destination is `UQCS0hP75N7YMTd91tXhPATDMObzFqx0Dz-TBLAEi0iC4KSx`. It is a checksum-valid mainnet non-bounceable UQ-format address. The payment QR is separate from the VLESS QR. Payment remains pending until a real TON transaction verifier is configured.

## Development

```bash
pnpm install
pnpm check
pnpm test
pnpm build
pnpm dev
```

The development server uses port 3000 by default. Copy `.env.example` into the deployment secret/config store. Never put private keys, Reality private keys, seed phrases, or API secrets in Git or the browser bundle.

## Verification

```bash
pnpm check
pnpm test
pnpm build
curl http://localhost:3000/api/health
curl http://localhost:3000/manus-routes.json
```
