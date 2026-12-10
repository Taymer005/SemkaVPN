# Upstream policy and setup

The live SemkaVPN deployment currently has no upstream feed configured. This is intentional: public subscription files remain inactive until the operator supplies a source that they own or are explicitly allowed to fetch, probe, and republish.

## What SemkaVPN can and cannot generate

SemkaVPN collects existing VLESS subscription entries, validates their syntax, checks connectivity through sing-box, and republishes a refreshed subscription. It cannot create a working remote VPN server from a random string. Every published entry must point to a real VLESS server that is operating and that the project is authorized to use and redistribute.

A successful sing-box probe confirms only that a test HTTPS request succeeded at that moment. It does not audit the server's security, privacy, ownership, or long-term availability.

## Add an authorized feed

Keep feed URLs out of tracked files. Add a repository Actions secret:

1. Open **Settings → Secrets and variables → Actions** in this repository.
2. Create a repository secret named `SEMKAVPN_SOURCES_JSON`.
3. Set its value to a JSON array, for example:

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

Replace the example URL with a real HTTPS feed you own or have explicit permission to monitor and republish. Do not copy random public proxy lists. The `authorized: true` field is an operator declaration, not an automatic permission check.

The hourly workflow injects this secret only into the collection step. The URL and VLESS credentials are not written to the public status JSON or Actions Cache. Source names and aggregate result counts are visible on the public dashboard. After adding or changing the secret, run **Actions → SemkaVPN hourly refresh → Run workflow** once to verify the setup; future refreshes are scheduled hourly at minute 17 (GitHub may delay scheduled jobs).

## Current live configuration

- `config/sources.yaml` remains `sources: []`; no private source secret is currently configured in the project documentation.
- Without an authorized source, the pipeline reports `setup_required` and clears any stale subscription entries.
- With a source configured, an incomplete collection or failed check does not replace the previous published feed. A new feed is published only after the configured source set completes and at least one node passes verification.
- The public output is capped at 90 VLESS entries.

Do not re-enable a third-party source solely because its repository is public or carries an MIT license. Software licensing does not automatically grant permission from each independent server operator to test, redistribute, or operate their proxy endpoint.

SemkaVPN does not own or operate third-party servers. Unknown proxy operators may observe a client's IP address and connection metadata. Do not use untrusted servers for sensitive traffic.
