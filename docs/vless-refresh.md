# Live VLESS pool refresh

## Runtime behavior

When the SemkaVPN backend starts, it immediately refreshes the VLESS pool. After each successful refresh it waits 60 minutes by default before starting another cycle. Set SEMKAVPN_VLESS_REFRESH_MINUTES to an integer from 1 to 1440 to change the successful-cycle interval. Failed refreshes retry with bounded exponential backoff (1, 2, 4, 8, 16, 32, then at most 60 minutes, capped by the configured interval). A failed refresh clears the published pool; only a later successful check can make nodes available again. Refresh cycles never overlap.

When SEMKAVPN_VLESS_STATE_FILE is set, successful snapshots are persisted atomically with mode 0600 and restored on startup. Invalid, stale, or inconsistent state is never served as current. A failed refresh clears the serving pool without overwriting the last known good state file. Use a persistent volume for container restarts.

A cycle:

1. Fetches configured HTTPS feeds in parallel, with bounded concurrency, a DNS resolution timeout, public-address validation for every feed hostname, and response-size/time limits.
2. Parses only VLESS links and supported VLESS JSON outbounds, including direct URI plus additional outbounds in one payload and gRPC serviceName/service_name. Unsupported encryption modes and other protocols are discarded.
3. Deduplicates candidates.
4. Resolves each endpoint to public IP addresses and determines the country from IP geolocation. Country labels embedded in a VLESS URI are ignored.
5. Applies mandatory RU/BY exclusion plus each source's allowedRegions/deniedRegions only after GeoIP; rejects private/reserved IPs, unresolved hosts, and ambiguous multi-country DNS results. Other verified countries are eligible.
6. Starts Xray only for an already validated public IP and sends a real HTTPS probe through its VLESS tunnel; hostnames are not resolved again by Xray. A URI parse, open port, or claimed source latency is not enough.
7. Publishes only successful probes, sorted by measured probe latency (lowest first).

The static GitHub Pages publisher also reads the previous `/sub/auto.txt` and `/api/vless/status.json` before each scheduled refresh. A previous pool is used as a retention baseline only when its status is internally usable, marked fresh, and no older than 90 minutes. If a replacement pool contains fewer than 75% of the previous published verified nodes (rounded up to a whole node), the publishing job fails before artifact upload/deployment; the existing Pages subscription remains in place. A missing or stale previous baseline disables this comparison rather than blocking publication indefinitely. Previous endpoints are still prioritized for the next Xray check.

The first VLESS entry in the subscription and the /api/vless/auto result are always the fastest currently verified node. For a non-empty pool, the base64 subscription begins with the HAPP directive #profile-update-interval: 1, which asks HAPP to schedule a profile refresh every hour; remaining entries are VLESS URIs sorted by measured latency. HAPP notes that OS scheduling may delay the task and that a missed update is retried on the next app launch. The VLESS node count excludes this metadata line. Both auto-selection and subscription are derived from the same pool snapshot, so a completed hourly refresh updates the public pool together. If no node passes checks, the auto endpoint and subscription return HTTP 503 rather than a made-up config.

## Approved own and volunteer servers

Set SEMKAVPN_VLESS_REGISTRY_FILE to enable the persistent approved-server registry. The /admin page and /api/trpc/vlessAdmin procedures require a site admin. Registration validates the VLESS configuration offline and stores permission evidence; it does not contact the server. Automatic hourly checks and manual Check now actions require activeCheckGranted: true plus a separate HTTPS activeCheckEvidenceUrl.

Each check resolves and pins a public IP, applies RU/BY and per-server region policy, runs the authorized Xray/HTTPS probe, and records a safe reason code, latency, country, and timestamp. Failed checks mark the server unverified and remove it from the next pool; a later successful check restores it. Uptime is calculated from persisted check history. Registry and history updates are serialized and atomic with mode 0600; a record changed or deleted during a probe is not overwritten by the stale result.

Admin mutations synchronize the active pool immediately. Deleting a server or changing its verified status removes its active subscription entry instead of waiting for the next hourly cycle, and any in-flight refresh with an older registry revision is discarded. Startup restore admits registry nodes only when their persisted status is verified; feed nodes are unaffected. The registry also keeps a bounded event journal for registration, deletion, completed checks, and permission denials without credentials or raw errors.

Admin list/check responses and public status diagnostics do not contain VLESS UUIDs, Reality keys, raw probe errors, or evidence credentials. Admin mutations also require same-host browser Origin validation and per-route rate limiting. The backend /sub/auto subscription merges verified registered servers with approved feed servers.

## Endpoints

- GET /api/vless/status — counts, last refresh time and duration, next refresh time, retry state, per-source state/reason, fastest node metadata, and current verified list. UUIDs and link credentials are not included.
- GET /api/vless/auto — the fastest currently verified node, including an importable VLESS URI.
- GET /sub/auto — base64-encoded HAPP-compatible subscription. It starts with #profile-update-interval: 1 and then contains VLESS URIs, fastest node first. Use this URL as the subscription URL in HAPP.

All three endpoints use Cache-Control: no-store. Source diagnostics include the access basis, attribution, and any trust warning, in addition to disabled feeds, rejected definitions, fetch failures, empty feeds, and candidate counts. For each fetched source they also report geolocatedCount, verifiedCount, regionRejectedCount, geoErrorCount, and verificationFailedCount. The source-level rejectedCount includes parser rejections plus endpoints rejected by region policy, GeoIP, or Xray verification; reason summarizes the failed stages. A null top-level lastError means the runtime itself completed the refresh; it does not mean every feed succeeded.

## Add many sources

The built-in registry includes five publisher-public-share feeds: Abc Configs, Pawdroid Free-servers, AU1Rxx, NodesRadar, and FoxDetector. Each provides a public client-import feed/subscription and is attributed and marked with a trust warning because underlying server operators are not identified. Every candidate must still pass VLESS parsing, TLS/REALITY policy, public-IP/GeoIP checks, RU/BY exclusion, freshness and a real Xray HTTPS probe. Other built-in sources remain disabled unless their data-reuse and public-access basis is documented. See [the current source audit](./public-vless-sources.md).

To add custom feeds, set SEMKAVPN_VLESS_SOURCES_JSON in the backend deployment environment or as a GitHub Actions secret for Pages publishing. It accepts up to 100 objects. Every custom source must use HTTPS and include attribution, two independent permission attestations, and two separate public HTTPS evidence URLs: one showing that the feed owner permits automated retrieval and redistribution, and another showing that the server operators permit public end-user access. The built-in publisher-public-share feeds are reviewed separately: the publisher must explicitly present the configurations/subscription for public client import, and the source data must be reusable; this basis does not claim that SemkaVPN owns the endpoint or can guarantee operator trust:

~~~json
[
  {
    "id": "approved-feed-1",
    "url": "https://example.net/vless.txt",
    "permissionGranted": true,
    "publicAccessGranted": true,
    "rightsEvidenceUrl": "https://example.net/terms",
    "publicAccessEvidenceUrl": "https://example.net/server-operator-consent",
    "attribution": "Example feed — https://example.net"
  }
]
~~~

The loader forces allowedProtocols: ["vless"] and deniedRegions: ["RU", "BY"] regardless of extra fields supplied in JSON. Invalid feed definitions fail closed. permissionGranted and publicAccessGranted are separate operator attestations, and the loader requires separate HTTPS evidence URLs for both. The checks do not automatically verify the legal effect or completeness of the linked evidence.

### Propose an authorized source

Use the repository's [authorized VLESS feed issue form](../.github/ISSUE_TEMPLATE/authorized-vless-feed.yml) to submit the feed URL, attribution, and separate public evidence for redistribution and server-operator access. Do not post VLESS URIs, UUIDs, private keys, or full subscription contents in an issue. A proposal is not enabled automatically; a maintainer must review the evidence and add the approved entry to the deployment secret.

## Production image and deployment

The production Docker image installs curl and the official Xray binary for amd64/arm64. The release version is pinned and its archive SHA-256 is checked during image build. The container runs as the unprivileged node user with a writable /app/.semkavpn state directory and a loopback healthcheck. Rebuild and redeploy the backend image for the verifier to become available.

The scheduled GitHub Actions workflow validates typecheck, tests, build, and the production Docker image. The backend's live hourly pool refresh runs inside the deployed process. The static Pages workflow performs a separate feed/registry refresh during each scheduled publishing job and does not require a continuously running backend. GitHub may delay scheduled jobs.

## Free static publishing with GitHub Pages

The Publish SemkaVPN to GitHub Pages workflow can publish the dashboard and current VLESS pool without a permanently running VPS. It runs on the default branch once per hour and can also be started manually. One-time setup is required in repository settings: open Settings → Pages and choose GitHub Actions as the build and deployment source. The workflow does not attempt to enable Pages because the built-in GITHUB_TOKEN cannot grant that repository-level permission.

The workflow installs the pinned Xray verifier, builds the dashboard for the repository project-page path, refreshes the pool, and writes three public artifacts:

- api/vless/status.json — public diagnostics and source states, without UUIDs.
- api/vless/auto.json — the fastest verified VLESS link, or JSON null when none exists.
- sub/auto.txt — the base64 VLESS subscription, empty when no nodes passed verification.

The workflow accepts two optional repository Actions secrets. SEMKAVPN_VLESS_SOURCES_JSON contains the approved feed definitions. SEMKAVPN_VLESS_REGISTRY_JSON contains the JSON contents of a valid version-1 approved registry state file, including its servers, history, and optional events arrays. The tested preparation script validates the registry structure and writes the file to the Actions runner temporary directory with mode 0600. The same registered-node checker used by the backend then verifies each entry. The temporary file is deleted after the job; the registry state file and private evidence are not uploaded to Pages.

The public Pages artifact contains only nodes that pass the source-specific public-share/permission checks, GeoIP, and real Xray-to-HTTPS verification. The resulting subscription itself contains public VLESS credentials. Built-in public-share entries are taken only from feeds that the publisher openly offers for free client import; they are marked as third-party/untrusted. Custom feeds and own/volunteer nodes still require separate permission evidence. The workflow does not write updated check history back into the Actions secret; each scheduled job rechecks the supplied registry records. Persistent registry history and interactive administration require the backend with a persistent volume.

The publisher treats snapshots older than 90 minutes, future-dated snapshots, invalid timestamps, and snapshots whose server/fastest/subscription fields disagree as stale. For a stale snapshot it sets candidateCount, geolocatedCount, and verifiedCount to zero, retains lastKnownVerifiedCount for diagnostics, clears servers and fastest, writes JSON null to auto.json, and writes an empty subscription. Failed refreshes also publish an empty pool. A client that has already downloaded a subscription may retain cached entries until its next successful update; static hosting cannot remotely erase a copy already held by a client.

Five built-in public-share feeds are enabled: Abc Configs, Pawdroid Free-servers, AU1Rxx, NodesRadar, and FoxDetector. Other feeds remain disabled unless their reuse/public-access basis is documented. Registered own/volunteer servers and custom feeds require their separate operator evidence. This workflow does not provision servers, and a successful Pages deployment does not mean that any VLESS node passed the live check.
