# Data Model

## Implemented Prisma models

The current Prisma schema in `database/schema.prisma` implements the following entities:

- **User**: email, bcrypt password hash, optional display name, and timestamps.
- **Project**: owner, title, description, genre, ACTIVE/ARCHIVED/DELETED status, and timestamps.
- **Chapter**: project, title, body content, sort order, DRAFT/IN_PROGRESS/COMPLETED status, current version, word count, and timestamps.
- **ChapterVersion**: immutable prior title/content snapshot, version number, word count, and creation time.
- **ModelConfig**: owner, provider name, base URL, model identifier, encrypted API key, optional input/output price per million tokens in USD, default flag, and timestamps.
- **AITask**: owner, optional project/model configuration, task type/status, JSON input/output, usage telemetry, immutable input/output price snapshots, estimated USD cost, error, and lifecycle timestamps.

User owns projects and model configurations. A project contains chapters and AI tasks. A chapter contains immutable prior-version snapshots. AI tasks belong to a user and may reference a project and model configuration; deleting a model configuration or project sets the optional task relation to null.

## Planned entities

The following are part of the target product model but are not yet represented in the current Prisma schema:

- **Workspace/Team**: collaboration boundary for multi-user workspaces.
- **OutlineNode**: hierarchical outline item with parent, order, summary, and status.
- **StoryEntity**: character, location, organization, item, or other canon entity with structured attributes.
- **StoryMemory**: extracted fact or state with provenance, confidence, scope, and approval status.
- **Foreshadow**: setup/payoff record, status, linked chapters, and notes.
- **BridgeDevice**: user-owned local device, public identity, capabilities, last-seen state, and revocation status.
- **AITaskEvent**: append-only progress/event stream for observability and replay.
- **ExportJob**: format, scope, status, artifact reference, and expiry.
- **Billing/Usage**: plans, entitlements, usage counters, provider cost records, and invoices.

These planned entities should be introduced only with corresponding ownership rules, migrations, API contracts, and tests.

## Cost accounting\n\nModel prices are optional user-entered USD rates per one million input/output tokens. A task snapshots both rates when it is created, so later model price edits do not rewrite historical estimates. A completed task receives an estimated cost only when both snapshot rates and both token counts are available. These are estimates based on provider-reported token usage; cached tokens, image/audio billing, discounts, taxes, and provider-specific rounding may not be represented.\n\n## Relationships

A user owns projects and model configurations. A project contains chapters and AI tasks. A chapter has many immutable prior versions. An AI task belongs to a user and may reference a project and model configuration. Local bridge devices, workspaces, story entities, memories, foreshadows, and export jobs are future modules.

## Persistence rules

- Current externally exposed identifiers use Prisma `cuid()`; keep identifiers opaque and consistent.
- Store timestamps in UTC.
- Use soft deletion only where recovery/audit requirements justify it. Projects currently use `status = DELETED`.
- Store large exports and explicitly uploaded assets in object storage; keep metadata and checksums in PostgreSQL.
- Encrypt provider credentials with the dedicated AES-256-GCM key. Never store plaintext secrets or log credentials/prompt content by default.
- Use optimistic concurrency for chapter writes with an `expectedVersion` field. Return HTTP 409 on stale writes.
- Keep chapter versions immutable; restoration should create a new version rather than rewriting history.
- Apply schema changes through checked-in Prisma migrations. `db push` is a local-development convenience only, not a production deployment mechanism.

## Migration layout

- Canonical schema: `database/schema.prisma`
- Migration history: `database/migrations/`
- Development migration command: `pnpm --filter @novel-studio/api db:migrate:dev`
- Production/CI migration command: `pnpm --filter @novel-studio/api db:migrate:deploy`
