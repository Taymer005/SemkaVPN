# Operational status

## Current check — 28 December 2026, 08:53 UTC

- Main commit `a8456ebbe9d8293ed15411050d7af54f2532f7c0` deployed successfully in Pages run [52260297217](https://github.com/Taymer005/SemkaVPN/actions/runs/52260297217) (#67); Control-plane CI run [52260297249](https://github.com/Taymer005/SemkaVPN/actions/runs/52260297249) (#399) also passed.
- The successful deployment intentionally contains an unavailable/empty subscription: **19 source records, 0 enabled, 0 fetched, 0 candidates, 0 Xray probes, 0 verified nodes**. There are also 0 registered operator servers. Green CI confirms the fail-closed deployment, not working public nodes.
- Root cause: every built-in third-party feed lacks the required server-operator evidence for public access and active checks. The code marks `activeCheckGranted=false`, and the source gate correctly excludes them before fetching. No permission flags were weakened.
- GitHub Actions Xray probes run on hosted runners, not on the user's own Russian ISP/device. Even a future passing CI probe will require a separate Russia-network check before claiming it works for users there.
- The publisher now reports `no_eligible_inputs` when no feed is enabled and no registered node is available, rather than mislabelling the empty input set as an Xray verification failure.

## Previous audit — 27 December 2026, 04:42 UTC

Аудит репозитория и live Pages: 27 декабря 2026 года, 04:42 UTC.

## Implemented in the repository

- Backend VLESS refresh starts immediately and repeats every 60 minutes by default; failed cycles use bounded exponential backoff and refresh cycles never overlap.
- VLESS-only ingestion, deduplication, bounded HTTPS feed retrieval, public-IP DNS pinning, GeoIP validation, and mandatory exclusion of RU/BY.
- Every candidate must pass a real Xray-to-HTTPS probe. Only verified nodes with measured latency enter the pool.
- The fastest currently verified node is returned by GET /api/vless/auto and appears first in GET /sub/auto.
- GET /api/vless/status exposes operational diagnostics without publishing VLESS credentials.
- Atomic persistent pool and registry storage are supported for backend deployments with a persistent volume.
- An authenticated admin registry supports own/volunteer nodes, separate permission evidence, authorized health checks, latency/history, and immediate removal when a registration is revoked or deleted.
- The static GitHub Pages publisher can refresh approved feeds and an optional approved own/volunteer registry on scheduled runs. It reads SEMKAVPN_VLESS_REGISTRY_JSON from an Actions secret, validates the registry state, writes a temporary file, and removes it after publication. Only verified VLESS links are written to the public subscription; the registry file is not published. Retention uses redacted status metadata and does not reload old subscription credentials.
- A public volunteer-server issue form collects operator authority, consent scope, proof URLs, region, general transport/security metadata, and capacity limits without accepting public VLESS credentials. Accepted operators must provide connection secrets privately through the protected admin onboarding path.
- A tested registry preparation helper rejects malformed/invalid state, caps input size, refuses overwrites, and has unit tests for those cases.
- GitHub Actions validates code, runs tests, performs a backend smoke test, validates static Pages output, and builds the production Docker image with the pinned Xray verifier. Pull-request CI does not load owner registry secrets or contact owner nodes.

## Source and permission status

- Nineteen third-party source candidates are recorded. All built-in candidates remain disabled unless separate feed-data redistribution, server-operator public-access, and active-check permissions are documented. Public share links and repository licenses alone are not operator consent.
- Current provider-page audit found no official public VLESS feed with redistribution permission. VLESS.io exposes account-based service access; MeduzaVPN FREE advertises its ULTRA protocol rather than VLESS; Veli VPN is a client, not a server operator. OpenTunnel and ClaudeSSH issue personal VLESS accounts that are not authorized for SemkaVPN redistribution; Simafri explicitly excludes VPN/proxy relays; VPSFree.io advertises personal WireGuard/OpenVPN use but no public VLESS redistribution permission.
- No approved own/volunteer server has been registered.
- Feed redistribution, server public-access, and active-check permissions remain separate requirements.

## Verification status

- Main HEAD at audit: `341a78dcb2dd1a8341a564d2688476595aa69dc6`. PR #1–#8 are merged; PR #9 was open with successful control-plane CI before this audit branch was added.
- Latest visible Pages schedule run: [52032380565](https://github.com/Taymer005/SemkaVPN/actions/runs/52032380565), completed successfully at 00:43 UTC. The latest visible main CI push run was [52006529495](https://github.com/Taymer005/SemkaVPN/actions/runs/52006529495), success.
- At 04:42 UTC, the live status artifact still reported `checkedAt=2026-12-27T00:36:39Z` and 57 entries. No later scheduled run was visible. `pnpm check:live-pages` rejected the artifact as older than 90 minutes, while the static HAPP URL still returned 57 VLESS entries. Treat that live subscription as stale; this is not an iPhone/HAPP test.
- Earlier Pages run [51990552381](https://github.com/Taymer005/SemkaVPN/actions/runs/51990552381) failed during deploy because three `github-pages` artifacts shared the same name. The later artifact naming change is present on main and the latest deployment succeeded.

## Live infrastructure status

- Owned or operator-submitted servers: **0** in the latest visible Pages status.
- Built-in third-party feeds eligible for active checks under the audited policy: **0**.
- GitHub Pages is live, but its latest status was older than 90 minutes at audit time. Its HAPP URL still served the old 57-entry subscription.
- No iPhone/HAPP device test was run; live client compatibility remains unconfirmed.
- Paid VPS, domains, provider APIs or automatic billing created by this code: **none**.

The runtime does not fabricate nodes. A source must document feed redistribution and separate server-operator consent for public access and active checks. Every eligible candidate must pass Xray verification. Static Pages can publish snapshots without a continuously running backend, but an unrun scheduled workflow cannot expire an existing static subscription; a dynamic backend or a later deployment is needed to remove a stale file.

## Next owner-controlled actions

1. Review and merge the permission-gating and fail-closed publication changes.
2. Provide an owned or volunteer server with documented public-access and active-check consent if a non-empty pool is required.
3. Configure SEMKAVPN_VLESS_REGISTRY_JSON or SEMKAVPN_VLESS_SOURCES_JSON only with the required permission evidence.
4. Confirm a fresh live Pages status after deployment. Test the resulting authorized subscription in HAPP on iPhone and record the network and time; CI does not provide this evidence.
