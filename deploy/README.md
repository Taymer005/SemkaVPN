# SemkaVPN deployment

This directory contains deployment templates only. It does not create a VPS, domain, certificate, UUID, or production node by itself.

## Control plane

Build and run the application with the root `Dockerfile`. Supply managed environment values from `.env.example`. The image runs as the unprivileged `node` user, exposes a loopback healthcheck, and can run without nodes while correctly reporting that VLESS configuration is unavailable. Set `SEMKAVPN_CORS_ORIGIN` only when a separate HTTPS frontend origin needs access to the public VLESS API.

## VLESS node

A production node must run a VLESS-compatible server such as Xray on an operator-owned Linux VPS. Use `scripts/install-xray-node.sh` on a fresh Ubuntu host after reviewing it. It fails closed unless `XRAY_UUID`, `XRAY_DOMAIN`, and `XRAY_PORT` are provided. The generated example uses VLESS over WebSocket with TLS and is a starting template; production certificates and firewall policy must be configured by the operator.

The control plane should register the node only after an external health check confirms the endpoint and an import test succeeds in the target clients.

## Docker Compose

`docker-compose.yml` runs the control plane and an optional local Xray service for development. The local Xray service is not a public VPN node and must not be presented as one. Do not expose it to users or use it for production payments.

## Persistent state and production boundary

Set `SEMKAVPN_VLESS_STATE_FILE=/app/.semkavpn/vless-pool.json` and `SEMKAVPN_VLESS_REGISTRY_FILE=/app/.semkavpn/vless-registry.json`, and mount the `semkavpn-data` volume at `/app/.semkavpn` for restart persistence. State and registry files are atomic, mode `0600`, and must not be committed. The registry enables the authenticated `/admin` page and approved own/volunteer server checks.

GitHub Pages can host the static frontend and subscription artifacts, but it cannot host the backend. No external backend deployment is performed by these templates. See [the production runbook](../docs/production.md) for health checks, monitoring, security boundaries, and remaining blockers.
