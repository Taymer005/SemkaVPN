# Upstream policy

No third-party proxy feed is enabled in the live SemkaVPN deployment.

Historical attribution records and license copies remain in this repository because earlier development revisions referenced public feed repositories. They are **not active sources**, are not fetched by the current workflow, and do not imply that individual server operators endorsed SemkaVPN.

Do not re-enable a third-party source solely because its repository is public or carries an MIT license. Repository software licensing does not automatically grant permission from every independent server operator to test, redistribute, or operate their proxy endpoint.

The live configuration is intentionally empty:

- `config/sources.yaml`: `sources: []`
- The Actions workflow does not pass a private source-list secret.
- If no sources exist, the pipeline clears old subscription entries and reports `setup_required`.

SemkaVPN does not own or operate any third-party server. A successful network probe is not a security, privacy, or anonymity audit. Treat unknown proxy operators as untrusted.
