# Upstream policy and setup

SemkaVPN is configured with one public VLESS feed from HiddenIO. The feed endpoint is offered publicly as a subscription source, and HiddenIO's published Terms allow automated access within its rate limits while prohibiting resale without attribution. SemkaVPN preserves attribution in the source name and public dashboard and does not charge for this feed.

- Feed: https://hiddenio.com/sub/vless?format=raw&limit=100
- Publisher: https://hiddenio.com/
- Source policy: https://hiddenio.com/en/source-policy
- Terms: https://hiddenio.com/en/terms
- API/rate-limit notes: https://hiddenio.com/en/developers

This does **not** mean HiddenIO owns or operates the individual servers. HiddenIO describes its index as configurations gathered from public sources and says it does not operate, test, or endorse the listed servers. SemkaVPN checks connectivity through sing-box, but that is not a security, privacy, ownership, or legal audit. Every node remains a third-party service and may disappear or observe connection metadata.

## What SemkaVPN can and cannot generate

SemkaVPN collects existing VLESS subscription entries, validates their syntax, checks connectivity, ranks the successful nodes, and republishes a refreshed subscription. It cannot create a working remote VPN server from a random string. A new VLESS entry must point to a real server that already exists.

The public feed currently limits the source fetch to 100 entries; the published SemkaVPN list is capped at 90 verified VLESS nodes. A source may return fewer entries, and the number of working nodes may be much lower. Never treat the 90-node cap as a promise that 90 servers will be online.

## Additional sources reviewed

These public feeds were found, but are **disabled** in `config/sources.yaml` because their feed pages or software licenses do not clearly grant SemkaVPN the right to test and republish the underlying third-party server entries:

| Candidate | Public feed | Why it remains disabled |
|---|---|---|
| mehrtat/vless-collector | https://raw.githubusercontent.com/mehrtat/vless-collector/main/vless.txt | Publicly published collection; no clear license/permission for republishing the individual server entries was found. |
| Hinderchik/free-vless | https://hinderchik.github.io/free-vless/docs/index.txt | Public subscription is advertised for client import; no clear redistribution permission was found. |
| whoahaow/rjsxrd | https://raw.githubusercontent.com/whoahaow/rjsxrd/main/split-by-protocols/vless-secure.txt | Public config list; no clear downstream redistribution permission was found. |
| gfpcom/free-proxy-list | https://raw.githubusercontent.com/wiki/gfpcom/free-proxy-list/lists/vless.txt | The repository is MIT-licensed, but its README says the proxy entries are collected from public sources; the repository license does not establish rights from each server operator. |
| 735754647/Free-Nodes | https://735754647.github.io/Free-Nodes/v2ray-raw.txt | Public mixed-protocol list; no clear license for republishing individual entries was found. |

The MIT license of an aggregator's code does not automatically grant rights over independently operated servers or credentials contained in collected config entries. These candidates should only be enabled after their publishers and the relevant operators' terms clearly allow this use.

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
