# SemkaVPN

## Support SemkaVPN

[![Open Keeper donation](assets/donation-qr.svg)](https://app.keeperwallet.com/transfer/UQCS0hP75N7YMTd91tXhPATDMObzFqx0Dz-TBLAEi0iC4KSx?text=SemkaVPN%20donation)

**TON / Keeper:** `UQCS0hP75N7YMTd91tXhPATDMObzFqx0Dz-TBLAEi0iC4KSx`

Scan the QR code with Keeper or open the link. No amount is prefilled; choose the amount yourself.


**SemkaVPN is an open-source VLESS collection, validation, and subscription publishing pipeline that refreshes every 30 minutes.**

## Current mode

The public dashboard is deployed through GitHub Pages. The project collects from two text feeds and the dynamic JSON results of **[tiagorrg/vless-checker](https://github.com/tiagorrg/vless-checker)**, which refreshes every 30 minutes. SemkaVPN imports only its ordinary full-tunnel country groups, checks VLESS nodes through Xray-core, and refreshes the subscription every 30 minutes. The last published SemkaVPN feed is also reused as a retention source. Recently verified nodes remain available across upstream rotations and are rechecked over time; a confirmed failure immediately removes a node from the published subscription; a later successful probe can restore it. Output is capped at 90 nodes.

- Status dashboard: https://taymer005.github.io/SemkaVPN/
- Status JSON: https://taymer005.github.io/SemkaVPN/status.json
- Repository: https://github.com/Taymer005/SemkaVPN

## What the project does

- Collects VLESS entries from configured feeds.
- Parses VLESS URIs and Base64 subscriptions.
- Checks connectivity through Xray-core, matching Happ's runtime.
- Retains recently verified nodes between refreshes, even if they are omitted from the latest upstream snapshot.
- Rotates a 30-minute probe budget across suspect, active, and new nodes; up to 300 new candidates are checked per run, within a 1000-check limit.
- Removes a node from the published subscription immediately after a confirmed failure; a later successful probe can restore it. Inconclusive infrastructure errors do not count as node failures.
- Selects up to 90 recently verified nodes and orders them by measured latency.
- Publishes TXT and Base64 subscriptions at stable URLs.
- Runs the refresh pipeline every 30 minutes.
- Stores only anonymized health metadata in Actions Cache; raw URIs, UUIDs, server hosts, and feed URLs are not cached.
- Displays public status metrics and source attribution.

## Sources

| Source | URL | Cap | Role |
|---|---|---:|---|
| 735754647/Free-Nodes | https://735754647.github.io/Free-Nodes/v2ray-raw.txt | 1000 | public text feed |
| indelingDanil/MyAppVPN-subs | https://raw.githubusercontent.com/indelingDanil/MyAppVPN-subs/output/vless.txt | 500 | VLESS feed |
| tiagorrg/vless-checker | https://raw.githubusercontent.com/tiagorrg/vless-checker/main/docs/keys.json | 250 | JSON results refreshed every 30 minutes |
| SemkaVPN previous subscription | https://taymer005.github.io/SemkaVPN/subscriptions/vless.txt | 90 | retention and re-checking |

Only ordinary full-tunnel country groups are imported from the JSON feed. White-list routing groups are excluded. The collector validates the upstream `updated_at` timestamp and rejects data older than four hours.

The tiagorrg checker code is MIT-licensed; its README identifies [igareck/vpn-configs-for-russia](https://github.com/igareck/vpn-configs-for-russia) as its upstream data source, and that repository is GPL-3.0. SemkaVPN preserves both attributions. These licenses do not audit individual servers or prove that each operator is affiliated with the feed owner. Servers are run by third parties.

The large morpheusadam REALITY bundle is disabled because it produced too many candidates for too few successful Xray checks. Other reviewed candidates remain disabled pending clearer redistribution terms. See [UPSTREAMS.md](UPSTREAMS.md).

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

The workflow is scheduled every 30 minutes with `*/30 * * * *`; GitHub may delay scheduled jobs. To trigger an immediate run, open **Actions → SemkaVPN 30-minute refresh → Run workflow**.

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
- `.github/workflows/` — CI and 30-minute deployment workflow.

## Security

A successful probe only confirms that one test HTTPS request succeeded through Xray-core from the GitHub Actions runner at that moment. It is not a security audit and does not guarantee anonymity. A public proxy operator may observe a client's IP address and connection metadata. Do not use unknown public servers for passwords, payments, banking apps, or other sensitive activity.


## License

MIT. See [LICENSE](LICENSE).
