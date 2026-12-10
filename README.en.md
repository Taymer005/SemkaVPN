# SemkaVPN

**SemkaVPN is an open-source status dashboard, CI project, and development base for a VLESS validation pipeline.**

## Current mode

The public SemkaVPN instance currently runs without upstream feeds. Public subscription files are intentionally empty, and stale entries are cleared on the next refresh. The project does not redistribute third-party servers or claim to provide 90 working nodes.

- Status dashboard: https://taymer005.github.io/SemkaVPN/
- Status JSON: https://taymer005.github.io/SemkaVPN/status.json
- Repository: https://github.com/Taymer005/SemkaVPN

## Included

- Responsive static status dashboard.
- GitHub Actions for compilation, linting, and tests.
- Hourly workflow that publishes the `public` directory to GitHub Pages.
- VLESS URI and Base64 subscription parser with unit tests.
- sing-box adapter for local profile checks.
- HTTPS source validation, public-IP checks, response-size limits, and timeouts.
- Runtime health metadata in Actions Cache; raw URIs, UUIDs, server hosts, and feed URLs are not stored there.

## Subscription endpoints

The endpoints remain available for compatibility, but they do not contain working profiles in the current public mode:

| Format | URL |
|---|---|
| VLESS TXT | https://taymer005.github.io/SemkaVPN/subscriptions/vless.txt |
| VLESS Base64 | https://taymer005.github.io/SemkaVPN/subscriptions/vless.b64 |
| Status JSON | https://taymer005.github.io/SemkaVPN/status.json |
| Dashboard | https://taymer005.github.io/SemkaVPN/ |

Do not import the empty subscription as a working VPN profile.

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
- `semkavpn/pipeline.py` — pipeline orchestration and status/subscription output.
- `public/` — GitHub Pages assets.
- `.github/workflows/` — CI and dashboard deployment.

## Security

Do not use unknown free proxies for passwords, payments, or other sensitive data. A proxy operator may observe a client's IP address and connection metadata. A successful connectivity probe is not a security audit, does not guarantee privacy, and does not guarantee availability from every network.

The public workflow does not fetch third-party proxy feeds and does not pass feed-list secrets. Never test or republish configurations without explicit permission.

## Voluntary support

**TON:** `UQCS0hP75N7YMTd91tXhPATDMObzFqx0Dz-TBLAEi0iC4KSx`

Donations are optional and do not provide special access or guarantees.

## License

MIT. See [LICENSE](LICENSE).
