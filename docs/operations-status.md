# Operational status

Последняя проверка кода и публичных источников: 25 декабря 2026 года.

## Implemented in branch `feat/live-vless-refresh-auto-fastest`

- Backend VLESS refresh starts immediately and repeats every 60 minutes by default; failed cycles use bounded exponential backoff and refresh cycles never overlap.
- VLESS-only ingestion, deduplication, bounded HTTPS feed retrieval, public-IP DNS pinning, GeoIP validation, and mandatory exclusion of RU/BY.
- Every candidate must pass a real Xray-to-HTTPS probe. Only verified nodes with measured latency enter the pool.
- The fastest currently verified node is returned by `GET /api/vless/auto` and appears first in `GET /sub/auto`.
- `GET /api/vless/status` exposes operational diagnostics without publishing VLESS credentials.
- Atomic persistent pool and registry storage are supported when their file paths are configured on a persistent volume.
- An authenticated admin registry supports own/volunteer nodes, separate permission evidence, authorized health checks, latency/history, and immediate removal when a registration is revoked or deleted.
- GitHub Actions validates code, runs tests, performs a backend smoke test, validates static Pages output, and builds the production Docker image with the pinned Xray verifier.
- Six researched third-party source candidates remain disabled. Their code/data licenses do not establish endpoint-level redistribution and server-operator public-access permission.

## Verification status

- Latest inspected PR CI run: **success** (typecheck, tests, build, production backend smoke test, static artifact validation, Docker image build).
- PR: [#1 — Implement hourly verified VLESS pool and fastest auto selection](https://github.com/Taymer005/SemkaVPN/pull/1), still open and draft.
- Last observed PR head: `411cba9fffa95cee742e9c06d93287c92c8cad73` (24 December 2026).

## Live infrastructure status

- Owned VLESS/Xray nodes: **0 known**.
- Enabled third-party feeds by default: **0**.
- Verified live nodes: **0** (no authorized non-empty source or registered server is configured).
- Public HAPP subscription: **not available** until at least one approved node passes the real Xray check.
- Production backend deployment: **not configured/verified**.
- GitHub Pages deployment: **not confirmed enabled**.
- Paid VPS, domains, provider APIs or automatic billing created by this code: **none**.

The runtime does not fabricate nodes. Feed-owner redistribution permission, server-operator public-access permission, and successful Xray verification are separate requirements. A running backend with persistent storage is required for continuous hourly refresh. GitHub Actions/Pages alone do not provide a VLESS tunnel or continuously running backend.

## Next owner-controlled actions

1. Privately register an owned or volunteer-provided VLESS server with written permission for end-user access and active health checks, or provide endpoint-level source permissions.
2. Configure a backend host and persistent volume; no production host has been selected or deployed by this branch.
3. Enable GitHub Pages in repository settings if static dashboard/subscription publishing is desired.
4. Merge the reviewed PR and test import/update using a real HAPP client. An already active client connection cannot be forcibly switched by a subscription server; the client must refresh its subscription and apply the new selection.
