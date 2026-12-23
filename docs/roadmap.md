# Roadmap

## Phase 0 — Foundation

- Monorepo, coding standards, CI, environment templates, and architecture documentation.
- Service health endpoints and local Docker Compose dependencies.
- Database migrations and shared API schemas.

## Phase 1 — Four-week MVP

### Week 1: platform skeleton
- Next.js application shell and authentication screens.
- NestJS API, PostgreSQL schema, migrations, and project CRUD.
- Shared types, validation schemas, linting, formatting, and CI.

### Week 2: writing workspace
- Project and chapter management.
- Tiptap editor with autosave and optimistic concurrency.
- Chapter version snapshots and basic history UI.
- Cloud model configuration and connectivity test.

### Week 3: generation pipeline
- Redis queue and Python AI worker.
- Model gateway with provider adapters and timeout/retry policy.
- Initial workflows: outline generation, chapter drafting, continuation, rewrite, and polish.
- Local Bridge pairing and Ollama/vLLM inference.

### Week 4: reliability and release
- Task progress streaming, cancellation, retries, and failure handling.
- Version restore, Markdown/ZIP export, and import validation.
- End-to-end tests, security review, deployment documentation, and staging release.

## MVP acceptance criteria

A user can register, create a project, create/edit chapters, save without losing concurrent edits, configure a cloud model, connect a local bridge, generate content through either route, observe task progress, cancel or retry a task, inspect/restore chapter versions, and export a project.

## Deferred scope

Defer multi-agent orchestration, vector search, team collaboration, marketplace, advanced billing, mobile clients, and automatic bidirectional sync until the core authoring loop is stable.
