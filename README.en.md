# SemkaVPN

**SemkaVPN is an open-source, VLESS-only subscription collector and health checker.** It reads HTTPS feeds that you own or are explicitly authorized to test and republish, deduplicates VLESS share links, probes them with sing-box, and publishes plain-text and Base64 subscriptions.

> **Security notice:** SemkaVPN does not own or operate its servers. Two public upstream feeds are configured by default; their repositories publish MIT licenses (see [UPSTREAMS.md](UPSTREAMS.md)). Third-party operators may observe your IP address, connection timing, and traffic metadata. A successful connectivity probe is not a security or privacy audit. Do not send sensitive information through free public proxies.

## Features

- Accepts **VLESS only**. VMess, Trojan, Shadowsocks, and all other URI schemes are rejected during parsing and filtered again before publication.
- Parses URI-per-line feeds and Base64-encoded text subscriptions.
- Supports VLESS TLS/REALITY, WebSocket, gRPC, and HTTPUpgrade where supported by the sing-box adapter.
- Handles REALITY `pbk`, `pb`, `publicKey`, `sid`, and `shortId` parameters.
- Rejects profiles that explicitly disable TLS certificate verification.
- Deduplicates by connection identity, ignoring only the display-name fragment.
- Performs a real HTTPS request through a local sing-box SOCKS inbound, not just a TCP port check.
- Requires three consecutive confirmed failures before marking a node dead.
- Treats inconclusive probe results as unknown, not as node failures.
- Preserves the previous feed when sources or checks temporarily fail.
- Publishes **up to 90** verified VLESS nodes. If fewer pass, fewer are published; placeholders are never presented as working nodes.
- Runs hourly via GitHub Actions; scheduled jobs may be delayed by GitHub.
- Stores runtime state between runs in GitHub Actions Cache instead of a public Git branch. Raw source URLs are never written to public status JSON.

## Subscription and status URLs

After GitHub Pages is enabled and the first successful workflow run:

- VLESS TXT: `https://taymer005.github.io/SemkaVPN/subscriptions/vless.txt`
- VLESS Base64: `https://taymer005.github.io/SemkaVPN/subscriptions/vless.b64`
- Compatibility TXT: `https://taymer005.github.io/SemkaVPN/subscriptions/all.txt`
- Compatibility Base64: `https://taymer005.github.io/SemkaVPN/subscriptions/base64.txt`
- Status JSON: `https://taymer005.github.io/SemkaVPN/status.json`
- Dashboard: `https://taymer005.github.io/SemkaVPN/`

These URLs are permanent. On the first successful refresh, SemkaVPN fetches the two configured upstream feeds, keeps only VLESS, and independently tests candidates before publication. If no node passes, the previous subscription is preserved or the initial empty placeholder remains.

## Sources and adding your own

Two public upstream feeds are configured by default: `0xRadikal verified public feed` and `Barry-Far VLESS public feed`. Their repository links, MIT notices, and third-party server warnings are documented in [UPSTREAMS.md](UPSTREAMS.md). SemkaVPN downloads them over HTTPS and independently verifies each candidate.

To change or disable an upstream, edit `config/sources.yaml`.
2. Add an HTTPS URL for a VLESS feed that you operate or are explicitly allowed to test and republish.
3. Set `authorized: true` only after verifying that permission.
4. Set `enabled: true`.
5. Run **Actions → SemkaVPN hourly refresh → Run workflow**. Your sources are merged with the preconfigured feeds unless you disable those entries.

### Private source URLs with GitHub Secrets

Never commit a private subscription URL containing a token to this public repository. Open **Settings → Secrets and variables → Actions → New repository secret** and create a secret named `SEMKAVPN_SOURCES_JSON`.

Set its value to a JSON array, for example:

```json
[
  {
    "name": "my-authorized-feed",
    "url": "https://provider.example/subscription?token=YOUR_TOKEN",
    "enabled": true,
    "authorized": true,
    "max_nodes": 500
  }
]
```

Replace the example URL with your own. Do not paste private URLs into Issues, Pull Requests, README files, or public configuration. The public status page only shows each source name, the number of discovered nodes, and the fetch result; it does not expose the URL path or query parameters.

Sources from `config/sources.yaml` and the secret JSON are merged. Every source must explicitly set `authorized: true`. This is the project owner's attestation, not an automatic license check.

```yaml
sources:
  - name: my-vless-feed
    url: https://example.net/my-vless.txt
    enabled: true
    authorized: true
    max_nodes: 500
```

Do not commit private subscription URLs containing access tokens into a public repository. Use GitHub Actions secrets and a private runtime configuration instead.

## How checking and replacement work

The pipeline fetches configured feeds, extracts only `vless://` entries, validates syntax and safety parameters, deduplicates profiles, and tests candidates through sing-box using a short HTTPS `204` request. A single or temporary failure does not remove a working node. Three consecutive confirmed failures are required before a node is marked dead. The publisher sorts healthy nodes by reliability and latency and emits no more than 90 entries.

`active` means only that the test HTTPS request succeeded from the GitHub Actions runner. It does not guarantee that the node works from your network or that its operator is trustworthy.

## Local development

Requires Python 3.11+, `sing-box`, and `curl`.

```bash
python -m venv .venv
pip install -e ".[dev]"
python -m semkavpn run --sources config/sources.yaml --settings config/settings.yaml --state state/nodes.json --output public
pytest
```

## Default limits

- Up to 20 sources.
- Up to 360 checks per hourly run.
- Up to 240 slots reserved for new/unverified nodes.
- 8 concurrent checks.
- 12-second per-node timeout.
- 3 consecutive confirmed failures before removal.
- 36-hour grace period after last successful check.
- Publication target: up to 90 verified VLESS nodes.

## Long-term maintenance

Collection, parsing, probing, state reconciliation, and publication are separated into independent modules. The state file is schema-versioned; add explicit migrations when changing it. Update dependencies and the pinned sing-box version through tested pull requests. GitHub Actions is a useful free starting point, not an uptime guarantee. For long-term operation, the same CLI can run in Docker with a persistent volume and an external scheduler.

An hourly cron is a target frequency, not a guarantee of execution at an exact minute. Actions Cache stores only hashed node identifiers and health metrics, not credentials or server addresses. It is not a secret vault. Long-term reliability still requires maintenance, dependency updates, backups, and workflow monitoring.

## Voluntary support

Donations are optional and do not provide special access or service guarantees.

**TON:** `UQCS0hP75N7YMTd91tXhPATDMObzFqx0Dz-TBLAEi0iC4KSx`

## License

MIT. See [LICENSE](LICENSE).