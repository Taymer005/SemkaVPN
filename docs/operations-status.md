# Operational status

## Current check — 28 December 2026, 11:32 UTC

- Main commit `6d4b4b3b5181498cd8ca20334f78a0f7db444d93` includes PR #15 (accurate `no_eligible_inputs` diagnostics) and PR #16 (specific dashboard explanation for an empty authorized pool).
- Control-plane CI run [52286018232](https://github.com/Taymer005/SemkaVPN/actions/runs/52286018232) (#402) completed successfully, including typecheck, unit tests, production build, backend smoke test, local Xray E2E, Pages static validation, and Docker image build.
- Pages run [52286018190](https://github.com/Taymer005/SemkaVPN/actions/runs/52286018190) (#69) completed successfully, including static artifact validation, deployment, and post-deployment endpoint checks.
- The published snapshot was generated at `2026-12-28T11:32:34Z`: **19 source records, 0 enabled, 0 fetched, 0 candidates, 0 Xray probes, 0 verified nodes**; availability is `unavailable` and `lastError=no_eligible_inputs`. No approved operator server is registered.
- Root cause remains unchanged: built-in third-party feeds do not have the required operator authorization for public access and active checks. All remain disabled before fetch; no permission flags were weakened.
- PR #16 makes the dashboard state this cause directly instead of displaying only a generic stale-snapshot message. Unit tests for this status mapping are being added in the current PR.
- CI's Xray E2E uses a local test server. Production source probes run from GitHub-hosted infrastructure. Neither proves availability from a particular phone, ISP, or client. No real HAPP import was performed because the published subscription is empty.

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

1. Review any own/volunteer server contribution and confirm the operator explicitly permits public subscription distribution, end-user access, and active checks.
2. Keep VLESS URIs, UUIDs, Reality keys, and private subscription links out of public issues and Git. Transfer accepted credentials only through the protected onboarding path.
3. Configure `SEMKAVPN_VLESS_REGISTRY_JSON` through repository Actions secrets only after the server and permissions are approved; rerun Pages publication to verify the resulting snapshot.
4. Only after a non-empty approved pool is published, test import and refresh in a real HAPP client. Record the client, network, and timestamp; CI cannot provide this evidence.
