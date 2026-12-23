# Security

## Secrets and configuration

- Never commit `.env`, API keys, model credentials, access tokens, private keys, or user manuscripts.
- Use `.env.example` for variable names and non-secret placeholders only.
- Set a unique, high-entropy `JWT_ACCESS_SECRET` in every deployed environment. The development fallback must never be used in production.
- Use unique database and object-storage credentials outside local development.
- Terminate TLS at a trusted ingress or reverse proxy.

## Authentication and authorization

- Passwords are hashed with bcrypt; never store or log plaintext passwords.
- Access tokens are short-lived JWTs. Refresh-token rotation, account recovery, email verification, and rate limiting remain required before public production launch.
- Every project query is scoped by the authenticated user's ID. Never trust an owner ID supplied by the client.
- Return not-found for both missing and non-owned project identifiers to avoid disclosing resource existence.

## Manuscript and local bridge boundaries

- Manuscript content is not uploaded by default. Cloud persistence, synchronization, and export behavior must be explicit and visible to the user.
- The bridge initiates an outbound authenticated connection to the cloud.
- The bridge exposes a narrow inference capability only; never accept arbitrary shell commands, arbitrary URL fetches, or arbitrary filesystem paths.
- Installing or connecting a local model bridge does not grant it access to local manuscript files.

## Operational controls before public launch

- Add login and registration rate limits and abuse monitoring.
- Add refresh-token/session revocation and account recovery.
- Add audit events for sensitive account, project, model, and bridge actions.
- Validate upload type, size, ownership, and storage access policy.
- Redact authorization headers, passwords, prompts, and manuscript content from logs.
- Run dependency scanning, secret scanning, and security tests in CI.
