# SemkaVPN deployment

This directory contains deployment templates only. It does not create a VPS, domain, certificate, UUID, or production node by itself.

## Control plane

Build and run the application with the root `Dockerfile`. Supply managed environment values from `.env.example`. The application can run without nodes, but it will correctly report that VLESS configuration is unavailable.

## VLESS node

A production node must run a VLESS-compatible server such as Xray on an operator-owned Linux VPS. Use `scripts/install-xray-node.sh` on a fresh Ubuntu host after reviewing it. It fails closed unless `XRAY_UUID`, `XRAY_DOMAIN`, and `XRAY_PORT` are provided. The generated example uses VLESS over WebSocket with TLS and is a starting template; production certificates and firewall policy must be configured by the operator.

The control plane should register the node only after an external health check confirms the endpoint and an import test succeeds in the target clients.

## Docker Compose

`docker-compose.yml` runs the control plane and an optional local Xray service for development. The local Xray service is not a public VPN node and must not be presented as one. Do not expose it to users or use it for production payments.
