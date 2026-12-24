# Security

## Secrets and configuration

- Never commit `.env`, API keys, model credentials, access tokens, private keys, or user manuscripts.
- Use `.env.example` for variable names and non-secret placeholders only.
- Production startup fails closed unless JWT and worker secrets are at least 32 bytes, the AES-256-GCM key is valid base64 encoding of exactly 32 bytes, database and Redis URLs use supported schemes, and WEB_ORIGIN contains explicit HTTPS origins without wildcards or paths.
- Configure a unique, high-entropy `JWT_ACCESS_SECRET` in every deployed environment. The development fallback must never be used in production.
- Use unique database and object-storage credentials outside local development.
- Terminate TLS at a trusted ingress or reverse proxy.

## Authentication and authorization

- Passwords are hashed with bcrypt; registration and login reject passwords whose UTF-8 representation exceeds bcrypt's 72-byte input limit.
- Access tokens are short-lived JWTs with a per-user token version. The authenticated API checks this version against the database, and `POST /api/auth/logout` increments it to revoke all outstanding access tokens for that account.
- Tokens issued before token-version support are treated as version 0 during their remaining 15-minute lifetime; the first logout increments the version and invalidates them.
- Refresh-token rotation, account recovery, and email verification remain required before public production launch.
- Every project query is scoped by the authenticated user's ID. Never trust an owner ID supplied by the client.
- Return not-found for both missing and non-owned project identifiers to avoid disclosing resource existence.

## Manuscript and local bridge boundaries

- Manuscript content is not uploaded by default. Cloud persistence, synchronization, and export behavior must be explicit and visible to the user.
- The bridge initiates an outbound authenticated connection to the cloud.
- The bridge exposes a narrow inference capability only; never accept arbitrary shell commands, arbitrary URL fetches, or arbitrary filesystem paths.
- Installing or connecting a local model bridge does not grant it access to local manuscript files.

## Operational controls before public launch

- Add account recovery and email verification.
- Add audit events for sensitive account, project, model, and bridge actions.
- Validate upload type, size, ownership, and storage access policy.
- Redact authorization headers, passwords, prompts, and manuscript content from logs.
- Run dependency scanning, secret scanning, and security tests in CI.

## AI provider credentials and task execution

- User model API keys are encrypted at rest with AES-256-GCM using a dedicated 32-byte `MODEL_SECRET_ENCRYPTION_KEY`; keep this key in a secret manager and back it up separately from the database.
- Model configuration responses never return API keys. Rotate a provider key by submitting a replacement key.
- Redis task messages contain only opaque task IDs. The worker retrieves prompt context and decrypted provider credentials from the API over an authenticated internal endpoint; neither is written to the queue.
- Production model endpoints must use public HTTPS. The worker resolves all A/AAAA results, rejects any non-global address, then pins the TCP destination to a validated IP while preserving the original Host header and TLS SNI. Redirects are disabled to prevent a provider from redirecting requests to an untrusted destination.
- Application-level validation is not a substitute for network egress policy. Production worker networks must block loopback, private, link-local, multicast, reserved, and cloud metadata destinations even if DNS changes or an unexpected client path is introduced.
- Local model access must go through the explicitly authorized Local Bridge rather than arbitrary cloud-side requests to private network addresses.
- The worker callback is protected by a separate high-entropy `AI_WORKER_SHARED_SECRET`. Rotate it if a worker host or environment is compromised.
- Do not log prompt bodies, manuscript context, provider keys, authorization headers, or raw provider error bodies.
- Apply per-user quotas, task cancellation, retry/dead-letter handling, and provider spend limits before public multi-tenant launch.


## Security alert delivery

- Failed password logins are written as structured security events; repeated attempts trigger a webhook alert when the configured rate-limit threshold is crossed. Refresh-token reuse also triggers an alert.
- Configure the optional `SECURITY_ALERT_WEBHOOK_URL` with an HTTPS endpoint to forward events to an operations alert receiver. Without it, events remain in structured application logs.
- Alert payloads include an event name, timestamp, source IP when available, and a short one-way email fingerprint; they do not include passwords, access tokens, or raw email addresses.
- Webhook delivery has a five-second timeout and does not block authentication responses. Monitor application logs for delivery failures.
