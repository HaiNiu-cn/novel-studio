# Security

## Secrets and configuration

- Never commit `.env`, API keys, model credentials, access tokens, private keys, or user manuscripts.
- Use `.env.example` for variable names and non-secret placeholders only.
- Production startup fails closed unless JWT and worker secrets are at least 32 bytes, the AES-256-GCM key is valid base64 encoding of exactly 32 bytes, database and Redis URLs use supported schemes, and WEB_ORIGIN contains explicit HTTPS origins without wildcards or paths.
- Configure a unique, high-entropy `JWT_ACCESS_SECRET` in every deployed environment. The development fallback must never be used in production.
- Use unique database and object-storage credentials outside local development.
- Terminate TLS at a trusted ingress or reverse proxy.
- If the API is behind a reverse proxy, set `TRUSTED_PROXY_CIDRS` to the exact trusted proxy IPs/CIDRs. Never trust arbitrary forwarded headers or broad untrusted networks.

## Authentication and authorization

- Passwords are hashed with bcrypt; never store or log plaintext passwords.
- Access tokens are short-lived JWTs. Refresh-token rotation, account recovery, and session revocation remain required before public production launch.
- Registration and login use Redis-backed rate limits: registration is limited by client IP and normalized email identity; login is limited by client IP and normalized email identity. The counters are atomic and expire automatically.
- Authentication rate limiting fails closed when Redis is unavailable. Redis must therefore be monitored and provisioned as a critical dependency.
- Every project query is scoped by the authenticated user's ID. Never trust an owner ID supplied by the client.
- Return not-found for both missing and non-owned project identifiers to avoid disclosing resource existence.

## Manuscript and local bridge boundaries

- Manuscript content is not uploaded by default. Cloud persistence, synchronization, and export behavior must be explicit and visible to the user.
- The bridge initiates an outbound authenticated connection to the cloud.
- The bridge exposes a narrow inference capability only; never accept arbitrary shell commands, arbitrary URL fetches, or arbitrary filesystem paths.
- Installing or connecting a local model bridge does not grant it access to local manuscript files.

## Operational controls before public launch

- Add refresh-token/session revocation and account recovery.
- Add audit events for sensitive account, project, model, and bridge actions.
- Validate upload type, size, ownership, and storage access policy.
- Redact authorization headers, passwords, prompts, and manuscript content from logs.
- Run dependency scanning, secret scanning, and security tests in CI.

## AI provider credentials and task execution

- User model API keys are encrypted at rest with AES-256-GCM using a dedicated 32-byte `MODEL_SECRET_ENCRYPTION_KEY`; keep this key in a secret manager and back it up separately from the database.
- Model configuration responses never return API keys. Rotate a provider key by submitting a replacement key.
- Queue messages contain only an opaque task ID. The worker retrieves manuscript context and provider credentials from the authenticated internal API rather than storing them in Redis Streams.
- In production, model endpoints must use public HTTPS. The API validates all DNS A/AAAA answers when a model URL is created or updated, and the Worker repeats the check immediately before making a provider request. Any private, loopback, link-local, reserved, multicast, documentation, or otherwise non-global answer is rejected. Local model access must go through the explicitly authorized Local Bridge rather than arbitrary cloud-side requests to private network addresses.
- The internal worker API uses a separate high-entropy `AI_WORKER_SHARED_SECRET`; protect API-to-worker traffic with private networking and TLS, and rotate the secret after suspected compromise. Worker HTTP clients ignore ambient proxy environment variables so provider traffic cannot silently bypass the worker's DNS/IP checks through an injected HTTP proxy.
- Do not log prompt bodies, manuscript context, provider keys, authorization headers, or raw provider error bodies.
- Apply per-user quotas, task cancellation, retry/dead-letter handling, and provider spend limits before public multi-tenant launch.
- Application-level hostname checks do not fully prevent DNS rebinding. Enforce outbound network policies that block loopback, private, link-local, multicast, reserved, and cloud metadata destinations.
