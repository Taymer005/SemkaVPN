# Contributing to SemkaVPN

## Proposing a VLESS source

Use the [authorized VLESS feed proposal form](.github/ISSUE_TEMPLATE/authorized-vless-feed.yml). Include the public HTTPS feed URL, the feed owner's redistribution policy, the server operators' public-access policy, and the requested attribution.

Two independent permissions are required:

1. The feed owner permits automated retrieval and redistribution of the feed data.
2. The operators of the actual servers permit public end-user connections to those servers.

A repository code license, a public URL, or a server responding to probes is not proof of either permission. Maintainers review the evidence before a source can be configured. A public issue is not an approval and does not automatically enable a feed.

**Never post raw VLESS links, UUIDs, private keys, passwords, full subscription contents, or personal contact details in issues or pull requests.** Do not propose private or personal nodes. Approved feed definitions belong in the repository's deployment secret `SEMKAVPN_VLESS_SOURCES_JSON`, not in committed files. Approved own and volunteer servers are registered through the authenticated `/admin` page into the persistent `SEMKAVPN_VLESS_REGISTRY_FILE`; issues and pull requests must not contain their credentials.

A passing Xray probe establishes that a node was reachable during the check; it does not establish that the node operator is trustworthy or that the service is suitable for sensitive traffic.
