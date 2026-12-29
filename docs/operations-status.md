# Operational status

## Current release check — 29 December 2026, 11:31 UTC

- Repository: `Taymer005/SemkaVPN`; default branch: `main`.
- Current main commit: `11247406e66a13d013e1eb944138891034a6a09d` (includes merged PR #17 and PR #18).
- No open pull requests were found during this check.
- Control-plane CI run [#407](https://github.com/Taymer005/SemkaVPN/actions/runs/52311461234) completed successfully.
- GitHub Pages publish run [#77](https://github.com/Taymer005/SemkaVPN/actions/runs/52511200883) completed successfully. The refresh gate, dependency install, pinned Xray verifier, typecheck, tests, static build, artifact validation, Pages deployment, and post-deployment endpoint checks all passed.
- Test result from Pages run #77: **355 passed, 1 skipped** (36 test files passed, 1 skipped).
- The deployment's post-publish check returned `livePages=ok`, `availability=unavailable`, `verifiedCount=0`, `probePassedCount=0`, and `probeCandidateCount=0`. The generated timestamp was `2026-12-29T11:31:33.210Z`.
- The publisher reported **19 source records, 0 enabled, 0 fetched, 0 candidates, 0 verified nodes**, and **0 operator servers submitted / 0 working**. `lastError=no_eligible_inputs`.
- The Actions log showed `SEMKAVPN_VLESS_SOURCES_JSON` empty. No approved-node registry was supplied.
- Static artifact validation returned `base=/SemkaVPN/`, `assets=6`, `stale=true`, and `verifiedCount=0`. The output is deliberately fail-closed: no node URI, automatic selection, or HAPP subscription entries are published.

## Implemented and verified

- VLESS-only dashboard and subscription publisher.
- VLESS URI, Base64, and structured configuration ingestion with validation and deduplication.
- Permission-gated built-in feed registry; candidate feeds stay disabled without evidence for feed redistribution and separate server-operator public-access / active-check consent.
- Public-IP/DNS validation, region filtering, Xray HTTPS verification, measured latency, fastest-first selection, and the strict pool-quality gate.
- 60-minute refresh cadence with a secondary recovery schedule; GitHub may delay scheduled jobs.
- Static GitHub Pages publication and post-deployment checks for the status, auto-selection artifact, and HAPP subscription.
- Fail-closed empty-pool publication when no eligible inputs or verified nodes exist.
- Protected own/volunteer-node registry support for a backend deployment with persistent storage, plus a public volunteer contribution form that does not request secrets.
- CI coverage for typecheck, test suite, build, backend smoke checks, static artifact validation, Xray verifier behavior, and Docker build.

## Actual production state

| Area | State |
|---|---|
| Source code and main CI | **PASS** |
| GitHub Pages deployment | **PASS** |
| Published status/auto/subscription consistency | **PASS** |
| Approved VLESS server inputs | **0** |
| Verified VLESS nodes | **0** |
| HAPP import with a real node | **NOT TESTED — no non-empty subscription** |
| iPhone / carrier-specific connection | **NOT TESTED** |
| Persistent public backend | **NOT DEPLOYED** |

The Pages-only path is deployed and does not require a separate always-on backend. The backend/admin path is implemented in the repository but requires an operator-controlled host and persistent volume. No VPS, domain, paid provider, or automatic billing was provisioned by this project.

A passing GitHub Actions Xray test is not a test from an iPhone, HAPP, a mobile carrier, or a particular ISP. A published VLESS URI also does not by itself prove client compatibility.

## Remaining hard blocker

The project cannot provide a working connection until at least one real VLESS server or feed is supplied with the required authorization and configuration. The current repository has no approved server and no eligible built-in source. This is an infrastructure/input blocker, not a failing TypeScript build or failed Pages deployment.

For an own or volunteer server, the operator must confirm authority to provide the service and separately permit public subscription distribution and active health checks. Keep the VLESS URI, UUID, Reality keys, and private subscription data out of public issues and Git.

## Next steps

1. Obtain an own or volunteer VLESS node through the private onboarding path, or a feed with the required documented permissions.
2. Add the approved record to the protected registry / Actions secret. For the Pages-only deployment, use `SEMKAVPN_VLESS_REGISTRY_JSON`; for an approved feed, use `SEMKAVPN_VLESS_SOURCES_JSON`.
3. Rerun the Pages workflow and require a fresh, non-empty snapshot with the configured quality gate passing.
4. Import that real subscription into HAPP on the target iPhone and test a later refresh. Record the client version, network, and timestamp; CI cannot replace this test.

## Release verdict

- Code and static deployment: **DONE**.
- Working VPN pool: **BLOCKED — no approved server inputs**.
- Real HAPP / iPhone validation: **NEEDS INPUT — requires a non-empty approved subscription and a device test**.
