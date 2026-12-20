# SemkaVPN requirements

## Product scope

SemkaVPN is a VPN control platform for WireGuard nodes, subscriptions, configuration delivery, server health, and user/admin dashboards. It must never claim that a tunnel, payment, wallet, or server rotation is live unless the required external infrastructure confirms it.

## Truthfulness constraints

- No invented VPN server IPs, wallet addresses, tariffs, transactions, private keys, or seed phrases.
- When real nodes or wallet data are absent, show an explicit not-configured state and provide the exact environment setting required.
- Payment status is pending/manual until a real confirmation source is configured.
- The supplied public payment destination is `UQCS0hP75N7YMTd91tXhPATDMObzFqx0Dz-TBLAEi0iC4KSx`, a TON user-friendly UQ-format address. Network/currency labeling must remain configurable and transaction confirmation is still disabled until a TON verifier is connected.
- A WireGuard profile cannot rotate itself; automatic rotation requires a compatible client/control component capable of applying a new configuration and reconnecting.

## User experience

- Mobile-first interface optimized for iPhone.
- Primary areas: overview, connections, servers, payments, profile, and admin.
- Show current VPN status, subscription state, active server, next rotation, node availability, and configuration/QR actions.
- Keep payment QR and VPN configuration QR as separate concepts.

## Control plane

- Persist users, subscriptions, nodes, peer/configuration issuance, rotation events, health checks, and payment records in the database.
- Server rotation defaults to 60 minutes UTC, excludes the previous node when alternatives exist, skips unhealthy nodes, supports early failover, and is idempotent under concurrent execution.
- The rotation engine must be testable independently of real nodes.
- Node records require operator-provided connection details; adding a node must not require rewriting application code.

## Delivery stages

1. Working product shell and honest infrastructure states.
2. Database-backed control-plane modules and tests.
3. Real WireGuard node adapter and health monitoring after operator credentials/nodes are supplied.
4. Real payment confirmation integration after network/currency and wallet are supplied.
5. Compatible client-side reconnection/rotation delivery after the supported client strategy is chosen.
