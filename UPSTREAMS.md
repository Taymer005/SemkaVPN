# Upstream feed attribution

SemkaVPN uses the following public upstream repositories as input feeds. Their repository pages publish MIT licenses. SemkaVPN downloads only the listed feed files, extracts VLESS URIs, rejects other protocols, and independently tests candidate nodes before publication.

These are third-party servers. The upstream project maintainers do not operate or endorse every server endpoint. A valid repository license does not make a proxy operator trustworthy and does not guarantee that each server will remain available.

## 0xRadikal / Free-v2ray-Configs

- Repository: https://github.com/0xRadikal/Free-v2ray-Configs
- Feed: https://raw.githubusercontent.com/0xRadikal/Free-v2ray-Configs/main/verified/configs_base64.txt
- Repository license: MIT
- Copyright notice: Copyright (c) 2026 0xRadikal
- License text: [licenses/0xradikal-MIT.txt](licenses/0xradikal-MIT.txt)

## Barry-Far / V2ray-Config

- Repository: https://github.com/barry-far/V2ray-Config
- Feed: https://raw.githubusercontent.com/barry-far/V2ray-Config/main/Splitted-By-Protocol/vless.txt
- Repository license: MIT
- Copyright notice: Copyright (c) 2025 barry-far
- License text: [licenses/barry-far-MIT.txt](licenses/barry-far-MIT.txt)

## Important usage notice

SemkaVPN does not own or operate the upstream servers. A successful check only proves that a server carried the test HTTPS request from the GitHub Actions runner at that time. It is not a security, privacy, or anonymity audit. Do not send sensitive information through free public proxies. Operators may observe the client's IP address and connection metadata. Availability can vary by country, ISP, and client.

## Redistribution and attribution scope

Both upstream repositories present the referenced files as subscription feeds for end users and publish MIT license texts in their repositories. SemkaVPN uses those public feed files as inputs, filters out every scheme except VLESS, and keeps this attribution notice and the corresponding license copies in this repository. The MIT notices apply to material covered by those upstream repository licenses; they do not prove that every independent server operator has reviewed or endorsed SemkaVPN. If an upstream maintainer requests removal of their feed, it must be disabled promptly.

SemkaVPN does not claim ownership of any endpoint, server, UUID, or access credential found in an upstream feed. Public availability is not a security guarantee. Treat every free public server as untrusted.
