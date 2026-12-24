# API Conventions

## Base URL and response behavior

All HTTP routes are prefixed with `/api`. JSON is used for request and response bodies. DTO validation rejects unknown fields and transforms validated inputs. Timestamps are ISO-8601 strings.

## Authentication

- `POST /api/auth/register` — create an account.
- `POST /api/auth/login` — authenticate with email and password.
- `POST /api/auth/logout` — revoke all active access tokens for the authenticated account.
- Protected endpoints require `Authorization: Bearer <accessToken>`.
- Access tokens expire after 15 minutes and include a per-user token version. The API checks that version against the user record on every authenticated request; logout increments it and invalidates all previously issued tokens. Legacy tokens without a version are treated as version 0 until their natural expiry.
- Passwords are hashed with bcryptjs and are never returned by API responses. Passwords over 72 UTF-8 bytes are rejected to avoid bcrypt truncation collisions.
- Registration is limited to 10 attempts per client IP/hour and 5 per normalized email/hour.
- Login is limited to 40 attempts per client IP/15 minutes and 10 per normalized email/15 minutes.
- Rate-limit counters are atomic Redis operations. Authentication fails closed with 503 if Redis is unavailable. Configure `TRUSTED_PROXY_CIDRS` only with exact ingress/reverse-proxy IPs or CIDRs so client IP extraction cannot be spoofed by arbitrary forwarded headers.

Registration body:

```json
{ "email": "writer@example.com", "password": "at-least-8-characters", "displayName": "Writer" }
```

Login body:

```json
{ "email": "writer@example.com", "password": "at-least-8-characters" }
```

## Projects

All project routes require authentication. Ownership is enforced in the database query; clients cannot select or override `ownerId`.

- `GET /api/projects` — list the current user's non-deleted projects.
- `POST /api/projects` — create a project.
- `POST /api/projects/:projectId/duplicate` — create a complete independent copy of an owned project and its current chapters.
- `GET /api/projects/:projectId` — get one project and its chapter summaries.
- `GET /api/projects/:projectId/export` — download the complete project as a UTF-8 Markdown file, including ordered chapters and converted editor formatting.
- `PATCH /api/projects/:projectId` — update title, description, genre, or status.
- `DELETE /api/projects/:projectId` — soft-delete a project.

Create body:

```json
{ "title": "A New Story", "description": "Optional premise", "genre": "Fantasy" }
```

Project duplication accepts no client-supplied owner or content fields. The API locks and rechecks the source under the authenticated owner before copying its metadata and chapter content/order in one transaction. The copy starts as ACTIVE and each copied chapter starts at version 1 with a fresh history; historical snapshots and AI task records are intentionally not copied. A project belonging to another account or already soft-deleted is reported as not found. Export applies the same ownership and non-deleted-project checks as project reads.

Project deletion is soft deletion (`status = DELETED`).

## Chapters

All chapter routes require authentication and are nested under an owned, non-deleted project.

- `GET /api/projects/:projectId/chapters` — list chapter summaries.
- `POST /api/projects/:projectId/chapters` — create a chapter.
- `POST /api/projects/:projectId/chapters/:chapterId/reorder` — move a chapter one position up or down in the project.
- `GET /api/projects/:projectId/chapters/:chapterId` — fetch chapter content.
- `PATCH /api/projects/:projectId/chapters/:chapterId` — update chapter content with optimistic concurrency.
- `GET /api/projects/:projectId/chapters/:chapterId/versions` — list saved prior versions.
- `POST /api/projects/:projectId/chapters/:chapterId/versions/:version/restore` — restore a prior version while preserving the current content as a new history snapshot.

Concurrent chapter creation is serialized by locking the parent project row while allocating the next sort order. Chapter updates lock the same parent row, so a project soft-delete cannot race a chapter write. Chapter reordering uses the same project lock, verifies chapter ownership through the parent project, and swaps only adjacent chapter positions in one transaction; moving beyond either boundary is a no-op.

Update body requires the version the client last read:

```json
{ "expectedVersion": 1, "title": "Chapter One", "content": "The story begins..." }
```

A successful update increments the current chapter version and stores the previous title/content as a `ChapterVersion` snapshot in the same database transaction. If the supplied version is stale, the API returns 409 Conflict. This prevents silent overwrites when multiple tabs or clients edit the same chapter.

Chapter content is stored as Tiptap HTML. Word count strips markup and common HTML entities, then counts non-whitespace Unicode code points; it is a lightweight display metric, not a publishing/typography count.

Restoring a version requires `{ "expectedVersion": 3 }`. The API locks the owned project, checks the current version, snapshots the current chapter, restores the selected historical content, and increments the chapter version in one transaction. A stale expectedVersion returns 409.

## Model configurations

All model configuration routes require authentication. API keys are encrypted at rest using AES-256-GCM and are never returned by list/create/update responses.

- `GET /api/models` — list the current user's model configurations (no secrets).
- `POST /api/models` — create a model configuration.
- `PATCH /api/models/:id` — update a model configuration; omit `apiKey` to keep the existing key.
- `DELETE /api/models/:id` — delete a model configuration.

Create body:

```json
{ "name": "Primary model", "provider": "openai-compatible", "baseUrl": "https://api.example.com/v1", "model": "model-name", "apiKey": "secret-value", "isDefault": true }
```

Setting or changing a user's default model configuration is serialized by locking the owner row in the same transaction, preventing concurrent requests from leaving multiple default models. Set `MODEL_SECRET_ENCRYPTION_KEY` to a dedicated 32-byte base64 key. In production, model endpoints must use public HTTPS. The API resolves all DNS A/AAAA records on create/update, and the worker repeats public-IP validation immediately before provider requests. DNS checks do not eliminate DNS rebinding; enforce network egress restrictions independently. Local inference is intended to connect through the separately scoped Local Bridge, which is planned but not yet implemented.

## AI tasks

- `POST /api/ai-tasks` — enqueue a generation task.
- `GET /api/ai-tasks` — list the latest 50 tasks owned by the current user.
- `GET /api/ai-tasks/:id` — read one task and its output.
- `POST /api/ai-tasks/:id/cancel` — cancel a queued or running task when generation output has not yet been persisted.

Task body:

```json
{ "type": "CONTINUE", "prompt": "Continue this scene in the same voice.", "context": "The protagonist has just entered the station.", "projectId": "project-id", "modelConfigId": "optional-model-config-id" }
```

Supported types: `CONTINUE`, `EXPAND`, `REWRITE`, `POLISH`, `OUTLINE`, `CHARACTER`, and `WORLD_BUILD`. If no modelConfigId is supplied, the user's default model is used.

The API stores task input in PostgreSQL and writes only an opaque task ID to the Redis Stream `novel-studio:ai-tasks`. Enqueue is atomic and capped at 10,000 outstanding stream entries; when the queue is full, the API marks the newly created task FAILED and returns 503. Successfully processed stream entries are acknowledged and deleted atomically, while dead-letter entries are capped at 10,000. The worker authenticates with `AI_WORKER_SHARED_SECRET` and retrieves the task payload from `GET /api/internal/ai-tasks/:id/payload`; this internal endpoint is not a client API and requires the worker secret in `x-worker-secret`. The payload contains the prompt, context, and decrypted provider credential and must only travel over private, TLS-protected service networking in production.

The worker calls an OpenAI-compatible `/chat/completions` endpoint and reports RUNNING/COMPLETED/FAILED through `POST /api/internal/ai-tasks/:id/status`, also protected by `AI_WORKER_SHARED_SECRET`. It polls `GET /api/internal/ai-tasks/:id/status` while a provider request is running. If the user cancels the task, the worker cancels its in-flight HTTP request and acknowledges the queue entry. Cancellation is best-effort: a provider may already have received or processed the request before the cancellation reaches the worker, so provider-side charges may still occur. Once output is persisted to PostgreSQL, cancellation is rejected to avoid discarding a completed result.

Terminal task states cannot be overwritten by stale queue deliveries. Missing task records are acknowledged as stale queue entries; a missing task payload/model configuration is marked FAILED, while transient internal API errors remain pending for retry. The worker persists successful generation output to the task row while the task is still RUNNING, then sends the terminal completion callback. If that callback fails, a retry receives the stored output and completes without another provider call. The queue remains at-least-once; a crash after provider generation but before this result-journal write can still cause a repeated provider call.

## Health

- `GET /api/health/live` — liveness endpoint; confirms the API process is responding without depending on external services.
- `GET /api/health` — readiness endpoint; checks PostgreSQL and Redis and returns 503 if either dependency is unavailable. Responses expose only dependency status, never connection details or secrets.

## Error behavior

NestJS standard HTTP errors are returned. Validation errors use 400, unauthenticated requests use 401, missing or inaccessible resources use 404, duplicate email registration uses 409, rate-limit violations use 429, and unavailable authentication dependencies use 503.

## Worker deployment

The AI worker is in `apps/ai-worker`. Run it with `uvicorn novel_worker.main:app --app-dir src`. The Compose service builds `apps/ai-worker/Dockerfile`. The worker requires Redis, `API_INTERNAL_URL`, and `AI_WORKER_SHARED_SECRET`.

- Character-state endpoints are nested under a story-bible character entity; every operation verifies the entity type and project ownership, and any linked chapter must belong to that same project.

- `POST /api/internal/ai-tasks/:id/progress` is restricted to the worker shared secret; it accepts progress from 0–99 only while a task is running and cannot overwrite a higher persisted progress value.

- AI task list/detail responses may include `providerModel`, `promptTokens`, `completionTokens`, `totalTokens`, and `latencyMs`; fields remain null when a provider omits usage data. These are telemetry values, not a billing calculation.

- `POST /api/models/test-connection` performs a bounded `GET /models` request using the supplied temporary credentials. The endpoint does not persist the API key, does not follow redirects, pins the resolved address, and is subject to the same production public-HTTPS restrictions as saved model configurations.
