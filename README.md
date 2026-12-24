# Novel Studio

A commercial AI novel-writing workspace with a stateful agent engine, cloud model gateway, and optional local model bridge.

## Product direction

- Web workspace for projects, hierarchical story outlines with sibling reordering, chapters, editing, history, and export.
- Cloud API for identity, project metadata, permissions, tasks, and billing.
- AI worker for generation, analysis, consistency checks, and workflow orchestration.
- Optional local bridge for Ollama and vLLM inference. The bridge initiates an outbound authenticated connection; the cloud never directly accesses the user's machine.
- Cloud persistence of manuscript content is explicit and controlled by the user. Local model inference does not imply local-file access.

## Architecture

See [docs/architecture.md](docs/architecture.md), [docs/data-model.md](docs/data-model.md), [docs/api-conventions.md](docs/api-conventions.md), [docs/security.md](docs/security.md), [docs/roadmap.md](docs/roadmap.md), [docs/story-planning.md](docs/story-planning.md), and [docs/ai-task-lifecycle.md](docs/ai-task-lifecycle.md).

## Local development

Requirements: Node.js 20+, pnpm 10+, Python 3.11+, and Docker Compose.

1. Copy environment defaults: `cp .env.example .env`. The included credentials are local-development examples only.
2. Install the exact dependency graph: `pnpm install --frozen-lockfile`.
3. Start local infrastructure: `docker compose up -d postgres redis minio`. Published ports bind to loopback; Redis requires the configured password.
4. Generate the Prisma client: `pnpm --filter @novel-studio/api db:generate`.
5. Apply checked-in migrations: `pnpm --filter @novel-studio/api db:migrate:deploy`. When changing the Prisma schema locally, use `pnpm --filter @novel-studio/api db:migrate:dev` to create a migration, then review and commit the generated SQL.
6. Start the API: `pnpm --filter @novel-studio/api dev`.
7. In another terminal, start the web app: `pnpm --filter @novel-studio/web dev`.
8. Start the worker with `docker compose up -d ai-worker`, or run it manually from `apps/ai-worker` after configuring `REDIS_URL`, `API_INTERNAL_URL`, and `AI_WORKER_SHARED_SECRET`.

The web app is served at http://localhost:3000. The API readiness endpoint is http://localhost:4000/api/health; liveness is http://localhost:4000/api/health/live. The Next.js server-side API proxy uses `API_INTERNAL_URL` (default `http://localhost:4000`) to reach the NestJS API; keep this as a server-only variable, not a `NEXT_PUBLIC_` value.

## Current implementation

- Email/password registration and login with 15-minute JWT access tokens.
- Redis-backed registration and login rate limits.
- User-scoped project, chapter, outline, and story-bible APIs; Tiptap rich-text editing with debounced autosave, transactional version restore, optimistic concurrency, and serialized chapter creation.
- Encrypted model configuration using AES-256-GCM.
- Redis Streams AI task dispatch with pending-message recovery, task locks, terminal-state protection, authenticated cancellation, explicit retry, per-user concurrency/hourly quotas, an AI task history center with prompt/context/result inspection, and a PostgreSQL result journal to avoid repeat provider calls after completion-callback failures.
- Python worker for OpenAI-compatible non-streaming chat completions, safe bounded provider retries, and evidence-oriented chapter consistency reviews.\n- Optional user-configured input/output token prices, per-task price snapshots, and estimated USD cost reporting.
- Production startup configuration checks, provider DNS/IP validation, and safer local Compose defaults.

Refresh-token rotation, account recovery, email verification, task cancellation, per-user usage quotas, billing, audit events, advanced provenance-aware story-memory retrieval, Local Bridge, robust DOCX/project-archive import/export, and production deployment automation remain follow-up work. See [docs/roadmap.md](docs/roadmap.md) and [docs/security.md](docs/security.md).

## AI model setup

1. Generate a dedicated 32-byte encryption key:
   `python -c "import secrets,base64; print(base64.b64encode(secrets.token_bytes(32)).decode())"`
2. Set `MODEL_SECRET_ENCRYPTION_KEY` and a separate high-entropy `AI_WORKER_SHARED_SECRET` in the API and worker environments.
3. Start PostgreSQL, Redis, the API, and the worker.
4. Sign in, create a model configuration through `POST /api/models`, then submit a task through `POST /api/ai-tasks`.

The worker currently supports OpenAI-compatible non-streaming chat completions. Model credentials are encrypted at rest and are never included in model configuration API responses. Redis stream entries contain only an opaque task ID; after authenticating with `AI_WORKER_SHARED_SECRET`, the worker fetches the prompt, context, and provider credential from a private internal API endpoint. Keep API-to-worker traffic on a private network and use TLS in production.

In production, model endpoints must use public HTTPS. The API and worker validate DNS answers against non-public IP ranges, but DNS validation does not eliminate rebinding races; enforce outbound firewall/network policies that block private, loopback, link-local, reserved, multicast, and cloud metadata destinations.

## Tests and checks

```bash
pnpm typecheck
pnpm build
cd apps/ai-worker
pip install -e ".[dev]"
pytest
ruff check src tests
```

## License

All rights reserved unless and until a license is explicitly added. Do not assume this repository grants permission to redistribute or commercially reuse its contents.
