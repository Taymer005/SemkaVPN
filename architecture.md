# SemkaVPN architecture and design

## Architecture

- **Frontend:** React 19, TypeScript, Wouter, Tailwind CSS, Lucide icons.
- **Backend:** Express + tRPC with Manus authentication and protected procedures.
- **Data:** Drizzle ORM over managed MySQL. Core entities will include VPN nodes, subscriptions, peers/configurations, rotation events, health checks, payments, and audit events.
- **Control plane:** Node adapters isolate VLESS/Xray control operations from the API. A UTC rotation worker uses transactional/idempotent state transitions and advisory locking where available.
- **Deployment:** WebDev container for the web/control plane. VPN tunnels themselves run on operator-provided Linux nodes with VLESS-compatible servers such as Xray; they are not placed on Cloudflare Workers or invented in the UI.
- **Secrets:** Environment/managed secret storage only. `PAYMENT_WALLET_ADDRESS` is public configuration; private keys and seeds are never accepted.

## Current implementation boundary

The first slice delivers the production-shaped UI, honest empty infrastructure states, route manifest, health endpoint from the starter, and configuration requirements. It does not pretend that external VLESS nodes, wallet, payment indexer, or client-side reconnection exist before they are configured.

## Design direction

Three candidate directions were considered:

1. **Night Signal / 0.06:** dark hacker terminal with neon green.
2. **Tactile Utility / 0.08:** warm paper-like cards and editorial typography.
3. **Quiet Orbit / 0.86:** dark navy operations console with electric mint signal accents and soft orbital geometry.

### Chosen movement: Quiet Orbit

**Core principles:** calm control, visible truth, low cognitive load, and tactile actions. The interface should feel like a reliable instrument rather than a generic VPN landing page.

**Color philosophy:** ink navy grounds the product in privacy and focus; mint is reserved for verified/healthy signals; amber indicates configuration required; red is only for failure. Surfaces use blue-black layering instead of flat white admin panels.

**Layout paradigm:** a left rail on desktop and a compact bottom navigation on mobile, with an asymmetric status hero and stacked operational cards. The most important state is visible without scrolling.

**Signature elements:** a concentric signal mark, thin orbital rings behind key status cards, and “signal” labels that pair a concise status with a small monospace timestamp.

**Interaction philosophy:** every action explains its consequence. Unavailable infrastructure is never represented as a fake clickable success path.

**Animation:** gentle 200–350ms entrance and hover transitions; no perpetual motion except a restrained status pulse for verified live states.

**Typography:** Geist/system sans for readable UI, with a compact monospace face for node IDs, timestamps, and technical values.

**Brand essence:** a transparent VPN control layer for people who want secure connectivity without hidden infrastructure assumptions. Personality: precise, calm, candid.

**Brand voice:** short, operational, and honest. Example lines: “Your connection, under control.” “No nodes connected yet — add the first real endpoint to begin.”

**Wordmark & logo:** “Semka” in a compact geometric wordmark paired with a three-orbit seed mark; the mark is used as a small circular signal badge in navigation and status cards.

**Signature brand color:** signal mint `#69F0C5`, used sparingly against `#07111F` ink navy.
