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

The quality gate requires more than 50% of candidates that passed GeoIP and were actually sent through the Xray HTTPS/download check to pass that check. The denominator is measured before the published-node cap; publishing a small top slice cannot hide a low pass rate. This is runner-side evidence and does not prove HAPP compatibility on a particular iPhone or network.

The static GitHub Pages publisher reads only the previous redacted status for a retention baseline when it is internally usable, marked fresh, and no older than 90 minutes. It does not reload old subscription URIs or use them to prioritize checks. If a replacement pool contains fewer than 75% of the previous published verified-node count, or the new pool fails its quality gate, the workflow writes a fresh fail-closed artifact: `stale: true`, no server metadata, `auto.json: null`, and an empty subscription. It does not leave the old credentials in the newly deployed artifact. If GitHub Actions does not run at all, static Pages cannot expire a file by itself; the dashboard computes age from `checkedAt`, but the HAPP URL may continue serving the last deployed file until another deployment.

The first VLESS entry in a non-empty subscription and the `/api/vless/auto` result are the fastest measured node in that snapshot. For a non-empty pool, the base64 subscription begins with `#profile-update-interval: 1`, which asks HAPP to schedule a profile refresh every hour; iOS may delay the update. The VLESS node count excludes this metadata line. Backend endpoints return HTTP 503 for an empty pool. Static Pages writes `auto.json: null` and an empty subscription when the pool is unavailable.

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

All built-in third-party feeds are disabled until both feed-data rights and separate server-operator consent for public redistribution and active checks are documented. A publisher's public client-import instructions do not grant permission to probe or republish the underlying server credentials. See [the source audit](./public-vless-sources.md).

To add custom feeds, set `SEMKAVPN_VLESS_SOURCES_JSON` in the backend environment or GitHub Actions secret. Every entry must use HTTPS and include attribution, three independent permission attestations, and three separate public HTTPS evidence URLs: feed-data redistribution, server-operator public access, and server-operator active checks. Public feed URLs alone do not enable a source.

~~~json
[
  {
    "id": "approved-feed-1",
    "url": "https://example.net/vless.txt",
    "permissionGranted": true,
    "publicAccessGranted": true,
    "activeCheckGranted": true,
    "rightsEvidenceUrl": "https://example.net/terms",
    "publicAccessEvidenceUrl": "https://example.net/server-operator-consent",
    "activeCheckEvidenceUrl": "https://example.net/server-operator-active-check-consent",
    "attribution": "Example feed — https://example.net"
  }
]
~~~

The loader forces `allowedProtocols: ["vless"]` and `deniedRegions: ["RU", "BY"]` regardless of extra fields supplied in JSON. Invalid feed definitions fail closed. `permissionGranted`, `publicAccessGranted`, and `activeCheckGranted` are separate attestations; the loader requires HTTPS evidence URLs for all three. A maintainer must review the linked evidence because the loader cannot verify its legal effect or completeness.

### Propose an authorized source

Use the repository's [authorized VLESS feed issue form](../.github/ISSUE_TEMPLATE/authorized-vless-feed.yml) to submit the feed URL, attribution, and separate public evidence for redistribution, server-operator access, and active checks. Do not post VLESS URIs, UUIDs, private keys, or full subscription contents in an issue. A proposal is not enabled automatically; a maintainer must review the evidence and add the approved entry to the deployment secret.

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

The public Pages artifact contains only nodes with documented operator consent that pass GeoIP and real Xray-to-HTTPS verification. The resulting subscription contains the authorized VLESS credentials. Built-in third-party feeds remain disabled until evidence is reviewed. Custom feeds and own/volunteer nodes require separate permission evidence. Pull-request CI does not load owner registry secrets or contact owner nodes.

The publisher treats snapshots older than 90 minutes, future-dated snapshots, invalid timestamps, and snapshots whose server/fastest/subscription fields disagree as stale. A stale snapshot has no server credentials, a null `auto.json`, and an empty subscription. Failure details are reduced to a safe code so provider errors cannot expose credentials. A client that has already downloaded a subscription may retain cached entries until its next successful update; static hosting cannot remotely erase a copy already held by a client.

No built-in third-party feed is enabled. Custom sources or registered own/volunteer nodes can enter the pool only after the required operator permissions are recorded. This workflow does not provision servers, and a successful Pages deployment does not prove HAPP/iPhone compatibility.
