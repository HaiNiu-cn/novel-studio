# API Conventions

## General

- Base path: `/api/v1`.
- REST resources use plural nouns and JSON.
- Publish an OpenAPI specification from the NestJS API.
- Use DTO validation at every external boundary.
- Use cursor pagination for potentially large collections.
- Return UTC ISO-8601 timestamps.
- Include `request_id` in responses and structured logs.

## Response and errors

Successful resource responses return a stable data envelope. Errors use a consistent shape with `code`, `message`, `request_id`, and optional field-level `details`. Do not expose stack traces, provider secrets, or internal prompts.

Common status codes: 400 invalid input, 401 unauthenticated, 403 unauthorized, 404 missing resource, 409 concurrency conflict, 422 semantic validation failure, 429 quota/rate limit, and 500 unexpected server error.

## Authentication

Use short-lived access tokens and rotating refresh tokens. Store refresh-token hashes, support revocation, and protect cookie-based sessions against CSRF where applicable. Never place secrets in URLs.

## Initial endpoint groups

- Auth: register, login, logout, refresh, current user.
- Projects: list, create, read, update, archive, delete.
- Chapters: list, create, read, update, reorder, delete, versions, restore.
- Outlines: CRUD and reorder outline nodes.
- Story data: entities, memories, and foreshadows.
- AI tasks: create, read, list, stream events, cancel, retry, inspect steps/results.
- Models: providers, configurations, connection test, available models, routing policy.
- Bridge: device registration, list, revoke, health test, local model capabilities.
- Exports: create export, inspect status, download artifact.

## AI task lifecycle

Canonical states:

`pending`, `queued`, `running`, `waiting_for_bridge`, `completed`, `failed`, `cancelled`, `retrying`.

Task creation must be idempotent when an idempotency key is supplied. Progress events should be append-only and include task ID, event type, sequence, timestamp, and safe payload. The browser consumes events through SSE. Cancellation is cooperative and must be reflected in final task state.

## Chapter concurrency

Chapter updates must include `expected_version`. If it does not match the current version, return 409 with the current version identifier. Never silently overwrite a newer edit.
