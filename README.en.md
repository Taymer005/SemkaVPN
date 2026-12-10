# SemkaVPN

## Support SemkaVPN

[![Open Keeper donation](assets/donation-qr.svg)](https://app.keeperwallet.com/transfer/UQCS0hP75N7YMTd91tXhPATDMObzFqx0Dz-TBLAEi0iC4KSx?text=SemkaVPN%20donation)

**TON / Keeper:** `UQCS0hP75N7YMTd91tXhPATDMObzFqx0Dz-TBLAEi0iC4KSx`

Scan the QR code with Keeper or open the link. No amount is prefilled; choose the amount yourself.


**SemkaVPN is an open-source VLESS collection, validation, and hourly subscription publishing pipeline.**

## Current mode

The public dashboard is deployed through GitHub Pages. The project collects from **735754647/Free-Nodes**, **indelingDanil/MyAppVPN-subs**, and the **morpheusadam/v2ray-config REALITY** bundle. The collector keeps VLESS entries only, checks them through Xray-core, the engine used by Happ, and publishes up to 90 successful configurations. Node labels use `SemkaVPN - Germany #1`, `SemkaVPN - Germany #2`, and so on, with independent numbering for each country.

- Status dashboard: https://taymer005.github.io/SemkaVPN/
- Status JSON: https://taymer005.github.io/SemkaVPN/status.json
- Repository: https://github.com/Taymer005/SemkaVPN

## What the project does

- Collects VLESS entries from configured feeds.
- Parses VLESS URIs and Base64 subscriptions.
- Checks connectivity through Xray-core, matching Happ's runtime. Only nodes that pass a successful probe in the current run are published.
- Selects up to 90 nodes using successful Xray-core probe results and latency, ordered from lowest measured latency to highest.
- Publishes TXT and Base64 subscriptions at stable URLs.
- Runs the refresh pipeline hourly.
- Stores only anonymized health metadata in Actions Cache; raw URIs, UUIDs, server hosts, and feed URLs are not cached.
- Displays public status metrics and source attribution.

## Sources

Active source:

| Source | URL | Limit |
|---|---|---:|
| 735754647/Free-Nodes | https://735754647.github.io/Free-Nodes/v2ray-raw.txt | 1000 |
| indelingDanil/MyAppVPN-subs | https://raw.githubusercontent.com/indelingDanil/MyAppVPN-subs/output/vless.txt | 500 |\n| morpheusadam/v2ray-config REALITY | https://raw.githubusercontent.com/morpheusadam/v2ray-config/main/subs/bundles/reality.txt | 10000 |

The upstream repository includes an MIT license. Its published raw feed contains multiple protocols; SemkaVPN keeps VLESS only. Source attribution is retained in the dashboard and documentation. The actual servers are operated by third parties, not by SemkaVPN and not necessarily by the aggregator owner.

All three active upstream repositories include MIT licenses and are attributed in the documentation. The actual servers are operated by third parties, so a successful connectivity check is not a security or privacy audit. The new REALITY bundle contains more than 11,000 VLESS lines upstream; SemkaVPN caps this source at 10,000 parsed entries and checks up to 360 candidates per run. Additional candidates `mehrtat/vless-collector`, `dfantomasd/MyVPN-subscription`, and `splatedk-web/vless-splate-configs-country` were inspected for freshness and format but remain disabled until downstream redistribution terms are clear. HiddenIO was unreachable from GitHub Actions (`Connection refused`). See [UPSTREAMS.md](UPSTREAMS.md).

## Subscription endpoints

Stable URLs:

| Format | URL |
|---|---|
| VLESS TXT | https://taymer005.github.io/SemkaVPN/subscriptions/vless.txt |
| VLESS Base64 | https://taymer005.github.io/SemkaVPN/subscriptions/vless.b64 |
| Status JSON | https://taymer005.github.io/SemkaVPN/status.json |
| Dashboard | https://taymer005.github.io/SemkaVPN/ |

**For Happ, add this SemkaVPN URL:**  
`https://taymer005.github.io/SemkaVPN/subscriptions/vless.txt`

After refresh, the profile should be named **SemkaVPN - Free**. Do not add a raw upstream GitHub URL directly: that bypasses SemkaVPN's collection, filtering, and validation, and Happ may show `raw.githubusercontent.com` as the profile name.

The URLs remain stable. Content changes only after a successful collection and validation run. The body includes Happ directives `profile-title: SemkaVPN - Free` and `profile-update-interval: 1`. The maximum is 90 configurations. Names follow `🇩🇪 SemkaVPN - Germany #1`, with numbering restarting for each country. The list is ordered by measured latency. The actual count depends on successful checks.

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
- `semkavpn/xray_checker.py` — Xray-core VLESS profile builder and connectivity probes.
- `semkavpn/state.py` — health metadata and reliability history.
- `semkavpn/pipeline.py` — collection, checking, selection, and subscription/status output.
- `public/` — static GitHub Pages assets.
- `.github/workflows/` — CI and hourly deployment workflow.

## Security

A successful probe only confirms that one test HTTPS request succeeded through Xray-core from the GitHub Actions runner at that moment. It is not a security audit and does not guarantee anonymity. A public proxy operator may observe a client's IP address and connection metadata. Do not use unknown public servers for passwords, payments, banking apps, or other sensitive activity.


## License

MIT. See [LICENSE](LICENSE).
