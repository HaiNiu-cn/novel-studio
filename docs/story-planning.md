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
