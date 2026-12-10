# Contributing

1. Open an issue describing the problem or proposed change.
2. Keep changes small and add tests for parser, state, and publication behavior.
3. Never add private credentials, personal information, or unreviewed sources.
4. New source adapters must use HTTPS, enforce time/size limits, and document redistribution considerations.
5. A probe must be read-only and use a fixed test URL. Do not add arbitrary user-controlled destinations.
6. Run `pytest` and `ruff check .` before opening a pull request.

A source being publicly reachable does not automatically grant permission to republish its contents. Contributors must document the source and its terms.