# SemkaVPN production runbook

See [the release checklist](./release-checklist.md) for the ordered deployment and owner-only actions.

## Persistent VLESS pool state

Set `SEMKAVPN_VLESS_STATE_FILE` to a writable path, for example `./.semkavpn/vless-pool.json`. Successful refresh snapshots are written atomically with file mode `0600` in a versioned envelope; legacy raw snapshots remain readable. On startup SemkaVPN restores the newest valid snapshot; stale, future-dated, corrupted, or inconsistent snapshots are not served as current configurations. A snapshot is accepted only when its sorted server list, fastest node, and canonical base64 subscription agree exactly.

A failed refresh clears the serving pool but does not overwrite the last known good state file. For container deployment, mount a persistent volume at `/app/.semkavpn`; `deploy/docker-compose.yml` defines the `semkavpn-data` volume. Do not commit the state file because it can contain VLESS credentials.

## Approved server registry and admin API

Set `SEMKAVPN_VLESS_REGISTRY_FILE` to a writable file in the same persistent volume, for example `/app/.semkavpn/vless-registry.json`. The registry stores approved own and volunteer servers, permission evidence, check history, latency, uptime, and last-success timestamps atomically with mode `0600`. It is disabled when the variable is empty; corrupted state fails closed instead of being silently replaced.

The `/admin` page and `/api/trpc/vlessAdmin` procedures require an authenticated site `admin` user. Registration performs offline VLESS validation only. Automatic and manual active checks additionally require `activeCheckGranted: true` and a separate HTTPS `activeCheckEvidenceUrl`; RU/BY filtering and public-IP pinning remain mandatory. Admin responses, check history, and the registry event journal contain no VLESS UUID, Reality keys, raw probe errors, or evidence credentials. Admin mutations use per-route rate limiting and same-host Origin validation; Bearer clients may omit Origin.

The backend `/sub/auto` subscription includes currently verified registered nodes together with approved feed nodes. GitHub Pages cannot read the backend registry file. Its static publisher includes registered nodes only when an operator deliberately supplies a registry file to that workflow; otherwise Pages contains only approved feed artifacts and the backend remains the source of the complete subscription.

## Backend endpoints and monitoring

- `GET /api/health` returns `status`, `uptime`, and `timestamp`.
- `GET /api/vless/status` returns refresh timing, source diagnostics, candidate/GeoIP/verified counts, persistence state, last-known stale metadata, fastest node metadata, and errors without UUIDs.
- `GET /api/vless/auto` returns the fastest verified node or HTTP 503.
- `GET /sub/auto` returns a base64 VLESS subscription with `Cache-Control: no-store` and `Content-Type: text/plain`, or HTTP 503 for an empty pool.

HTTP request logs contain only method, route path, status, and duration. Query strings, headers, bodies, UUIDs, and subscription contents are not logged. Public VLESS routes use a per-IP/per-route rate limit of 120 requests per minute. CORS is disabled by default for same-origin use. To serve the static frontend from a separate origin, set `SEMKAVPN_CORS_ORIGIN` to its exact HTTPS origin (for example `https://Taymer005.github.io`); wildcard origins, paths, credentials, queries, and fragments are rejected. Feed requests use pinned validated IP addresses, re-check every redirect target, reject private/reserved addresses (including alternate IPv6 spellings), and enforce redirect, DNS, response-size, and timeout limits. Active Xray checks require an already validated public IP and reject local probe targets. SIGINT and SIGTERM stop the scheduler, wait for an in-flight refresh, close the HTTP server, and use a five-second forced-exit timeout.

## Free deployment boundary

GitHub Pages can publish the static dashboard and VLESS artifacts through `.github/workflows/publish-pages.yml`. GitHub Pages cannot run the persistent backend. No external backend deployment is performed by this repository change.

A production backend requires an operator-approved HTTPS container host with a persistent volume and no card or hidden charges. Free hosting terms vary; if a suitable no-card tier is not available, use an operator-owned host rather than claiming a deployment. After deployment, verify:

```bash
curl -fsS https://BACKEND.example/api/health
curl -fsS https://BACKEND.example/api/vless/status
curl -i https://BACKEND.example/sub/auto
```

The CI `Smoke test production backend` step starts the built backend on loopback and checks health, status, and empty-pool HTTP 503 responses without exposing a public service.

## HAPP compatibility boundary

The subscription format is base64-encoded newline-separated `vless://` URIs, fastest verified node first. QR generation uses the stable subscription URL. Empty pools return HTTP 503 rather than a fabricated configuration.

A real HAPP client import has not been performed because no source currently has both redistribution and server-operator public-access permission. Do not claim HAPP compatibility until an actual client imports a real approved subscription and receives a later hourly update.

## Remaining production blockers

1. Obtain explicit feed-redistribution permission and separate server-operator public-access permission for at least one source, with HTTPS evidence URLs.
2. Provide an approved backend host, HTTPS endpoint, and persistent volume.
3. Enable GitHub Pages with **Settings → Pages → GitHub Actions** before the static publisher can deploy.
4. Test a real HAPP client with an approved non-empty subscription.
5. Keep `SEMKAVPN_VLESS_SOURCES_JSON` and other secrets in deployment secret storage, never in Git or browser bundles.
