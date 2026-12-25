# Operational status

Последняя проверка кода и публичных источников: 25 декабря 2026 года.

## Implemented in branch feat/live-vless-refresh-auto-fastest

- Backend VLESS refresh starts immediately and repeats every 60 minutes by default; failed cycles use bounded exponential backoff and refresh cycles never overlap.
- VLESS-only ingestion, deduplication, bounded HTTPS feed retrieval, public-IP DNS pinning, GeoIP validation, and mandatory exclusion of RU/BY.
- Every candidate must pass a real Xray-to-HTTPS probe. Only verified nodes with measured latency enter the pool.
- The fastest currently verified node is returned by GET /api/vless/auto and appears first in GET /sub/auto.
- GET /api/vless/status exposes operational diagnostics without publishing VLESS credentials.
- Atomic persistent pool and registry storage are supported for backend deployments with a persistent volume.
- An authenticated admin registry supports own/volunteer nodes, separate permission evidence, authorized health checks, latency/history, and immediate removal when a registration is revoked or deleted.
- The static GitHub Pages publisher can refresh approved feeds and an optional approved own/volunteer registry every scheduled run. It reads SEMKAVPN_VLESS_REGISTRY_JSON from an Actions secret, validates the registry state, writes a temporary mode-0600 file, and removes it after publication. Only verified VLESS links are written to the public subscription; the registry file is not published.
- A public volunteer-server issue form collects operator authority, consent scope, proof URLs, region, general transport/security metadata, and capacity limits without accepting public VLESS credentials. Accepted operators must provide connection secrets privately through the protected admin onboarding path.
- A tested registry preparation helper rejects malformed/invalid state, caps input size, refuses overwrites, and has unit tests for those cases.
- GitHub Actions validates code, runs tests, performs a backend smoke test, validates static Pages output, and builds the production Docker image with the pinned Xray verifier.

## Source and permission status

- Ten researched source candidates are recorded. Five publisher-public-share feeds are enabled: Abc Configs, Pawdroid Free-servers, AU1Rxx, NodesRadar, and FoxDetector. They expose public client-import subscriptions, are attributed and marked third-party/untrusted, and are filtered to TLS/REALITY VLESS before GeoIP and SemkaVPN's own Xray HTTPS verification. Upstream-reported counts are not working-node counts. BIN Network's 22-entry VLESS pilot catalogue remains disabled because entries are pilot_only/auto_apply=false and require BIN acknowledgement; the data licence does not grant underlying server rights.
- Current provider-page audit found no official public VLESS feed with redistribution permission. VLESS.io exposes account-based service access; MeduzaVPN FREE advertises its ULTRA protocol rather than VLESS; Veli VPN is a client, not a server operator. OpenTunnel and ClaudeSSH issue personal VLESS accounts that are not authorized for SemkaVPN redistribution; Simafri explicitly excludes VPN/proxy relays; VPSFree.io advertises personal WireGuard/OpenVPN use but no public VLESS redistribution permission.
- No approved own/volunteer server has been registered.
- Feed redistribution, server public-access, and active-check permissions remain separate requirements.

## Verification status

- Latest completed CI run: **success** on commit `8ad3d6e60c9868a10dae4084510e3b13775601a3` (run [51732116230](https://github.com/Taymer005/SemkaVPN/actions/runs/51732116230)); typecheck, **264 tests**, production build, backend smoke test, static artifact validation, and Docker image build all passed.
- Static feed verification in that CI sample: **2,488 candidates**, **233 Xray/HTTPS-verified nodes** (AU1Rxx 83, Pawdroid 3, NodesRadar 76, FoxDetector 72). Six NodesRadar and seven FoxDetector candidates failed the HTTPS probe; Abc Configs had 11 invalid user IDs. Counts are time-specific and can change on the next refresh.
- The 233-node result is from the GitHub Actions runner only. It is not a deployed service or a promise of availability, privacy, or future reachability; the upstream server operators are third parties and remain unidentified.
- PR: [#1 — Implement hourly verified VLESS pool and fastest auto selection](https://github.com/Taymer005/SemkaVPN/pull/1), still open and draft.

## Live infrastructure status

- Owned VLESS/Xray nodes: **0 known**.
- Enabled third-party public-share feeds: **5** (Abc Configs, Pawdroid, AU1Rxx, NodesRadar, FoxDetector); BIN Network and four other researched candidates remain disabled.
- CI-sample verified nodes: **233** on 25.12.2026 (see verification above). Production deployed/confirmed nodes: **0** because no backend/Pages deployment is active; a successful CI sample does not create a production endpoint or public HAPP subscription.
- Public HAPP subscription: **not available** until at least one approved node passes the real Xray check.
- Production backend deployment: **not configured/verified**.
- GitHub Pages deployment: **not confirmed enabled**.
- Public VLESS feeds accepted for automatic candidate processing: **5**. This does not mean every published URI is reachable; only nodes passing TLS/REALITY policy, GeoIP, freshness and the real Xray HTTPS probe enter the pool.
- Paid VPS, domains, provider APIs or automatic billing created by this code: **none**.

The runtime does not fabricate nodes. Publisher-public-share feeds are admitted only when the publisher openly offers the catalog/subscription for client import and the catalog data can be reused; these are not claims of server ownership or operator trust. Custom feeds and own/volunteer nodes still require separate permission evidence. Every candidate must pass successful Xray verification. A running backend with persistent storage is needed for continuous API availability and admin history; the scheduled Pages-only path can publish snapshots without a continuously running backend. GitHub Actions/Pages alone do not provide a VLESS tunnel.

## Next owner-controlled actions

1. Privately register an owned or volunteer-provided VLESS server with written permission for public end-user access, redistribution, and active health checks; or provide endpoint-level source permissions.
2. Configure SEMKAVPN_VLESS_REGISTRY_JSON as a GitHub Actions secret if using Pages-only publishing, and configure SEMKAVPN_VLESS_SOURCES_JSON only for approved feeds.
3. Enable GitHub Pages in repository settings and merge the reviewed PR.
4. Test import and subscription refresh with a real HAPP client. An already active client connection cannot be forcibly switched by a subscription server; the client must refresh its subscription and apply the new selection.
