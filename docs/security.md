# Security and Privacy

## Secrets

- Commit only `.env.example` with non-secret placeholders.
- Ignore all real `.env*` files except explicitly approved templates.
- Store API keys and provider credentials in a secret manager or encrypted credential store.
- Never return credentials to the browser after creation.
- Redact authorization headers, tokens, keys, and sensitive provider payloads from logs.

## Local Bridge security

- The bridge establishes an outbound TLS WebSocket connection to the cloud.
- Pair devices using short-lived, single-use enrollment codes.
- Bind each bridge identity to a user and allow immediate revocation.
- Authenticate and authorize every message; use replay protection and sequence/request IDs.
- Expose only explicit model discovery and inference operations.
- Reject arbitrary shell execution, arbitrary URL fetching, path-based file operations, and plugin loading from untrusted sources.
- Apply request size limits, timeouts, concurrency limits, and model allowlists.
- Do not assume that a connected bridge may read or upload local manuscript files.

## Content privacy

- Do not upload local manuscript content unless the user explicitly requests cloud storage, synchronization, or a cloud inference operation requiring the content.
- Clearly disclose which model endpoint receives prompt and context data.
- Provide user-visible controls for export, deletion, and connected-device revocation.
- Avoid retaining prompts and generated content in operational logs. Use metadata and redacted diagnostics by default.

## Application security

- Enforce authorization at the resource level, not only in the UI.
- Validate and normalize all external input.
- Apply rate limits and quotas to authentication, generation, and export endpoints.
- Use CSRF protection for cookie-authenticated mutations and secure cookie attributes.
- Restrict CORS, set security headers, and use TLS in production.
- Scan dependencies and containers; pin production dependencies and review license obligations.
- Back up databases and test restore procedures.

## Repository hygiene

Do not commit credentials, private keys, user manuscripts, database dumps, logs, or local model files. Rotate any secret that is accidentally committed; deleting it from the latest commit is not sufficient.
