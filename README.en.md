# SemkaVPN

## Support SemkaVPN

[![Open Keeper donation](assets/donation-qr.svg)](https://app.keeperwallet.com/transfer/UQCS0hP75N7YMTd91tXhPATDMObzFqx0Dz-TBLAEi0iC4KSx?text=SemkaVPN%20donation)

**TON / Keeper:** `UQCS0hP75N7YMTd91tXhPATDMObzFqx0Dz-TBLAEi0iC4KSx`

Scan the QR code with Keeper or open the link. No amount is prefilled; choose the amount yourself.


**SemkaVPN is an open-source VLESS collection, validation, and subscription publishing pipeline that refreshes hourly.**

## Current mode

The public dashboard is deployed through GitHub Pages. The active source set contains two VLESS feeds and one stable VLESS Base64 feed from **[Au1rxx/free-vpn-subscriptions](https://github.com/Au1rxx/free-vpn-subscriptions)**. Nodes are checked through Xray-core and the subscription refreshes hourly. The last successful subscription can be retained for up to six hours; the public status file stores the most recent successful node-verification time, so a lost GitHub Actions cache cannot reset its age. One failed probe marks a node suspect; three consecutive confirmed failures mark it dead. Output is capped at 150 nodes, with VLESS TCP REALITY preferred.

- Status dashboard: https://taymer005.github.io/SemkaVPN/
- Status JSON: https://taymer005.github.io/SemkaVPN/status.json
- Repository: https://github.com/Taymer005/SemkaVPN

## What the project does

- Collects VLESS entries from configured feeds.
- Parses VLESS URIs and Base64 subscriptions.
- Checks connectivity through Xray-core, matching Happ's runtime.
- Retains previously verified nodes for a rolling three-hour success window, even if an upstream omits them from its latest snapshot.
- Rotates up to 120 checks per hourly run across suspect, active, and new nodes; up to 30 new candidates are included, with 12 Xray probes running concurrently.
- A single confirmed failure moves a node to suspect; three consecutive failures move it to dead. Inconclusive infrastructure errors do not count as node failures.
- Selects up to 150 recently verified nodes, preferring TCP REALITY and ranking by country priority, recent reliability, and latency.
- Publishes TXT and Base64 subscriptions at stable URLs.
- Runs the refresh pipeline hourly.
- Stores only anonymized health metadata in Actions Cache; raw URIs, UUIDs, server hosts, and feed URLs are not cached.
- Displays public status metrics and source attribution.

## Sources

| Source | URL | Cap | Role |
|---|---|---:|---|
| OutlineKeys | https://outlinekeys.com/protocols/vless/ | disabled | no explicit bulk republication permission |
| 735754647/Free-Nodes | https://735754647.github.io/Free-Nodes/v2ray-raw.txt | 1000 | public text feed |
| indelingDanil/MyAppVPN-subs | https://raw.githubusercontent.com/indelingDanil/MyAppVPN-subs/output/vless.txt | 500 | VLESS feed |
| Au1rxx/free-vpn-subscriptions | [stable VLESS feed](https://raw.githubusercontent.com/Au1rxx/free-vpn-subscriptions/main/output/stable/v2ray-base64-0001.txt) | 2000 | MIT-attributed upstream; Xray-rechecked |
| tiagorrg/vless-checker | https://raw.githubusercontent.com/tiagorrg/vless-checker/main/docs/keys.json | disabled | not used by current source policy |
| SemkaVPN previous subscription | https://taymer005.github.io/SemkaVPN/subscriptions/vless.txt | 200 | retention and re-checking for up to six hours |

The Au1rxx stable feed uses the `generated_at` value from its manifest and is rejected when older than 36 hours. The SemkaVPN retention feed is accepted only when `status.json` contains a valid `last_good_saved_at` timestamp no older than six hours. This is a maximum retention age, not a guarantee of server availability. Upstream repository licenses cover published repository material, not the security or operation of every remote server. Third-party operators may observe connection metadata.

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

The workflow is scheduled hourly with `17 * * * *`; GitHub may delay scheduled jobs. To trigger an immediate run, open **Actions → SemkaVPN hourly refresh → Run workflow**.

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
