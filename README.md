# Novel Studio

A commercial AI novel-writing workspace with a stateful agent engine, cloud model gateway, and optional local model bridge.

## Product direction

- Web workspace for projects, outlines, chapters, editing, history, and export.
- Cloud API for identity, project metadata, permissions, tasks, and billing.
- AI worker for generation, analysis, consistency checks, and workflow orchestration.
- Optional local bridge for Ollama and vLLM inference. The bridge initiates an outbound authenticated connection; the cloud never directly accesses the user's machine.
- Cloud persistence of manuscript content is explicit and controlled by the user. Local model inference does not imply local-file access.

## Architecture

See [docs/architecture.md](docs/architecture.md), [docs/data-model.md](docs/data-model.md), [docs/api-conventions.md](docs/api-conventions.md), [docs/security.md](docs/security.md), and [docs/roadmap.md](docs/roadmap.md).

## Local development

Requirements: Node.js 20+, pnpm 10+, and Docker Compose.

1. Install dependencies: `pnpm install`.
2. Copy environment defaults: `cp .env.example .env` and replace local secrets/passwords.
3. Start local infrastructure: `docker compose up -d postgres redis minio`.
4. Generate the Prisma client: `pnpm --filter @novel-studio/api db:generate`.
5. Apply the initial development schema: `pnpm --filter @novel-studio/api db:push`.
6. Start the API: `pnpm --filter @novel-studio/api dev`.
7. In another terminal, start the web app: `pnpm --filter @novel-studio/web dev`.

The web app is served at http://localhost:3000. The API health endpoint is http://localhost:4000/api/health. The Next.js server-side API proxy uses `API_INTERNAL_URL` (default `http://localhost:4000`) to reach the NestJS API; keep this as a server-only variable, not a `NEXT_PUBLIC_` value.

## API slice

The API currently includes email/password registration and login, short-lived JWT access tokens, and authenticated project CRUD. See [docs/api-conventions.md](docs/api-conventions.md) for routes and request shapes.

Before a public production launch, implement refresh-token rotation, account recovery, email verification, rate limiting, and operational monitoring. See [docs/security.md](docs/security.md).

## Development status

The platform foundation now includes account registration/login, project CRUD, and a chapter writing workspace with optimistic version history. AI tasks, model configuration, and the local bridge are follow-up milestones.

## Security

Never commit `.env` files, API keys, model credentials, access tokens, private keys, or user manuscripts. Use `.env.example` for variable names and non-secret placeholders only.

## License

All rights reserved unless and until a license is explicitly added. Do not assume this repository grants permission to redistribute or commercially reuse its contents.
