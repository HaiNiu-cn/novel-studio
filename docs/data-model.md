# Data Model

## Core entities

- **User**: account identity, profile, status, and timestamps.
- **Workspace/Team**: optional collaboration boundary; MVP can begin with a personal workspace.
- **Project**: novel metadata, owner/workspace, settings, content storage policy, and timestamps.
- **Chapter**: project, title, order, content reference or body, status, current version, and timestamps.
- **ChapterVersion**: immutable snapshot, chapter version number, content checksum, author/source, and creation time.
- **OutlineNode**: hierarchical outline item with parent, order, summary, and status.
- **StoryEntity**: character, location, organization, item, or other canon entity with structured attributes.
- **StoryMemory**: extracted fact or state with provenance, confidence, scope, and approval status.
- **Foreshadow**: setup/payoff record, status, linked chapters, and notes.
- **ModelProvider/ModelConfig**: provider metadata and encrypted credential reference; never store plaintext secrets.
- **BridgeDevice**: user-owned device, public identity, capabilities, last-seen state, and revocation status.
- **AITask**: type, owner, project, target, input parameters, status, progress, selected model route, and timestamps.
- **AITaskEvent**: append-only progress/event stream for observability and replay.
- **ExportJob**: format, scope, status, artifact reference, and expiry.

## Relationships

A user owns or belongs to workspaces. A workspace contains projects. A project contains chapters, outline nodes, story entities, memories, and foreshadows. A chapter has many immutable versions. AI tasks belong to a user and may reference a project, chapter, and model configuration. Bridge devices belong to a user and can be revoked independently.

## Persistence rules

- Use UUIDs (or another consistent opaque identifier) for externally exposed IDs.
- Store timestamps in UTC.
- Use soft deletion only where recovery/audit requirements justify it.
- Store large exports and explicitly uploaded assets in object storage; keep metadata and checksums in PostgreSQL.
- Encrypt provider credentials with a managed key or envelope-encryption scheme. Do not log credentials or prompt content by default.
- Use optimistic concurrency for chapter writes with an `expected_version` field. Return HTTP 409 on stale writes.
- Keep chapter versions immutable; restoration creates a new version rather than rewriting history.

## Initial database modules

Start with users, workspaces, projects, chapters, chapter_versions, ai_tasks, ai_task_events, model_configs, and bridge_devices. Add outlines, story_entities, story_memories, and foreshadows as the writing workflow matures.
