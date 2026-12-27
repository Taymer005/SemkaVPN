# Own and volunteer VLESS node onboarding

SemkaVPN can publish an own or volunteer-provided VLESS node after the operator has explicitly authorized public end-user access, configuration redistribution, and active health checks. A public address, a working VLESS URI, or a claim that a server is "free" is not sufficient proof.

## What must be authorized

Before registering a node, the operator must confirm all of the following:

- They own/control the server or are authorized to grant access on the owner's behalf.
- They permit SemkaVPN to distribute the VLESS connection configuration to public subscribers.
- They permit SemkaVPN users to connect to the server as an end-user service.
- They separately permit automated/manual active Xray HTTPS health checks.
- They provide public HTTPS evidence URLs for the redistribution right, public-access right, and active-check right.

A public SemkaVPN subscription exposes its VLESS credentials to every subscriber. Do not register a personal/private node or a node whose operator has not agreed to public distribution.

## Volunteer server contributions

Operators who want to contribute a node can open the [Volunteer VLESS server form](../.github/ISSUE_TEMPLATE/volunteer-vless-server.yml). The public form collects the operator's authority, consent scope, region, general connection type, evidence URLs, and capacity limits. It deliberately does not collect hostnames, IP addresses, VLESS URIs, UUIDs, Reality keys, or private subscription links. A maintainer reviews the public evidence first; accepted operators receive a private onboarding path for the credentials. Submitting the form does not automatically add or publish a server.

## Register through the protected admin page

1. Run the backend with **SEMKAVPN_VLESS_REGISTRY_FILE** configured on a persistent volume.
2. Sign in with an account that has the site's admin role and open **/admin**.
3. Enter the endpoint, port, UUID, transport, security, and the required TLS/REALITY settings.
4. Add the separate HTTPS evidence URLs and attribution.
5. Enable **Allow automatic and manual active checks** only when the operator explicitly authorized those probes and an **activeCheckEvidenceUrl** is provided.
6. Register the server. This step performs offline format validation only; it does not mark the node as working.
7. Select **Check now**. Only a successful GeoIP check and a real Xray-to-HTTPS probe can mark the node verified and eligible for publication.

The admin list and public status do not reveal UUIDs or Reality secrets. Do not paste raw VLESS URIs, UUIDs, private keys, or full subscription contents into GitHub issues, chat, logs, or commits.

## GitHub Pages-only publishing

The repository can publish a static dashboard and subscription without running a permanent backend. After the PR is merged and GitHub Pages is enabled with **Settings → Pages → GitHub Actions**, configure these optional repository Actions secrets:

- **SEMKAVPN_VLESS_SOURCES_JSON** — approved HTTPS feeds, each with separate feed-redistribution, server-operator public-access, and active-check consent evidence.
- **SEMKAVPN_VLESS_REGISTRY_JSON** — the JSON contents of the approved registry state file, for own/volunteer servers.

The Pages workflow copies the registry secret to a runner-temporary file with mode 0600, performs the authorized checks, builds the fastest-first public subscription, validates the static output, and deletes the temporary registry file. The registry JSON itself is not copied into the public Pages artifact. Only nodes that pass checks are emitted into the public subscription.

**Important:** the VLESS credentials in the resulting public subscription are public to anyone who can reach the Pages URL. The workflow does not write check history back into the Actions secret. Each scheduled run rechecks the supplied registry records; persistent check history and admin management require the backend with a persistent volume.

The Pages workflow runs on a schedule, but GitHub may delay scheduled jobs. It is not a guaranteed exact-minute timer. A workflow run can also be started manually from the Actions tab.

## HAPP and rotation

The static subscription is published at **/sub/auto.txt** under the GitHub Pages site. The backend endpoint, when deployed, is **/sub/auto**. Each non-empty HAPP-compatible subscription starts with **#profile-update-interval: 1**, asking HAPP to schedule an hourly refresh, followed by verified VLESS entries sorted by measured Xray HTTPS latency. HAPP notes that background scheduling may be delayed by the system and a missed task is retried on the next app launch. The fastest entry is also returned by **/api/vless/auto** in backend mode and **api/vless/auto.json** in static mode.

HAPP or another compatible client must refresh its subscription to receive the updated pool. A subscription server cannot force an already active third-party client connection to disconnect or change servers. Client refresh/reconnect behavior depends on the client settings.

## Revocation

For a backend registry, delete the server through **/admin**; the active pool removes it immediately. For Pages-only publishing, remove the record from **SEMKAVPN_VLESS_REGISTRY_JSON** and start the workflow again. A previously downloaded subscription may remain cached in a client until its next update. Never promise that a public configuration already copied by a subscriber can be remotely erased.

## Trust and current state

Volunteer servers are controlled by their operators, not by SemkaVPN. Do not use unknown third-party nodes for sensitive accounts or traffic. As of the current operational audit, no approved own/volunteer node is registered and the public pool is empty. Do not announce a working VPN until a real HAPP import and a later subscription refresh have succeeded.
