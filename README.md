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

## Repository layout

```text
apps/web          Next.js web workspace
apps/api          NestJS REST API
apps/ai-worker    Python AI worker and workflow runtime
apps/local-bridge Python local model bridge
packages/         Shared TypeScript packages
agents/           Agent definitions and orchestration
workflows/        Stateful workflow specifications
prompts/          Versioned prompt templates
database/         Database migrations and seeds
infra/            Local and deployment infrastructure
docs/             Product and engineering documentation
tests/            Cross-service and end-to-end tests
```

## Development status

This repository is at the foundation/documentation stage. The first milestone is the end-to-end MVP described in [docs/roadmap.md](docs/roadmap.md).

## Security

Never commit `.env` files, API keys, model credentials, access tokens, private keys, or user manuscripts. Use `.env.example` for variable names and non-secret placeholders only. Review [docs/security.md](docs/security.md) before implementing the local bridge or file synchronization.

## License

All rights reserved unless and until a license is explicitly added. Do not assume this repository grants permission to redistribute or commercially reuse its contents.