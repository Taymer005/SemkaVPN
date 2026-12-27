# SemkaVPN release checklist

## Current release boundary

The repository can build, test, smoke-test and publish static artifacts. GitHub Pages is enabled, but the live artifact's freshness and pool must be checked at release time. Built-in third-party feeds are disabled until server-operator consent is documented. CI Xray checks do not prove an HAPP/iPhone connection. Do not announce a public launch until every owner action below is complete.

## Environment variables

### Backend

- NODE_ENV=production
- PORT=3000
- HOST=0.0.0.0 — optional bind address; use 127.0.0.1 only for loopback smoke tests.
- SEMKAVPN_VLESS_REFRESH_MINUTES=60
- SEMKAVPN_VLESS_SOURCES_JSON — deployment secret containing only approved feed definitions. Every entry needs id, HTTPS url, permissionGranted: true, publicAccessGranted: true, activeCheckGranted: true, separate HTTPS rightsEvidenceUrl, publicAccessEvidenceUrl, activeCheckEvidenceUrl, and attribution.
- SEMKAVPN_VLESS_STATE_FILE=/app/.semkavpn/vless-pool.json
- SEMKAVPN_VLESS_REGISTRY_FILE=/app/.semkavpn/vless-registry.json — required for approved own/volunteer server registration and registry-backed checks.
- SEMKAVPN_CORS_ORIGIN=https://frontend.example — optional exact HTTPS origin when a separate frontend needs access; leave empty for same-origin use.
- Existing application/OAuth/storage variables from .env.example remain required for their respective features; never commit their values.

### Static GitHub Pages publishing

- VITE_SEMKAVPN_STATIC=true
- VITE_SEMKAVPN_BASE=/SemkaVPN/ for a project page, or the value supplied by actions/configure-pages.
- VITE_SEMKAVPN_BACKEND_URL=https://backend.example — optional separate HTTPS backend. Leave empty to use same-origin backend routes or static JSON artifacts. The URL must not contain credentials or fragments.
- Repository Actions secret SEMKAVPN_VLESS_SOURCES_JSON — optional approved HTTPS feed definitions.
- Repository Actions secret SEMKAVPN_VLESS_REGISTRY_JSON — optional JSON export of the approved registry state file for own/volunteer nodes. The Pages workflow validates its basic shape, writes it to a runner-temporary file with mode 0600, runs authorized checks, and removes the temporary file. The registry file itself is never uploaded as a Pages artifact.

## Deployment order

1. **Maintainer review:** leave built-in third-party feeds disabled unless the underlying server operators provide explicit permission. For any custom feed, obtain written feed-redistribution permission plus separate server-operator permission for public access and active checks. Save custom-feed evidence URLs in deployment secrets, not in Git.
2. **Owner only:** for own/volunteer nodes, register them in the protected backend /admin registry, or prepare an exported, valid registry-state JSON file. Configure SEMKAVPN_VLESS_REGISTRY_JSON as a repository Actions secret only after confirming that its nodes may be published to every Pages subscriber.
3. **Owner only:** select an HTTPS backend host with a persistent volume and no card or hidden charges only if persistent admin/history or a live API is required. Mount the volume at /app/.semkavpn, set SEMKAVPN_VLESS_STATE_FILE and SEMKAVPN_VLESS_REGISTRY_FILE, and provision an authenticated site admin for /admin. A permanent backend is not required for the Pages-only scheduled publisher.
4. **Owner only:** approve and merge the PR into main. This session does not merge PRs.
5. **Owner only:** enable Settings → Pages → GitHub Actions. If using a separate backend, set VITE_SEMKAVPN_BACKEND_URL to its HTTPS URL and SEMKAVPN_CORS_ORIGIN to the exact Pages origin.
6. **Automatic:** the Pages workflow builds the dashboard, refreshes approved feeds and any supplied approved registry records, checks nodes with Xray, validates the static artifact, and publishes the latest verified pool on its hourly schedule. Failed refreshes publish an empty fail-closed artifact when the workflow reaches deployment. GitHub may delay or miss scheduled jobs; a static HAPP file cannot expire by itself.
7. **Owner only:** perform the real HAPP client import and hourly update test with an approved non-empty subscription.

## Persistent volume

- Use a persistent volume, not the container filesystem alone.
- Mount it at /app/.semkavpn and set SEMKAVPN_VLESS_STATE_FILE=/app/.semkavpn/vless-pool.json and SEMKAVPN_VLESS_REGISTRY_FILE=/app/.semkavpn/vless-registry.json.
- State and registry files are written atomically with mode 0600 and may contain VLESS credentials or permission evidence. Never commit them.
- Corrupted, stale, future-dated, or inconsistent snapshots are not served as current configurations.

## Verification commands

~~~bash
curl -fsS https://backend.example/api/health
curl -fsS https://backend.example/api/vless/status
curl -i https://backend.example/sub/auto
pnpm check
pnpm test
pnpm build
pnpm validate:static
~~~

Expected empty-pool behavior: backend health and status return 200; backend auto selection and subscription return 503. Static Pages serves null auto-selection and an empty subscription. No VLESS URI or subscription is fabricated.

## HAPP verification

- Confirm the response is base64-encoded newline-separated VLESS URIs, fastest verified node first.
- Confirm Content-Type: text/plain and Cache-Control: no-store.
- Scan the QR code with a real HAPP client and import the stable subscription URL.
- Verify that a later hourly refresh updates the client subscription and removes failed or stale nodes.
- Offline fixtures are permitted for format tests, but they must never be presented as real VPN servers.

## Safe public launch conditions

- At least one feed or registered server has separate feed redistribution, public-access, and active-check consent evidence.
- More than 50% of GeoIP-eligible candidates pass authorized Xray/HTTPS/download checks, with RU/BY filtering, deduplication, and freshness checks applied.
- Backend health, persistence, refresh status, API latency logs, and deployment diagnostics are visible without false statuses, or the Pages-only workflow consistently publishes fresh verified artifacts.
- HTTPS, rate limiting, security headers, bounded feed responses, redirect/SSRF protections, and secret handling are enabled.
- GitHub Pages artifact validation passes with the correct base path and all static assets present.
- A real HAPP client successfully imports and refreshes an approved subscription.

## Actions requiring owner approval

Account settings, GitHub Pages settings, DNS/domain changes, production deployment, secret creation/rotation, source permission grants, paid resources, PR merges, and real public HAPP testing are owner-only actions. They are not performed automatically by this repository change.
