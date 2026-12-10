# SemkaVPN

**SemkaVPN is an open-source VLESS collection, validation, and hourly subscription publishing pipeline.**

## Current mode

The public dashboard is deployed through GitHub Pages. One public VLESS feed from HiddenIO is configured, with attribution preserved. The next real GitHub Actions run must confirm that the feed is reachable from the runner and that it contains nodes which pass sing-box. Until that run succeeds, a working subscription is not verified.

- Status dashboard: https://taymer005.github.io/SemkaVPN/
- Status JSON: https://taymer005.github.io/SemkaVPN/status.json
- Repository: https://github.com/Taymer005/SemkaVPN

## What the project does

- Collects VLESS entries from configured feeds.
- Parses VLESS URIs and Base64 subscriptions.
- Checks connectivity through sing-box.
- Selects up to 90 nodes using probe results, reliability history, and latency.
- Publishes TXT and Base64 subscriptions at stable URLs.
- Runs the refresh pipeline hourly.
- Stores only anonymized health metadata in Actions Cache; raw URIs, UUIDs, server hosts, and feed URLs are not cached.
- Displays public status metrics and source attribution.

## Sources

Active source:

| Source | URL | Limit |
|---|---|---:|
| HiddenIO public VLESS feed | https://hiddenio.com/sub/vless?format=raw&limit=100 | 100 |

HiddenIO's published terms allow automated access to public feeds within its rate limits and prohibit resale without attribution. SemkaVPN retains attribution. HiddenIO also states that it does not operate the servers in its index and does not guarantee that they work or are safe. SemkaVPN does not own these servers either.

Other discovered feeds are recorded as disabled candidates in `config/sources.yaml`. They will not be fetched or republished until permission to redistribute the actual configuration entries is clear. See [UPSTREAMS.md](UPSTREAMS.md) for source links and the review notes.

## Subscription endpoints

Stable URLs:

| Format | URL |
|---|---|
| VLESS TXT | https://taymer005.github.io/SemkaVPN/subscriptions/vless.txt |
| VLESS Base64 | https://taymer005.github.io/SemkaVPN/subscriptions/vless.b64 |
| Status JSON | https://taymer005.github.io/SemkaVPN/status.json |
| Dashboard | https://taymer005.github.io/SemkaVPN/ |

The URLs remain stable. Content changes only after a successful collection and validation run. The maximum is 90 configurations, not a promise that 90 servers will be online.

## Add another source

An owned or explicitly authorized HTTPS feed can be added through the GitHub Actions secret `SEMKAVPN_SOURCES_JSON`. Open **Settings → Secrets and variables → Actions**, create a secret with that name, and set it to a JSON array:

```json
[
  {
    "name": "my-owned-vless-feed",
    "url": "https://vpn.example.net/subscription.txt",
    "enabled": true,
    "authorized": true,
    "max_nodes": 500
  }
]
```

Replace the example with a real feed you own or have explicit permission to probe and republish. The `authorized: true` flag is an operator declaration, not an automatic permissions check. Do not commit private feed URLs to the public repository.

The hourly workflow is scheduled at minute 17; GitHub may delay scheduled jobs. To trigger an immediate run, open **Actions → SemkaVPN hourly refresh → Run workflow**.

## Development and tests

Requires Python 3.11+.

```bash
python -m venv .venv
pip install -e ".[dev]"
python -m compileall -q semkavpn
python -m ruff check semkavpn tests
python -m pytest
```

## Project layout

- `semkavpn/parser.py` — VLESS URI and text/Base64 subscription parsing.
- `semkavpn/collector.py` — HTTPS source retrieval and validation.
- `semkavpn/checker.py` — sing-box outbound adapter and connectivity probes.
- `semkavpn/state.py` — health metadata and reliability history.
- `semkavpn/pipeline.py` — collection, checking, selection, and subscription/status output.
- `public/` — static GitHub Pages assets.
- `.github/workflows/` — CI and hourly deployment workflow.

## Security

A successful probe only confirms that one test HTTPS request succeeded from the GitHub Actions runner at that moment. It is not a security audit and does not guarantee anonymity. A public proxy operator may observe a client's IP address and connection metadata. Do not use unknown public servers for passwords, payments, banking apps, or other sensitive activity.

## Voluntary support

**TON:** `UQCS0hP75N7YMTd91tXhPATDMObzFqx0Dz-TBLAEiC4KSx`

Donations are optional and do not provide special access or guarantees.

## License

MIT. See [LICENSE](LICENSE).
