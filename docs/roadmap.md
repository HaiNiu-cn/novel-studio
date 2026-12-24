# Roadmap

## Completed foundation

- Monorepo, coding standards, CI, environment templates, and architecture documentation.
- Docker Compose local infrastructure with password-protected Redis and loopback-only published ports.
- Initial PostgreSQL schema and checked-in Prisma migration; CI applies migrations against an ephemeral PostgreSQL instance.
- Account registration/login, JWT access tokens, and Redis-backed authentication rate limits.
- User-scoped project/chapter APIs, chapter version snapshots, optimistic concurrency, and serialized chapter creation.
- Encrypted model configuration, provider URL DNS/IP checks, AI task dispatch, and Python Worker.
- Queue entries contain only task IDs; the worker retrieves task context and credentials through an authenticated internal API.

## Phase 1 — MVP

### Writing workspace

- [x] Tiptap rich-text editor, debounced autosave, and chapter history/restore UI.
- [x] Reorder chapters from the writing workspace with transactional adjacent moves.
- [x] Export a complete project to Markdown, including nested story outlines, typed story-bible entries, chapter order, and common rich-text formatting.
- [x] Duplicate a project with its current chapters in one owner-checked transaction.
- [x] Archive and restore projects from the dashboard, with status filters and owner-scoped updates.
- Improve project/outline navigation and authoring workflows.
- Add robust import/export for DOCX and project archives.

### Generation pipeline

- [x] Add authenticated user cancellation and explicit retry controls for failed/cancelled AI tasks, with queue-failure rollback.
- [x] Enforce per-user active-task and hourly submission quotas, plus a persisted per-task retry cap.
- [x] Add a dashboard task center with live status refresh, prompt/context/result inspection, cancellation, and retry controls.
- [x] Automatically inject bounded outline, story-bible, and timeline context into project-scoped AI writing tasks.
- [x] Include current chapter title and a bounded previous-chapter excerpt in AI task context.
- [x] Add persisted monotonic task progress and phase reporting from the worker, surfaced in the task center.
- [x] Add bounded automatic retry policy for safe pre-delivery connection failures and explicit provider HTTP 429 responses; avoid ambiguous retry cases that can double-bill.
- Add provider-side idempotency and close the remaining crash window between provider response and PostgreSQL result-journal persistence.
- [x] Record provider model, token usage, and request latency for completed AI tasks and display telemetry in the task center.
- [x] Add authenticated model connectivity checks using DNS-pinned requests and no credential persistence.
- [x] Add user-configurable input/output token pricing, per-task price snapshots, and estimated USD cost reporting; leave estimates blank when prices are not configured.
- Implement the Local Bridge pairing protocol and Ollama/vLLM inference with explicit per-operation user authorization.

### Long-form story intelligence

- [x] Add project-scoped outline trees and typed story-bible entities (characters, locations, factions, items, concepts, and events), with owner-scoped CRUD APIs and hierarchy validation.
- [x] Add project-scoped story timeline events with CRUD, ordering, Markdown export, and project duplication support.
- [x] Add project-scoped character state tracking with optional chapter links, CRUD, Markdown export, and project duplication.
- [x] Add project-scoped story memories and foreshadow tracking with status, optional chapter links, AI context, Markdown export, and project duplication.
- [x] Add an AI chapter-consistency review that compares the current chapter with story-bible/timeline references and bounded excerpts from up to 40 other chapters; reports evidence and risks without changing manuscript text.\n- Add provenance-aware retrieval and deeper automated consistency checks after the basic workflow is evaluated.
- Defer complex multi-agent orchestration and vector search until reliable context construction and evaluation are in place.

### Reliability and release

- Implement refresh-token rotation, session revocation, account recovery, and email verification.
- Add API integration and end-to-end tests for auth, projects, chapters, model configs, AI tasks, and worker callbacks.
- Add audit events, backup/restore drills, Sentry/OpenTelemetry, deployment manifests, and production egress firewall policy.
- Add billing, plan entitlements, usage metering, and provider spend controls.

## MVP acceptance criteria

A user can register, create a project, create/edit chapters, save without losing concurrent edits, configure a cloud model, generate content through the worker, observe task status, inspect chapter versions, and export a project as Markdown. Local Bridge, full task cancellation/progress streaming, and advanced long-form memory are not yet implemented.

## Deferred scope

Defer multi-agent orchestration, vector search, team collaboration, marketplace, advanced billing, mobile clients, and automatic bidirectional sync until the core authoring loop is stable.
