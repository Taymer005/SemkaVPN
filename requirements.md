# SemkaVPN requirements

## Product scope

SemkaVPN is a VLESS-only VPN control platform with personalized configuration links, client subscriptions, server health, 60-minute rotation, payments, and user/admin dashboards. WireGuard, OpenVPN, Shadowsocks, Hysteria2, VMess, Trojan, and other protocols are explicitly out of scope.

## VLESS requirements

- Every user receives a unique personalized `vless://` link only after a real compatible node and credentials are available.
- Users can copy the link, open an import action, copy configuration, and obtain a QR code containing the actual VLESS URI—not the project website.
- Provide a subscription URL whose generated server list updates when healthy nodes or user credentials change.
- Links must be importable by compatible VLESS clients such as v2rayNG, v2rayN, Hiddify, NekoBox, and other clients that support the selected VLESS transport.
- Validate URI fields, transport/security parameters, node health, and compatibility before marking a configuration ready.
- Never issue invented endpoints, UUIDs, domains, TLS/Reality keys, certificates, or working-status claims.

## Truthfulness constraints

- When VPS, domain, TLS/Reality parameters, or credentials are absent, show an explicit not-configured state and disable claims of readiness.
- Payment status is pending/manual until a real TON confirmation source is configured.
- The supplied public payment destination is `UQCS0hP75N7YMTd91tXhPATDMObzFqx0Dz-TBLAEi0iC4KSx`, a TON user-friendly UQ-format address.
- Never accept or store seed phrases, private wallet keys, or private server keys in the browser or repository.

## User experience

- Mobile-first interface optimized for iPhone.
- Primary areas: overview, connections, servers, payments, profile, and admin.
- Show current VLESS connection state, subscription state, active server, next rotation, node availability, and configuration actions.
- Keep payment QR and VLESS configuration QR as separate concepts.

## Control plane

- Persist users, subscriptions, VLESS nodes, per-user credentials, issued links, subscription versions, rotation events, health checks, payments, and audit events.
- Rotation defaults to 60 minutes UTC, excludes the previous server when alternatives exist, skips unhealthy servers, supports early failover, updates subscription output, and is idempotent under concurrent execution.
- The rotation engine, VLESS URI builder, and 60-minute background scheduler must be independently tested.
- Node records require operator-provided VLESS endpoint, transport, and security settings; adding a node must not require rewriting application code.

## Required external infrastructure

A background scheduler must run without a browser and execute the rotation workflow every 60 minutes. Infrastructure provisioning must use provider adapters with cost estimates, API quotas, monthly budget caps, maximum node count, and fail-closed behavior when pricing or credentials are missing. Production requires real VPS nodes running a VLESS-compatible server such as Xray, plus operator-provided endpoint/domain, port, UUID issuance strategy, transport, TLS/Reality configuration, health-check access, and subscription hosting. Until supplied, no VLESS link is presented as working.
