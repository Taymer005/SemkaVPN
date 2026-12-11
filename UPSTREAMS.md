# Upstream policy and setup

SemkaVPN uses several primary external feeds plus its own last-published subscription as a retention feed:

| Publisher | Feed | License / attribution | Input cap |
|---|---|---|---:|
| [OutlineKeys VLESS catalog](https://outlinekeys.com/protocols/vless/) | First public listing page; up to 40 key detail pages per refresh | Public end-user catalog; attribution retained; no explicit automated republication permission located, so collection is rate-limited and must stop on operator objection | 40 |
| [735754647/Free-Nodes](https://github.com/735754647/Free-Nodes) | https://735754647.github.io/Free-Nodes/v2ray-raw.txt | Upstream repository MIT license; publisher attribution retained | 1000 |
| [indelingDanil/MyAppVPN-subs](https://github.com/indelingDanil/MyAppVPN-subs) | https://raw.githubusercontent.com/indelingDanil/MyAppVPN-subs/output/vless.txt | Upstream repository MIT license; publisher attribution retained | 500 |
| [tiagorrg/vless-checker](https://github.com/tiagorrg/vless-checker) | https://raw.githubusercontent.com/tiagorrg/vless-checker/main/docs/keys.json | Checker code MIT; source data attribution also points to [igareck/vpn-configs-for-russia](https://github.com/igareck/vpn-configs-for-russia), GPL-3.0 | 250 |
| SemkaVPN retention feed | https://taymer005.github.io/SemkaVPN/subscriptions/vless.txt | SemkaVPN's own last-published subscription | 90 |

OutlineKeys is collected from its public VLESS listing page only. SemkaVPN fetches at most 40 detail pages sequentially with a 150 ms pause, accepts only cards marked Online and checked within the last two hours, and then independently probes each candidate through Xray. The website states that its public keys are re-tested hourly and that the catalog is refreshed every 15 minutes. It does not expose a documented public API or clearly state a downstream automated-republication license; this source is rate-limited and must be disabled if the operator objects. The first feed contains multiple protocols; SemkaVPN accepts VLESS only. The second feed is a VLESS-only output from the upstream project's `output` branch. The third is a JSON result feed refreshed every 30 minutes. SemkaVPN extracts only ordinary full-tunnel country groups (`baltics`, `finland`, `germany`, `sweden`, `netherlands`, `poland`, and `other_countries`). White-list routing groups are excluded. The JSON `updated_at` field is checked, and data older than four hours is rejected. All sources are fetched over HTTPS.

The checker project is MIT-licensed, while its README names the GPL-3.0-licensed IGARECK dataset as its key source. SemkaVPN preserves both attributions. Neither license is a security audit or proof that every remote server operator is affiliated with the feed publisher. Individual server operators remain third parties.

## What SemkaVPN can and cannot generate

SemkaVPN collects existing VLESS entries from refreshed feeds, validates their syntax, checks connectivity through Xray-core, and republishes a ranked subscription. It cannot create a working remote VPN server from a random string. A new VLESS entry must point to a real server that already exists. The last published SemkaVPN subscription is also fetched on each run, so working nodes can remain discoverable after upstream rotation.

The public output is capped at 90 unique verified VLESS nodes. This is a maximum, not a promise that 90 nodes will be available. Germany, the Netherlands, Estonia, Finland, Poland, and Kazakhstan are prioritized in that order; VLESS TCP REALITY is preferred within each country, then latency sorts nodes. Equivalent TCP/RAW variants that differ only by unused `host` or `path` query fields are deduplicated. Each published URI receives a display name in the format `SemkaVPN - Country #N`. Country names are read from upstream country labels/flags and recognized city names; numbering restarts independently for each country. Nodes without a reliable country label are marked `Неизвестно` rather than having a country guessed.

## Other sources reviewed

These feeds remain disabled for the reasons shown:

| Candidate | Public feed | Status |
|---|---|---|
| HiddenIO | https://hiddenio.com/sub/vless?format=raw&limit=100 | Disabled after GitHub Actions received `Connection refused` on 2026-12-10. |
| mehrtat/vless-collector | https://raw.githubusercontent.com/mehrtat/vless-collector/main/vless.txt | 35 VLESS entries in the latest inspected feed; Xray-tested upstream, but no license or clear permission for republication was found. |\n| dfantomasd/MyVPN-subscription | https://dfantomasd.github.io/MyVPN-subscription/public/happ.txt | 19 VLESS entries in the inspected feed; sing-box tunnel + HTTPS probe upstream, but no license or clear permission for republication was found. |\n| splatedk-web/vless-splate-configs-country | https://raw.githubusercontent.com/splatedk-web/vless-splate-configs-country/main/subscriptions/only_vless.txt | 61 VLESS entries in the inspected file; updated 2026-12-10, but no license or clear permission for republication was found. |
| Hinderchik/free-vless | https://hinderchik.github.io/free-vless/docs/index.txt | Public subscription for client import; no clear downstream redistribution permission was found. |
| gfpcom/free-proxy-list | https://raw.githubusercontent.com/wiki/gfpcom/free-proxy-list/lists/vless.txt | Repository code is MIT-licensed, but the README says nodes are collected from public sources; explicit permission for the node entries was not established. |
| histeenn/VLESS-PO-GRIBI | https://raw.githubusercontent.com/histeenn/VLESS-PO-GRIBI/main/deploy/sub.txt | MIT-licensed repository, but most VLESS entries do not carry a reliable country label. Kept out of the active set until country attribution and source policy are reviewed. |

The [Parsabrg/free_sub](https://github.com/Parsabrg/free_sub) project is a Windows-based local collector rather than a static upstream feed; it tests nodes from the operator's own network, so its result is not directly reusable as a GitHub Actions feed.\n\nAn upstream repository license covers material distributed under that repository's license; it does not prove that every remote server is secure, reliable, or operated by the repository owner. SemkaVPN preserves attribution and applies its own connectivity checks, but those checks are not a security audit or a privacy guarantee.

## Add another authorized feed

Private or operator-approved HTTPS feeds can be kept out of tracked files with a repository Actions secret:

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

Replace the example URL with a real feed you own or have explicit permission to monitor and republish. The `authorized: true` field is an operator declaration, not an automatic permission check. The 30-minute workflow injects this secret only into the collection step. Feed URLs and VLESS credentials are not written to public status or Actions Cache.

## Publishing behavior

The probe engine is pinned Xray-core. The generated Xray profile mirrors the VLESS URI transport and security fields and sends a bounded HTTPS request through a local SOCKS inbound. This is closer to Happ than a sing-box-only check, but client networks, ISP filtering, and server changes can still produce different results.

- Only VLESS entries are accepted.
- The collector validates HTTPS source URLs, rejects private/local source addresses, and applies request-size and timeout limits.
- Up to 1,000 nodes are checked per run, with up to 300 new candidates included in the rotation. Up to 10 Xray-core probes run concurrently; each node has a shared 200-second network-probe deadline across the pinned HTTPS targets, with the connection phase capped at 20 seconds.
- Nodes are ranked using recent success history and measured latency.
- A node remains eligible for publication for up to one hour after its last successful check, but only if the latest persisted probe result is `success`. A confirmed failure or inconclusive latest check removes the node from the published subscription; a later successful probe can restore it.
- The output is capped at 90 unique entries.
- A failed or incomplete upstream refresh must not erase the last known-good entries. The retained SemkaVPN feed may be rechecked and republished while primary sources are unavailable.
- Stable TXT and Base64 subscription URLs are published through GitHub Pages.

The probe proves only that one test request succeeded through Xray-core from the GitHub Actions runner at that moment. It does not guarantee speed, availability from every country/network, server integrity, or privacy.

Do not use unknown public proxies for passwords, payments, private messages, or other sensitive traffic. A proxy operator may observe a client's IP address and connection metadata.
