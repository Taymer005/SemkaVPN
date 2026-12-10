# Upstream policy and setup

SemkaVPN currently has one enabled public feed:

- Publisher: **735754647/Free-Nodes**
- Repository: https://github.com/735754647/Free-Nodes
- Subscription feed: https://735754647.github.io/Free-Nodes/v2ray-raw.txt
- License: the repository includes an MIT license; SemkaVPN retains the publisher attribution.
- Feed format: a raw V2Ray/Xray list containing multiple protocols. SemkaVPN parses and accepts VLESS only.

This source gives SemkaVPN a public feed to test. It does **not** mean the repository owner operates every included server. The upstream project aggregates entries from public sources, and the individual server operators remain third parties. SemkaVPN cannot guarantee their permission, security, privacy, speed, or uptime.

## What SemkaVPN can and cannot generate

SemkaVPN collects existing VLESS subscription entries, validates their syntax, checks connectivity through sing-box, ranks the successful nodes, and republishes a refreshed subscription. It cannot create a working remote VPN server from a random string. A new VLESS entry must point to a real server that already exists.

The upstream list may contain several protocols. The SemkaVPN parser drops every protocol except VLESS. The public output is capped at 90 verified VLESS nodes. This is a maximum, not a promise that 90 nodes will be available.

## Other sources reviewed

These feeds were discovered but remain disabled for the reasons shown:

| Candidate | Public feed | Status |
|---|---|---|
| HiddenIO | https://hiddenio.com/sub/vless?format=raw&limit=100 | Disabled after GitHub Actions received `Connection refused` on 2026-12-10. Its public feed terms allow automated access with attribution; re-enable only after the endpoint is reachable again. |
| mehrtat/vless-collector | https://raw.githubusercontent.com/mehrtat/vless-collector/main/vless.txt | Public VLESS list, but no license or clear permission for republication was found. |
| Hinderchik/free-vless | https://hinderchik.github.io/free-vless/docs/index.txt | Public subscription for client import; no clear downstream redistribution permission was found. |
| gfpcom/free-proxy-list | https://raw.githubusercontent.com/wiki/gfpcom/free-proxy-list/lists/vless.txt | Repository code is MIT-licensed, but the README says nodes are collected from public sources. The very large list also exceeds the current collector's normal source-size budget. |

A code repository's license does not automatically make every third-party server safe, reliable, or operated by the repository owner. SemkaVPN preserves attribution for the enabled feed and applies its own connectivity checks, but those checks are not a security or permission audit.

## Add another authorized feed

Private or operator-approved feed URLs can be kept out of tracked files with a repository Actions secret:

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

Replace the example URL with a real HTTPS feed you own or have explicit permission to monitor and republish. The `authorized: true` field is an operator declaration, not an automatic permission check. The hourly workflow injects this secret only into the collection step. Feed URLs and VLESS credentials are not written to public status or Actions Cache.

The public workflow is scheduled hourly at minute 17 (GitHub may delay scheduled runs). Run **Actions → SemkaVPN hourly refresh → Run workflow** to perform an immediate collection after changing source configuration.

## Publishing behavior

- Only VLESS entries are accepted.
- The collector validates HTTPS source URLs, rejects private/local source addresses, and applies request-size and timeout limits.
- sing-box tests each selected node by making a bounded HTTPS connectivity request.
- Nodes are ranked using recent success history and measured latency.
- A node is removed after three confirmed failures; inconclusive infrastructure failures do not count as node failures.
- The output is capped at 90 entries.
- A failed or incomplete refresh must not replace the last known-good subscription.
- Stable TXT and Base64 subscription URLs are published through GitHub Pages.

The probe proves only that one test request worked from the GitHub Actions runner at that moment. It does not guarantee speed, availability from every country/network, server integrity, or privacy.

Do not use unknown public proxies for passwords, payments, private messages, or other sensitive traffic. A proxy operator may observe a client's IP address and connection metadata.
