# Operational status

Последняя проверка кода: 23 декабря 2026 года.

## Implemented in branch `feat/live-vless-refresh-auto-fastest`

- Backend VLESS refresh: initial run at startup; successful refreshes repeat every 60 minutes by default (configurable), while failures retry with bounded exponential backoff. Cycles never overlap.
- VLESS-only ingestion, deduplication, bounded feed fetch, actual public-IP geolocation, mandatory exclusion of RU/BY, and real Xray-to-HTTPS verification.
- Fastest verified node is first in the subscription and returned by `GET /api/vless/auto`.
- New subscription endpoint: `GET /sub/auto`; status endpoint: `GET /api/vless/status`.
- Docker image installs pinned Xray and curl for the real tunnel verifier.
- 5 researched source candidates remain disabled pending endpoint redistribution permission. The runtime can accept up to 100 explicitly authorized feed definitions.
- GitHub Actions validates code changes on pushes/PRs (and manual dispatch) and builds the production Docker image. CI does not host the backend or refresh the pool; the 60-minute refresh runs inside a deployed backend process.

## Live infrastructure status

- Owned VLESS/Xray nodes: **0 known**.
- Enabled third-party feeds by default: **0**.
- Verified live nodes: **not yet measured in this branch**.
- HAPP subscription: **not available until at least one source is configured and passes the Xray check**.
- Paid VPS, domains, provider APIs or automatic billing created by this code: **none**.

The code does not fabricate nodes. Feed permission and successful Xray verification are required before a config can appear in the subscription. A running backend deployment is required for hourly refresh; GitHub Actions alone does not host the VLESS pool.
