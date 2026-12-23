# Architecture

## Goals

Novel Studio is a commercial AI novel-writing workspace built around a web editor and a stateful AI workflow engine. It is designed to support cloud model APIs and optional local inference through a user-installed bridge.

## System context

- **Web app**: Next.js, React, TypeScript, Tailwind CSS, shadcn/ui, and Tiptap.
- **Cloud API**: NestJS REST API. Owns identity, authorization, project metadata, task lifecycle, model configuration, billing, and user-authorized cloud content.
- **AI worker**: Python + FastAPI worker. Executes generation, analysis, memory extraction, consistency review, and other workflows.
- **Queue/cache**: Redis Streams for task dispatch, consumer groups, pending-message recovery, and task coordination. Queue entries contain only opaque task IDs; outstanding work is bounded and processed entries are atomically acknowledged/deleted.
- **Database**: PostgreSQL; pgvector is an optional later capability, not an MVP dependency.
- **Object storage**: S3-compatible storage for explicitly uploaded assets and exports.
- **Local bridge**: Planned Python service connecting to Ollama or vLLM on the user's machine.

## Trust boundaries

The cloud is the control plane for accounts, projects, permissions, tasks, and billing. The planned bridge initiates an outbound authenticated WebSocket connection to the cloud. The cloud must not connect directly to a user's local IP address or listening port.

The bridge is planned to expose a narrow inference capability only. It must not accept arbitrary shell commands, arbitrary URL fetches, or arbitrary filesystem paths. Local manuscript access is not implied by installing or connecting the bridge.

Manuscript content is not uploaded by default. Cloud persistence, synchronization, and export behavior must be explicit and visible to the user.

## AI task request flow

1. The web app submits a validated task request to the Cloud API.
2. The API verifies project ownership, resolves the user's selected model configuration, persists task input, and creates a Redis Stream entry containing only the task ID.
3. A worker consumes the queue entry, acquires a per-task Redis lock, and authenticates to the internal API using the dedicated worker shared secret.
4. The worker fetches the task prompt, context, and decrypted provider credential over the internal API. These values are not stored in Redis queue entries.
5. The worker calls the OpenAI-compatible provider, persists successful output to PostgreSQL while the task is still RUNNING, then reports terminal state through the authenticated internal callback. If completion reporting fails, a retry reuses the stored output instead of calling the provider again.
6. The API persists the task result. Clients can read task status and output through the authenticated task endpoints.
7. Chapter edits use optimistic concurrency and persist the previous version snapshot in the same transaction as the update.

The queue provides at-least-once delivery. Task locks, immutable terminal states, and the PostgreSQL result journal reduce duplicate processing and repeated provider charges. A crash after provider generation but before the result-journal write can still cause a repeated provider call; provider-side idempotency remains a future hardening item.

## MVP scope

Build the vertical slice first: authentication, projects, chapters, editor, cloud model gateway, AI worker, task status, version snapshots, and export. Defer multi-agent collaboration, complex retrieval, marketplace, and advanced billing until the core loop is reliable. Local Bridge, persistent novel memory, and outline/entity management are not yet implemented.

## Deployment

Use Docker Compose for local development and a container-based deployment for services. Keep web, API, worker, Redis, PostgreSQL, and object storage independently configurable. Add Nginx or a managed ingress for TLS and routing. Instrument services with structured logs, request/task IDs, Sentry, and OpenTelemetry.

Production requires secret-manager-managed credentials, private service networking, TLS, outbound egress restrictions, database backups, and an explicit database migration process. Use `/api/health/live` for process liveness and `/api/health` for readiness checks against PostgreSQL and Redis. Application-level DNS checks are defense in depth and do not replace firewall enforcement.
