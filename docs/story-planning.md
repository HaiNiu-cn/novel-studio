# Story planning data

Novel Studio stores story-planning data per project. Every API endpoint requires the normal access-token guard and verifies the project belongs to the authenticated user and is not soft-deleted.

## Outline

- `GET /api/projects/:projectId/outline` — list outline nodes, ordered by sort order.
- `POST /api/projects/:projectId/outline` — create a node with `title`, optional `summary`, and optional `parentId`.
- `PATCH /api/projects/:projectId/outline/:nodeId` — update title, summary, parent, or sort order.
- `DELETE /api/projects/:projectId/outline/:nodeId` — delete a node. Direct children are detached and retained as root nodes.

Parent nodes must belong to the same project. A node cannot be moved below itself or one of its descendants. Writes that create outline nodes or change their hierarchy serialize on the owning project row to avoid concurrent tree-cycle creation.

## Story bible

- `GET /api/projects/:projectId/story-bible` — list story entities.
- `POST /api/projects/:projectId/story-bible` — create an entity with a type, name, optional description, and optional details.
- `PATCH /api/projects/:projectId/story-bible/:entityId` — update an entity.
- `DELETE /api/projects/:projectId/story-bible/:entityId` — delete an entity.

Supported entity types: `CHARACTER`, `LOCATION`, `FACTION`, `ITEM`, `CONCEPT`, and `EVENT`.

Both collections cascade when their parent project is physically deleted. Soft-deleting a project hides its story-planning data from the APIs without destroying it; restoring the project makes the data available again.

## Timeline

- `GET /api/projects/:projectId/timeline` — list story events in configured order.
- `POST /api/projects/:projectId/timeline` — append a timeline event with a free-form in-world date, title, and summary.
- `PATCH /api/projects/:projectId/timeline/:eventId` — update event details or sort order.
- `POST /api/projects/:projectId/timeline/:eventId/reorder` — move an event `UP` or `DOWN` among its siblings in one project-locked transaction.
- `DELETE /api/projects/:projectId/timeline/:eventId` — delete an event.

Timeline events use free-form story dates so authors can use fictional calendars and relative chronology. All writes lock the owning project row and all reads/writes are owner-scoped. Timeline events are included in project Markdown exports and are preserved when duplicating a project.


## Character states

- `GET /api/projects/:projectId/story-bible/:entityId/states` — list state records for a character.
- `POST /api/projects/:projectId/story-bible/:entityId/states` — add a state with a required label, optional description, and optional chapter association.
- `PATCH /api/projects/:projectId/story-bible/:entityId/states/:stateId` — update the label, description, or chapter association.
- `DELETE /api/projects/:projectId/story-bible/:entityId/states/:stateId` — delete a state record.

State records can only be attached to `CHARACTER` entities in the same project. Optional chapter associations are checked against the same project; deleting a chapter clears the association, while deleting the character removes its state records. All writes serialize on the owner-checked project row. Character states are included in Markdown exports and project duplication.


## Story memories and foreshadowing

- `GET /api/projects/:projectId/story-memories` — list project memories and foreshadowing in configured order.
- `POST /api/projects/:projectId/story-memories` — create a `MEMORY` or `FORESHADOWING` record with a title, optional content, optional chapter link, and optional status.
- `PATCH /api/projects/:projectId/story-memories/:memoryId` — update the type, title, content, status, or chapter association.
- `DELETE /api/projects/:projectId/story-memories/:memoryId` — delete a record.

Statuses are `ACTIVE` and `RESOLVED`. Chapter links must reference a chapter in the same project; deleting a linked chapter clears the association. Writes lock the owner-checked project. Records are included in AI story context, Markdown export, and project duplication, with chapter links remapped to copied chapters.
