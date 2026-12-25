# SemkaVPN

SemkaVPN is a mobile-first, **VLESS-only** VPN control plane. WireGuard, OpenVPN, Shadowsocks, Hysteria2, VMess, Trojan, and other protocols are not supported.

## Current status

The project includes a responsive dashboard, explicit not-configured infrastructure states, a 60-minute VLESS pool refresh runtime, VLESS URI/subscription builders, a VLESS/JSON/Base64 ingestion parser, a permission-gated source registry, a real Xray-to-HTTPS probe, TON wallet QR support, a route manifest, a health endpoint, Docker Compose, and Xray/VLESS deployment templates. The refresh runtime verifies configured sources; it does not provision servers, invent credentials, or force a connected client to switch servers.

The production VLESS path still requires real VPS nodes running a VLESS-compatible server such as Xray, operator-provided endpoint/domain, port, UUID issuance, transport, TLS/Reality settings, health checks, subscription hosting, and a client refresh strategy. Deployment templates are in `deploy/`; they do not create or claim production nodes. Provider lifecycle planning and safe replacement logic are in `server/infrastructure/` and `deploy/providers.md`; provisioning remains fail-closed until a provider account, API credentials, and budget are explicitly configured. Until these exist, VLESS actions remain unavailable rather than pretending to work.

## Source ingestion and verification

`server/vless/ingest.ts` extracts VLESS URIs from raw text, Base64 subscriptions, and common JSON outbounds, validates transport/security parameters, applies region filters, and deduplicates nodes. `server/vless/sources.ts` records 10 researched candidates; five public-share feeds are enabled because their publishers openly offer client-import subscriptions: Abc Configs, Pawdroid Free-servers, AU1Rxx, NodesRadar, and FoxDetector. These feeds are third-party infrastructure with unknown operators, so the app retains attribution and trust warnings; a successful Xray probe establishes reachability, not operator trust or privacy. On the latest completed CI sample (25 Dec 2026, commit 8ad3d6e), the five feeds yielded 2,488 parsed candidates and 233 nodes that passed GeoIP and a real Xray HTTPS probe: AU1Rxx 83, Pawdroid 3, NodesRadar 76, FoxDetector 72, Abc Configs 0 (its 11 entries failed ID validation). This is a CI snapshot, not a production pool: GitHub Pages and the production backend are not deployed, and no public HAPP subscription URL is available yet. Custom feeds still require separate redistribution and public-access evidence through the [authorized feed issue form](.github/ISSUE_TEMPLATE/authorized-vless-feed.yml); never publish raw VLESS links or UUIDs in issues.

`server/vless/xray-check.ts` starts a local Xray SOCKS5 inbound and runs an HTTPS probe through the VLESS outbound. A syntactically valid URI, an open TCP port, or a source's claimed latency never marks a node healthy. If Xray is unavailable or the HTTPS probe fails, the node remains unverified/failed. Research notes and the current source decisions are in `research-source-generators.md`, `research-source-aggregators.md`, `research-source-checkers.md`, and `research-source-hosting.md`.

## Live VLESS pool refresh

The deployed backend starts an initial refresh and then repeats every 60 minutes by default. It fetches up to 100 operator-approved HTTPS feeds, accepts only VLESS, deduplicates entries, resolves public IP geolocation, excludes Russia and Belarus, and verifies each remaining candidate with a real Xray HTTPS probe. The public URI country label is never trusted. Verified servers are sorted by measured latency, so the first subscription entry and `/api/vless/auto` always point to the current fastest verified node.

Endpoints: `/api/vless/status`, `/api/vless/auto`, and `/sub/auto` (base64 HAPP-compatible VLESS subscription). Non-empty subscriptions include `#profile-update-interval: 1`, asking HAPP to schedule a refresh every hour. Operating-system scheduling may delay the refresh; HAPP documents a retry on the next app launch if a scheduled update was missed. The pool is refreshed as one snapshot; if no server passes checks, endpoints return an unavailable status rather than a fake config. Static Pages artifacts also fail closed: snapshots older than 90 minutes or with invalid/future timestamps publish no server links or subscription credentials.

Ten built-in feed candidates are recorded. Five publisher-public-share feeds are enabled: Abc Configs (Unlicense list with explicit copy/import/connect instructions), Pawdroid Free-servers (public free-node subscription), AU1Rxx (one-click V2Ray client subscription), NodesRadar (VLESS-only client subscription), and FoxDetector (VLESS-only subscription with its own Xray/sing-box checks). Upstream snapshot counts vary and are not working-node counts. All five are attributed and clearly marked as third-party/untrusted because the underlying server operators are not identified; only TLS/REALITY VLESS links continue to GeoIP and SemkaVPN's own Xray HTTPS verification. BIN Network remains disabled because its VLESS entries are pilot-only and require acknowledgement; FastNodes remains disabled because its generated-output terms leave third-party rights to the consumer. Custom feeds still require separate redistribution and public-access evidence through `SEMKAVPN_VLESS_SOURCES_JSON`; see [docs/vless-refresh.md](docs/vless-refresh.md).
 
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
