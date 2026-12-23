# Architecture

## Goals

Novel Studio is a commercial AI novel-writing workspace built around a web editor and a stateful AI workflow engine. It supports cloud model APIs and optional local inference through a user-installed bridge.

## System context

- **Web app**: Next.js, React, TypeScript, Tailwind CSS, shadcn/ui, and Tiptap.
- **Cloud API**: NestJS REST API. Owns identity, authorization, project metadata, task lifecycle, model configuration, billing, and user-authorized cloud content.
- **AI worker**: Python + FastAPI worker. Executes generation, analysis, memory extraction, consistency review, and other workflows.
- **Queue/cache**: Redis Streams for task dispatch, consumer groups, pending-message recovery, and task coordination.
- **Database**: PostgreSQL; pgvector is an optional later capability, not an MVP dependency.
- **Object storage**: S3-compatible storage for explicitly uploaded assets and exports.
- **Local bridge**: Python service connecting to Ollama or vLLM on the user's machine.

## Trust boundaries

The cloud is the control plane for accounts, projects, permissions, tasks, and billing. The bridge initiates an outbound authenticated WebSocket connection to the cloud. The cloud must not connect directly to a user's local IP address or listening port.

The bridge exposes a narrow inference capability only. It must not accept arbitrary shell commands, arbitrary URL fetches, or arbitrary filesystem paths. Local manuscript access is not implied by installing or connecting the bridge.

Manuscript content is not uploaded by default. Cloud persistence, synchronization, and export behavior must be explicit and visible to the user.

## Request flow

1. The web app submits a validated task request to the Cloud API.
2. The API checks project access, model policy, quotas, and task parameters.
3. The task is queued and assigned to a worker.
4. The worker resolves context and selects a cloud provider or an authorized bridge.
5. The worker streams progress and persists task state.
6. The web app receives progress through SSE and refreshes the resulting chapter/version.
7. User edits are saved using optimistic concurrency.

## MVP scope

Build the vertical slice first: authentication, projects, chapters, editor, cloud model gateway, AI worker, local bridge, task progress, version snapshots, and export. Defer multi-agent collaboration, complex retrieval, marketplace, and advanced billing until the core loop is reliable.

## Deployment

Use Docker Compose for local development and a container-based deployment for services. Keep web, API, worker, Redis, PostgreSQL, and object storage independently configurable. Add Nginx or a managed ingress for TLS and routing. Instrument services with structured logs, request/task IDs, Sentry, and OpenTelemetry.
