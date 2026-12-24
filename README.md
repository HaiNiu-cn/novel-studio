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

- Email/password authentication with short-lived access tokens, rotating refresh-token sessions, device/session management, logout revocation, and email-based account recovery.
- Redis-backed authentication rate limits and account-scoped authorization.
- User-scoped projects, chapters, outlines, and story-bible APIs; Tiptap editing, autosave, version history, optimistic concurrency, and transactional mutations.
- Markdown export, DOCX import/export, and versioned complete-project JSON backup export/import with chapter-reference remapping and bounded validation.
- AES-256-GCM encrypted model credentials for cloud and local providers.
- Redis Streams AI dispatch, durable outbox recovery, task locks, cancellation, retry, per-plan concurrency/hourly limits, monthly token reservations, and usage/cost reporting.
- Long-form story memory retrieval with chapter provenance, character/entity state tracking, and cross-chapter consistency context.
- Python worker for OpenAI-compatible cloud models and an optional outbound Local Bridge for Ollama/vLLM on loopback-only endpoints.
- Stripe Checkout/Billing Portal integration, signed subscription webhooks, configurable Free/Creator/Studio entitlements, and monthly usage reporting. Paid plans remain hidden until Stripe price IDs and explicit quota configuration are supplied.
- Authenticated audit events for security-relevant write operations.
- Production API/web Dockerfiles, Compose topology, readiness/liveness checks, and deployment/backup guidance.

## Architecture and operations

See [docs/architecture.md](docs/architecture.md), [docs/data-model.md](docs/data-model.md), [docs/api-conventions.md](docs/api-conventions.md), [docs/security.md](docs/security.md), [docs/roadmap.md](docs/roadmap.md), [docs/story-planning.md](docs/story-planning.md), [docs/ai-task-lifecycle.md](docs/ai-task-lifecycle.md), [docs/BILLING.md](docs/BILLING.md), and [docs/PRODUCTION_DEPLOYMENT.md](docs/PRODUCTION_DEPLOYMENT.md).

## AI model setup

1. Generate a dedicated 32-byte encryption key:
   `python -c "import secrets,base64; print(base64.b64encode(secrets.token_bytes(32)).decode())"`
2. Set `MODEL_SECRET_ENCRYPTION_KEY` and a separate high-entropy `AI_WORKER_SHARED_SECRET`.
3. For cloud providers, configure an OpenAI-compatible HTTPS endpoint in Model Settings. For local Ollama/vLLM, create a Local Bridge credential, install the client from [apps/local-bridge](apps/local-bridge/README.md), and keep the client running.
4. Submit a writing or analysis task. Local-provider tasks are only accepted while an authenticated Bridge has checked in recently.

Cloud model credentials are encrypted at rest and never included in model configuration API responses. Redis stream entries contain only opaque task IDs; the cloud worker fetches task payloads through authenticated internal APIs. Local Bridge credentials are hashed at rest and can be revoked. The Bridge initiates outbound API connections and only contacts loopback model endpoints; the cloud never directly connects to the user's machine.

For production, enforce outbound firewall/network policies that block private, loopback, link-local, reserved, multicast, and cloud metadata destinations for cloud-provider requests. See [docs/PRODUCTION_DEPLOYMENT.md](docs/PRODUCTION_DEPLOYMENT.md).

## Tests and checks

```bash
pnpm typecheck
pnpm build
pnpm --filter @novel-studio/api test
cd apps/ai-worker
pip install -e ".[dev]"
pytest
ruff check src tests
cd ../local-bridge
pip install -e ".[dev]"
pytest
ruff check src tests
```

## License

All rights reserved unless and until a license is explicitly added. Do not assume this repository grants permission to redistribute or commercially reuse its contents.
