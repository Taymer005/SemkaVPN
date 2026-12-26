# SemkaVPN deployment

This directory contains deployment templates only. It does not create a VPS, domain, certificate, UUID, or production node by itself.

## Control plane

Build and run the application with the root `Dockerfile`. Supply managed environment values from `.env.example`. The image runs as the unprivileged `node` user, exposes a loopback healthcheck, and can run without nodes while correctly reporting that VLESS configuration is unavailable. Set `SEMKAVPN_CORS_ORIGIN` only when a separate HTTPS frontend origin needs access to the public VLESS API.

## VLESS node (own or volunteer server)

On the server (Ubuntu/Debian, public IP, outside RU/BY):

```bash
curl -fsSLO https://raw.githubusercontent.com/Taymer005/SemkaVPN/main/deploy/scripts/install-xray-node.sh
sudo OPERATOR_NAME="your-nick" bash install-xray-node.sh
```

It installs a pinned Xray with VLESS + REALITY (no domain or certificate), asks for consent, and prints a `SEMKAVPN_ENTRY={...}` line.

1. The operator opens the [volunteer server form](https://github.com/Taymer005/SemkaVPN/issues/new?template=volunteer-vless-server.yml) and ticks the consent boxes.
2. The operator sends the `SEMKAVPN_ENTRY` object to the maintainer privately, with the issue number filled in.
3. The maintainer stores it in the Actions secret `SEMKAVPN_VLESS_REGISTRY_JSON` as `{"nodes":[ {...}, {...} ]}`.

Each hourly run checks every server with Xray, measures speed, publishes the working ones and drops the rest until they pass again. To remove a server, delete its entry from the secret.

## Docker Compose

`docker-compose.yml` runs the control plane and an optional local Xray service for development. The local Xray service is not a public VPN node and must not be presented as one. Do not expose it to users or use it for production payments.

## Persistent state and production boundary

Set `SEMKAVPN_VLESS_STATE_FILE=/app/.semkavpn/vless-pool.json` and `SEMKAVPN_VLESS_REGISTRY_FILE=/app/.semkavpn/vless-registry.json`, and mount the `semkavpn-data` volume at `/app/.semkavpn` for restart persistence. State and registry files are atomic, mode `0600`, and must not be committed. The registry enables the authenticated `/admin` page and approved own/volunteer server checks.

GitHub Pages can host the static frontend and subscription artifacts, but it cannot host the backend. No external backend deployment is performed by these templates. See [the production runbook](../docs/production.md) for health checks, monitoring, security boundaries, and remaining blockers.
