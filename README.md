# SemkaVPN

SemkaVPN is a mobile-first VPN control plane for WireGuard nodes, subscriptions, configuration delivery, health monitoring, payments, and automatic server rotation.

## Current status

The project currently includes:

- A responsive SemkaVPN dashboard optimized for iPhone-sized screens.
- Honest infrastructure states: no fake VPN nodes, fake connections, fake subscriptions, or fake payment confirmations.
- A pure Server Rotation Engine with 60-minute UTC scheduling, health filtering, previous-node exclusion, load/latency scoring, failover, sole-node hold behavior, and duplicate-event protection.
- Automated tests for the rotation engine and TON address validation.
- The supplied public TON wallet address and a separate payment QR code.
- A route manifest and `/api/health` readiness endpoint.

The following still require external infrastructure before production use: real WireGuard nodes, a control adapter for peer management, a compatible client-side reconnect strategy, subscription/payment rules, and a TON transaction indexer/API.

## Stack

React + TypeScript + Vite, Express + tRPC, Drizzle ORM + managed MySQL, Tailwind CSS, Lucide, and Vitest.

## Local development

```bash
pnpm install
pnpm check
pnpm test
pnpm build
pnpm dev
```

The development server listens on port 3000 by default.

## Environment

Copy `.env.example` into the deployment secret/config store. `PAYMENT_WALLET_ADDRESS` is a public destination and must never be replaced by a seed phrase or private key.

The configured address is:

`UQCS0hP75N7YMTd91tXhPATDMObzFqx0Dz-TBLAEi0iC4KSx`

It is a checksum-valid, mainnet, non-bounceable TON user-friendly address (UQ format). Network/currency remain configuration values, and incoming payments are not marked as confirmed until a real verifier is configured.

## Rotation model

A rotation request reads the active healthy node pool, excludes the previous node where alternatives exist, scores latency and load, and chooses a candidate. If the current node fails, a failover can run immediately. If only the current node is healthy, the engine holds rather than pretending to rotate. Persist the selected node and event id in the database transactionally so retries are idempotent and restart-safe.

A regular WireGuard profile cannot switch its own endpoint. Production rotation therefore needs a supported client component or a controlled configuration refresh/reconnect workflow; the dashboard does not claim this is complete before that component exists.

## Adding real nodes

Provide operator-managed Linux hosts with WireGuard, public endpoint information, health-check access, and a secure control credential. Store credentials only in managed secrets. Do not put private VPN keys in Git or the browser bundle.

## Payment QR vs VPN QR

The payment page uses a TON transfer URI and the configured public wallet address. A future WireGuard configuration QR must be generated from a peer configuration separately; these two QR codes must never be interchangeable.

## Verification

```bash
pnpm check
pnpm test
pnpm build
curl http://localhost:3000/api/health
curl http://localhost:3000/manus-routes.json
```
