# SemkaVPN release checklist

## Current release boundary

The repository can build, test, smoke-test and publish static artifacts. It does not have an approved public VLESS source, a deployed backend, an enabled GitHub Pages site, or a real HAPP client verification. Do not announce a public launch until every owner action below is complete.

## Environment variables

### Backend

- `NODE_ENV=production`
- `PORT=3000`
- `HOST=0.0.0.0` — optional bind address; use `127.0.0.1` only for loopback smoke tests.
- `SEMKAVPN_VLESS_REFRESH_MINUTES=60`
- `SEMKAVPN_VLESS_SOURCES_JSON` — deployment secret containing only approved feed definitions. Every entry needs `id`, HTTPS `url`, `permissionGranted: true`, `publicAccessGranted: true`, separate HTTPS `rightsEvidenceUrl` and `publicAccessEvidenceUrl`, and `attribution`.
- `SEMKAVPN_VLESS_STATE_FILE=/app/.semkavpn/vless-pool.json`
- `SEMKAVPN_VLESS_REGISTRY_FILE=/app/.semkavpn/vless-registry.json` — required for approved own/volunteer server registration and registry-backed checks.
- `SEMKAVPN_CORS_ORIGIN=https://frontend.example` — optional exact HTTPS origin when the static frontend uses a separate backend; leave empty for same-origin use.
- Existing application/OAuth/storage variables from `.env.example` remain required for their respective features; never commit their values.

### Static frontend

- `VITE_SEMKAVPN_STATIC=true`
- `VITE_SEMKAVPN_BASE=/SemkaVPN/` for a project page, or the value supplied by `actions/configure-pages`.
- `VITE_SEMKAVPN_BACKEND_URL=https://backend.example` — optional separate HTTPS backend. Leave empty to use same-origin backend routes or static JSON artifacts. The URL must not contain credentials or fragments.

## Deployment order

1. **Owner only:** obtain written feed-redistribution permission and separate server-operator public-access permission, including permission for active checks if required. Save evidence URLs in the deployment secret, not in Git.
2. **Owner only:** select an HTTPS backend host with a persistent volume and no card or hidden charges. Mount the volume at `/app/.semkavpn`, set `SEMKAVPN_VLESS_STATE_FILE` and `SEMKAVPN_VLESS_REGISTRY_FILE`, and provision an authenticated site admin for `/admin`.
3. **Owner only:** approve and merge the PR into `main`. This session does not merge PRs.
4. **Owner only:** enable **Settings → Pages → GitHub Actions** and, if using a separate backend, set `VITE_SEMKAVPN_BACKEND_URL` to its HTTPS URL and `SEMKAVPN_CORS_ORIGIN` to the exact Pages origin.
5. **Automatic:** the backend starts, restores a valid fresh snapshot, refreshes immediately, and then refreshes every 60 minutes with bounded retries.
6. **Automatic:** the Pages workflow builds the dashboard, refreshes VLESS artifacts, runs `pnpm validate:static`, and publishes them when triggered on `main` or on schedule.
7. **Owner only:** perform the real HAPP client import and hourly update test with an approved non-empty subscription.

## Persistent volume

- Use a persistent volume, not the container filesystem alone.
- Mount it at `/app/.semkavpn` and set `SEMKAVPN_VLESS_STATE_FILE=/app/.semkavpn/vless-pool.json` and `SEMKAVPN_VLESS_REGISTRY_FILE=/app/.semkavpn/vless-registry.json`.
- State and registry files are written atomically with mode `0600` and may contain VLESS credentials or permission evidence. Never commit them.
- Corrupted, stale, future-dated, or inconsistent snapshots are not served as current configurations.

## Verification commands

```bash
curl -fsS https://backend.example/api/health
curl -fsS https://backend.example/api/vless/status
curl -i https://backend.example/sub/auto
pnpm check
pnpm test
pnpm build
pnpm validate:static
```

Expected empty-pool behavior: health and status return `200`; auto selection and subscription return `503`; no VLESS URI or subscription is fabricated.

## HAPP verification

- Confirm the response is base64-encoded newline-separated `vless://` URIs, fastest verified node first.
- Confirm `Content-Type: text/plain` and `Cache-Control: no-store`.
- Scan the QR code with a real HAPP client and import the stable subscription URL.
- Verify that a later hourly refresh updates the client subscription and removes failed or stale nodes.
- Offline fixtures are permitted for format tests, but they must never be presented as real VPN servers.

## Safe public launch conditions

- At least one source has both required permissions and evidence.
- Nodes pass real authorized Xray/HTTPS checks, RU/BY filtering, deduplication, and freshness checks.
- Backend health, persistence, refresh status, API latency logs, and deployment diagnostics are visible without false statuses.
- HTTPS, rate limiting, security headers, bounded feed responses, redirect/SSRF protections, and secret handling are enabled.
- GitHub Pages artifact validation passes with the correct base path and all static assets present.
- A real HAPP client successfully imports and refreshes an approved subscription.

## Actions requiring owner approval

Account settings, GitHub Pages settings, DNS/domain changes, production deployment, secret creation/rotation, source permission grants, paid resources, PR merges, and real public HAPP testing are owner-only actions. They are not performed automatically by this repository change.
