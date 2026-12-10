# Security Policy

## Reporting a vulnerability

Do not publish exploitable details in a public issue. Contact the repository owner privately through GitHub's security advisory feature, if enabled.

## Project safety boundaries

- Source URLs must use HTTPS and resolve to public addresses.
- Download size and request time are bounded.
- Source content is treated as untrusted data; it is parsed, never executed.
- Probe requests use a fixed, non-sensitive HTTPS endpoint and carry no user credentials.
- Local, loopback, private, link-local, and reserved IP destinations are rejected where they can be resolved before a request.
- Do not store private keys, user credentials, or personal data in this repository.
- Only add node feeds you operate or are explicitly authorized to monitor and republish.
- A successful connectivity probe does not establish that a node operator is trustworthy. Operators may observe connection metadata and traffic that is not protected by end-to-end encryption.