# SemkaVPN production runbook

See [the release checklist](./release-checklist.md) for the ordered deployment and owner-only actions.

## Persistent VLESS pool state

Set SEMKAVPN_VLESS_STATE_FILE to a writable path, for example ./.semkavpn/vless-pool.json. Successful refresh snapshots are written atomically with file mode 0600 in a versioned envelope; legacy raw snapshots remain readable. On startup SemkaVPN restores the newest valid snapshot; stale, future-dated, corrupted, or inconsistent snapshots are not served as current configurations. A snapshot is accepted only when its sorted server list, fastest node, and canonical base64 subscription agree exactly.

A failed refresh clears the serving pool but does not overwrite the last known good state file. For container deployment, mount a persistent volume at /app/.semkavpn; deploy/docker-compose.yml defines the semkavpn-data volume. Do not commit the state file because it can contain VLESS credentials.

## Approved server registry and admin API

Set SEMKAVPN_VLESS_REGISTRY_FILE to a writable file in the same persistent volume, for example /app/.semkavpn/vless-registry.json. The registry stores approved own and volunteer servers, permission evidence, check history, latency, uptime, and last-success timestamps atomically with mode 0600. It is disabled when the variable is empty; corrupted state fails closed instead of being silently replaced.

The /admin page and /api/trpc/vlessAdmin procedures require an authenticated site admin user. Registration performs offline VLESS validation only. Automatic and manual active checks additionally require activeCheckGranted: true and a separate HTTPS activeCheckEvidenceUrl; RU/BY filtering and public-IP pinning remain mandatory. Admin responses, check history, and the registry event journal contain no VLESS UUID, Reality keys, raw probe errors, or evidence credentials. Admin mutations use per-route rate limiting and same-host Origin validation; Bearer clients may omit Origin.

The backend /sub/auto subscription includes currently verified registered nodes together with approved feed nodes.

## Static Pages registry input

For a Pages-only deployment, the Publish SemkaVPN to GitHub Pages workflow optionally accepts the repository Actions secret SEMKAVPN_VLESS_REGISTRY_JSON. Its value is the JSON content of a valid registry state file (version 1, servers array, history array, and optional events array). The workflow writes this secret to a runner-temporary file with mode 0600, passes the path to the same registered-node checker used by the backend, and removes the temporary file after the job. The registry JSON itself is not copied into the public Pages artifact; only nodes that pass the permission, GeoIP, and real Xray HTTPS checks are emitted into the public subscription.

A public Pages subscription contains public VLESS credentials, so every node in the secret must be explicitly authorized for public end-user access, redistribution, and active checks. The workflow does not write updated check history back into the Actions secret. Pages-only jobs recheck the supplied records on each scheduled run but do not retain registry history or provide the protected /admin interface. Use the backend with a persistent volume when persistent uptime history and interactive admin management are required.

## Backend endpoints and monitoring

- GET /api/health returns status, uptime, and timestamp.
- GET /api/vless/status returns refresh timing, source diagnostics, candidate/GeoIP/verified counts, persistence state, last-known stale metadata, fastest node metadata, and errors without UUIDs.
- GET /api/vless/auto returns the fastest verified node or HTTP 503.
- GET /sub/auto returns a base64 VLESS subscription with Cache-Control: no-store and Content-Type: text/plain, or HTTP 503 for an empty pool.

HTTP request logs contain only method, route path, status, and duration. Query strings, headers, bodies, UUIDs, and subscription contents are not logged. Public VLESS routes use a per-IP/per-route rate limit of 120 requests per minute. CORS is disabled by default for same-origin use. To serve the static frontend from a separate origin, set SEMKAVPN_CORS_ORIGIN to its exact HTTPS origin (for example https://Taymer005.github.io); wildcard origins, paths, credentials, queries, and fragments are rejected. Feed requests use pinned validated IP addresses, re-check every redirect target, reject private/reserved addresses (including alternate IPv6 spellings), and enforce redirect, DNS, response-size, and timeout limits. Active Xray checks require an already validated public IP and reject local probe targets. SIGINT and SIGTERM stop the scheduler, wait for an in-flight refresh, close the HTTP server, and use a five-second forced-exit timeout.

## Free deployment boundary

GitHub Pages can publish the static dashboard and VLESS artifacts through .github/workflows/publish-pages.yml. GitHub Pages cannot run the persistent backend. No external backend deployment is performed by these repository changes.

The Pages-only path uses scheduled GitHub Actions for hourly feed/registry refresh and static publication. GitHub may delay scheduled jobs. A separate production backend requires an operator-approved HTTPS container host with a persistent volume and no card or hidden charges. Free hosting terms vary; if a suitable no-card tier is not available, use an operator-owned host rather than claiming a deployment. After deployment, verify:

~~~bash
curl -fsS https://BACKEND.example/api/health
curl -fsS https://BACKEND.example/api/vless/status
curl -i https://BACKEND.example/sub/auto
~~~

The CI Smoke test production backend step starts the built backend on loopback and checks health, status, and empty-pool HTTP 503 responses without exposing a public service.

## HAPP compatibility boundary

The subscription format is base64-encoded newline-separated vless:// URIs, fastest verified node first. QR generation uses the stable subscription URL. Empty pools return HTTP 503 rather than a fabricated configuration.

A real HAPP client import has not been performed because no approved non-empty node is currently configured. Do not claim HAPP compatibility until an actual client imports a real approved subscription and receives a later hourly update.

## Remaining production blockers

1. Obtain at least one own/volunteer node or feed with explicit redistribution, public-access, and active-check permissions supported by evidence.
2. Enable GitHub Pages with Settings → Pages → GitHub Actions and configure the optional registry/feed secrets.
3. If persistent admin/history or a live API is required, provide an approved backend host, HTTPS endpoint, and persistent volume.
4. Test a real HAPP client with an approved non-empty subscription.
5. Keep SEMKAVPN_VLESS_SOURCES_JSON, SEMKAVPN_VLESS_REGISTRY_JSON, and other secrets in deployment/Actions secret storage, never in Git or browser bundles.
