# SemkaVPN

**SemkaVPN is an open-source status dashboard and VLESS collection, validation, and subscription publishing pipeline.**

## Current mode

The public dashboard is deployed through GitHub Pages, and the hourly workflow runs through GitHub Actions. A working subscription is not active yet: no approved upstream feed is configured. Public subscription files are intentionally empty.

- Status dashboard: https://taymer005.github.io/SemkaVPN/
- Status JSON: https://taymer005.github.io/SemkaVPN/status.json
- Repository: https://github.com/Taymer005/SemkaVPN

## Included

- Responsive static status dashboard.
- GitHub Actions for compilation, linting, and tests.
- Hourly workflow for collection, validation, and GitHub Pages publication.
- VLESS URI and Base64 subscription parser with unit tests.
- sing-box adapter for real connectivity probes.
- HTTPS source validation, public-IP checks, response-size limits, and timeouts.
- Runtime health metadata in Actions Cache; raw URIs, UUIDs, server hosts, and feed URLs are not stored there.

## Subscription endpoints

Stable URLs:

| Format | URL |
|---|---|
| VLESS TXT | https://taymer005.github.io/SemkaVPN/subscriptions/vless.txt |
| VLESS Base64 | https://taymer005.github.io/SemkaVPN/subscriptions/vless.b64 |
| Status JSON | https://taymer005.github.io/SemkaVPN/status.json |
| Dashboard | https://taymer005.github.io/SemkaVPN/ |

The URLs remain stable; their contents change after a successful publication. Do not import an empty subscription as a working VPN profile.

## Connect an authorized source

SemkaVPN cannot create a working remote VLESS server from a random string. It collects existing VLESS entries, checks them, and assembles the subscription. A real feed or server must be owned by the operator, or the operator must have explicit permission to fetch, probe, and republish it.

In GitHub, open **Settings → Secrets and variables → Actions** and create a repository secret named `SEMKAVPN_SOURCES_JSON`. Set its value to a JSON array:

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

Replace the example URL with your own HTTPS feed. Do not put private feed URLs or credentials in tracked public YAML files. The `authorized: true` field is an operator declaration, not an automated permission check. See [UPSTREAMS.md](UPSTREAMS.md) for policy and operational details.

After saving the secret, run **Actions → SemkaVPN hourly refresh → Run workflow** once to verify setup. Later refreshes are scheduled hourly at minute 17; GitHub may delay scheduled runs.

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
- `semkavpn/collector.py` — HTTPS source retrieval and URL validation.
- `semkavpn/checker.py` — sing-box outbound adapter and local connectivity checks.
- `semkavpn/state.py` — health metadata and history.
- `semkavpn/pipeline.py` — pipeline orchestration and subscription/status output.
- `public/` — GitHub Pages assets.
- `.github/workflows/` — CI and hourly deployment workflow.

## Security

Do not use unknown free proxies for passwords, payments, or other sensitive data. A proxy operator may observe a client's IP address and connection metadata. A successful connectivity probe is not a security audit, does not guarantee privacy, and does not guarantee availability from every network.

The workflow accepts an authorized source list through the Actions secret `SEMKAVPN_SOURCES_JSON`. It is passed only to the collection step and is not written to public status or cache. Never test or republish configurations without explicit permission.

## Voluntary support

**TON:** `UQCS0hP75N7YMTd91tXhPATDMObzFqx0Dz-TBLAEiC4KSx`

Donations are optional and do not provide special access or guarantees.

## License

MIT. See [LICENSE](LICENSE).
