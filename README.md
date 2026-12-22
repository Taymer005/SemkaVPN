# SemkaVPN

SemkaVPN is a mobile-first, **VLESS-only** VPN control plane. WireGuard, OpenVPN, Shadowsocks, Hysteria2, VMess, Trojan, and other protocols are not supported.

## Current status

The project includes a responsive dashboard, honest not-configured infrastructure states, a tested 60-minute UTC rotation engine, a background scheduler abstraction, VLESS URI/subscription builders, a universal VLESS/JSON/Base64 ingestion parser, a permission-gated source registry, a real Xray-to-HTTPS probe, TON wallet QR support, route manifest, health endpoint, Docker Compose, and Xray/VLESS deployment templates. It does not invent endpoints, UUIDs, domains, TLS/Reality keys, or working server links.

The production VLESS path still requires real VPS nodes running a VLESS-compatible server such as Xray, operator-provided endpoint/domain, port, UUID issuance, transport, TLS/Reality settings, health checks, subscription hosting, and a client refresh strategy. Deployment templates are in `deploy/`; they do not create or claim production nodes. Provider lifecycle planning and safe replacement logic are in `server/infrastructure/` and `deploy/providers.md`; provisioning remains fail-closed until a provider account, API credentials, and budget are explicitly configured. Until these exist, VLESS actions remain unavailable rather than pretending to work.

## Source ingestion and verification

`server/vless/ingest.ts` extracts VLESS URIs from raw text, Base64 subscriptions, and common JSON outbounds, validates transport/security parameters, applies region filters, and deduplicates nodes. `server/vless/sources.ts` contains researched public feeds, but every one is disabled until endpoint-level publication permission is documented. A repository license or public raw URL is not treated as permission to redistribute third-party IPs, UUIDs, domains, or Reality keys.

`server/vless/xray-check.ts` starts a local Xray SOCKS5 inbound and runs an HTTPS probe through the VLESS outbound. A syntactically valid URI, an open TCP port, or a source's claimed latency never marks a node healthy. If Xray is unavailable or the HTTPS probe fails, the node remains unverified/failed. Research notes and the current source decisions are in `research-source-generators.md`, `research-source-aggregators.md`, `research-source-checkers.md`, and `research-source-hosting.md`.

## Live VLESS pool refresh

The deployed backend starts an initial refresh and then repeats every 60 minutes by default. It fetches up to 100 operator-approved HTTPS feeds, accepts only VLESS, deduplicates entries, resolves public IP geolocation, excludes Russia and Belarus, and verifies each remaining candidate with a real Xray HTTPS probe. The public URI country label is never trusted. Verified servers are sorted by measured latency, so the first subscription entry and `/api/vless/auto` always point to the current fastest verified node.

Endpoints: `/api/vless/status`, `/api/vless/auto`, and `/sub/auto` (base64 VLESS subscription for HAPP-compatible clients). The pool is refreshed as one snapshot; if no server passes checks, endpoints return an unavailable status rather than a fake config.

Five researched public feeds remain disabled until redistribution permission is explicitly attested. Add permitted feeds through `SEMKAVPN_VLESS_SOURCES_JSON`; format and policy are documented in [docs/vless-refresh.md](docs/vless-refresh.md). The Docker image includes a pinned Xray verifier. GitHub Actions validates the image; the hourly refresh itself runs in the deployed backend process.
 
## VLESS user flow

For every active user, the backend will generate a unique `vless://` URI. The user can copy the URI, invoke an import action, copy the configuration, or scan a QR code containing the actual VLESS URI. The same user can receive a subscription URL whose base64-encoded VLESS list is regenerated when healthy servers or credentials change.

Compatible clients include v2rayNG, v2rayN, Hiddify, NekoBox, and other clients that support the selected VLESS transport and security settings. Import compatibility must be tested against the actual client and server profile before a configuration is marked ready.

## Rotation

The background scheduler runs a 60-minute UTC reconciliation cycle, filters unhealthy nodes, avoids the previous node when alternatives exist, scores latency and load, supports immediate failover, and updates the user subscription output. If only one healthy node exists, it holds instead of faking a rotation. Event IDs and persisted state must make retries idempotent.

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
