# API Conventions

## Base URL and response behavior

All HTTP routes are prefixed with `/api`. JSON is used for request and response bodies. DTO validation rejects unknown fields and transforms validated inputs. Timestamps are ISO-8601 strings.

## Authentication

- `POST /api/auth/register` — create an account.
- `POST /api/auth/login` — authenticate with email and password.
- Protected endpoints require `Authorization: Bearer <accessToken>`.
- Access tokens currently expire after 15 minutes. A refresh-token/session rotation flow is not part of this slice yet; clients must sign in again after expiry.
- Passwords are hashed with bcryptjs and are never returned by API responses.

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
- `GET /api/projects/:projectId` — get one project and its chapter summaries.
- `PATCH /api/projects/:projectId` — update title, description, genre, or status.
- `DELETE /api/projects/:projectId` — soft-delete a project.

Create body:
```json
{ "title": "A New Story", "description": "Optional premise", "genre": "Fantasy" }
```

Project deletion is soft deletion (`status = DELETED`). A project belonging to another account is reported as not found.

## Health

- `GET /api/health` — liveness endpoint; does not expose secrets or infrastructure details.

## Error behavior

NestJS standard HTTP errors are returned. Validation errors use 400, unauthenticated requests use 401, missing or inaccessible resources use 404, and duplicate email registration uses 409.


## Chapters

All chapter routes require authentication and are nested under an owned project.

- `GET /api/projects/:projectId/chapters` — list chapter summaries.
- `POST /api/projects/:projectId/chapters` — create a chapter.
- `GET /api/projects/:projectId/chapters/:chapterId` — fetch chapter content.
- `PATCH /api/projects/:projectId/chapters/:chapterId` — update chapter content with optimistic concurrency.
- `GET /api/projects/:projectId/chapters/:chapterId/versions` — list saved prior versions.

Update body requires the version the client last read:
```json
{ "expectedVersion": 1, "title": "Chapter One", "content": "The story begins..." }
```

A successful update increments the current chapter version and stores the previous title/content as a `ChapterVersion` snapshot in the same database transaction. If the supplied version is stale, the API returns 409 Conflict with the current version. This prevents silent overwrites when multiple tabs or clients edit the same chapter.

Word count is currently a count of non-whitespace Unicode code points; it is a lightweight display metric, not a publishing/typography count.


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

Set `MODEL_SECRET_ENCRYPTION_KEY` to a dedicated 32-byte base64 key. In production, model endpoints must use public HTTPS; local inference is intended to connect through the separately scoped Local Bridge.

## AI tasks

- `POST /api/ai-tasks` — enqueue a generation task.
- `GET /api/ai-tasks` — list the latest 50 tasks owned by the current user.
- `GET /api/ai-tasks/:id` — read one task and its output.

Task body:
```json
{ "type": "CONTINUE", "prompt": "Continue this scene in the same voice.", "context": "The protagonist has just entered the station.", "projectId": "project-id", "modelConfigId": "optional-model-config-id" }
```

Supported types: `CONTINUE`, `EXPAND`, `REWRITE`, `POLISH`, `OUTLINE`, `CHARACTER`, and `WORLD_BUILD`. If no modelConfigId is supplied, the user's default model is used.

The API writes tasks to the private Redis stream `novel-studio:ai-tasks`. The Python worker calls an OpenAI-compatible `/chat/completions` endpoint and reports state through an internal callback protected by `AI_WORKER_SHARED_SECRET`. The model API key is decrypted only when a task is enqueued and is transiently present in the private Redis stream; production Redis must be network-isolated and authenticated.

## Worker deployment

The AI worker is in `apps/ai-worker`. Run it with `uvicorn novel_worker.main:app --app-dir src`. The Compose service builds `apps/ai-worker/Dockerfile`. The worker requires Redis, `API_INTERNAL_URL`, and `AI_WORKER_SHARED_SECRET`.
