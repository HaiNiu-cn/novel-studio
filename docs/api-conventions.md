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
