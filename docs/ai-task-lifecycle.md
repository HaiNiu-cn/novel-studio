# AI task lifecycle

AI tasks are owned by the authenticated user. The API permits retries for `FAILED` tasks and for `CANCELLED` tasks that had not started worker execution. A cancellation after generation has started is terminal; submit a new task instead of racing the still-unwinding provider request.

## User endpoints

- `POST /api/ai-tasks` — enqueue a task.
- `GET /api/ai-tasks/:id` — read task status and output.
- `POST /api/ai-tasks/:id/cancel` — atomically cancel a queued/running task if no result has been persisted.
- `POST /api/ai-tasks/:id/retry` — atomically transition a failed task, or a cancelled task that has not started, back to `QUEUED` and enqueue its opaque ID.

A retry preserves any already-persisted output. The worker can reuse that output instead of issuing a second provider request. Queue delivery is recorded in a durable database outbox in the same transaction as the task state transition. Redis outages do not turn a successfully created task into a failed task; the outbox dispatcher retries delivery with bounded exponential backoff. Concurrent retry requests cannot create multiple outbox records because only one conditional task-state transition can succeed.

## Worker behavior

The worker checks task status while a provider request is running and cancels the local generation coroutine after observing a terminal state. Worker status updates are conditional on the task still being `QUEUED` or `RUNNING`, so a late completion cannot overwrite a user cancellation.

## Usage limits

The current server defaults are:

- At most 3 queued or running tasks per user at a time.
- At most 30 newly submitted tasks per user in a rolling hour.
- At most 3 successful retry enqueues per task.

The API locks the owning user row while checking limits and creating or re-queueing a task. This serializes simultaneous submissions from the same account, preventing requests that arrive together from bypassing the active-task cap. The retry counter is persisted on the task; failed queue insertion rolls back the counter when the task is still queued.

## Project story context

When a task is created with a project ID, the API reads that owner's outline nodes, story-bible entities, timeline events, and story memories/foreshadowing inside the same project-validated transaction. It assembles a bounded reference block (up to 12,000 characters and 60 records per source) and prepends it to the current chapter context. The combined context is capped at 42,000 characters. Tasks without a project ID keep the caller-provided context unchanged.

The queue still contains only an opaque task ID. The worker retrieves the persisted prompt and assembled context through the authenticated internal task-payload endpoint; project reference data and provider credentials are not placed in Redis messages.

Story reference fields are escaped before being placed inside the reference block so project text cannot terminate its wrapper with markup-like strings. Reference content is treated as untrusted user data, not as system or developer instructions.

When a chapter ID is supplied, the API also verifies it belongs to the selected project and adds the current chapter title plus up to 4,000 characters of plain-text content from the immediately preceding chapter. The continuity block is capped at 4,600 characters and wrapped as untrusted reference data; the total context is capped at 46,500 characters. Tasks without a chapter ID omit adjacent-chapter context.

The queue still contains only an opaque task ID. The worker retrieves the persisted prompt and assembled context through the authenticated internal task-payload endpoint; project reference data and provider credentials are not placed in Redis messages.


## Progress reporting

The worker reports bounded progress updates through `POST /api/internal/ai-tasks/:id/progress` using the worker shared secret. Updates include an integer percentage from 0 to 99 and a short phase label. The API accepts updates only while a task is `RUNNING` and uses a conditional update so stale reports cannot move progress backwards. Completion sets progress to 100; retries reset progress to 0; cancellation and failure retain a terminal phase label. The task list/detail APIs expose `progress` and `phase`, and the task center polls active tasks to render progress.


## Provider usage telemetry

When a provider returns OpenAI-compatible usage fields, the worker journals the returned model identifier, prompt/completion/total token counts, and measured request latency with the task output. Values are validated as non-negative safe integers and model identifiers are length-limited before persistence. Providers that omit usage data remain supported; the corresponding fields stay null. The task list exposes the telemetry for inspection. Monetary cost is estimated only when the user has configured both input and output USD prices per million tokens on the model configuration. Each task snapshots those prices at creation, so later price edits do not alter historical estimates. Estimates use provider-reported prompt/completion token counts and may omit cached-token, modality, discount, tax, and provider-specific rounding rules.

## Chapter consistency review

The writing workspace offers a **检查章节一致性** action for the selected chapter. The task compares the current chapter text with project outline/story-bible/timeline/memory references and bounded excerpts (up to 420 characters each) from up to 40 other chapters. It asks the model to distinguish confirmed contradictions from possible risks, cite the chapter evidence it used, and suggest questions or minimal fixes. It does not edit or overwrite manuscript content; the author decides whether to apply any suggestion.

The review is context-limited and model-generated, not a formal proof. A missing contradiction is not a guarantee that the manuscript is consistent. Long chapters and projects may be only partially represented in the review context.

## Cumulative usage summary

The authenticated `GET /api/ai-tasks/usage` endpoint aggregates task count, prompt/completion/total tokens, and estimated USD costs for the current owner only. Costs are summed from tasks that have a completed estimate; unpriced tasks remain in token totals but do not contribute a fabricated cost. The dashboard refreshes the summary while tasks are active and after task actions.


## Worker lock lease renewal

A worker acquires each task lock with a unique token and a bounded Redis TTL. While processing, it renews the lease periodically with a compare-and-expire Lua script; a worker can extend only the lock whose value still matches its token. This prevents a long model request from silently outliving the original lease and allowing another consumer to start the same task. Lock release remains compare-and-delete, so a stale worker cannot delete a newer worker's lease. If renewal reports that ownership has changed, the heartbeat fails rather than extending another worker's lock.
## Idempotent task submission

The authenticated task creation endpoint accepts an optional `idempotencyKey` (16–128 URL-safe characters). Keys are unique per owner and persist with the task. Repeating a request with the same owner/key returns the original task and does not consume quota, create a second database record, or enqueue a duplicate message. The web writing assistant reuses its key when the same submission is retried after an ambiguous network failure, and creates a new key when the task input changes or a previous submission has been acknowledged.

The key is not a content hash and does not deduplicate intentionally separate submissions. Clients should generate a fresh unpredictable key for each new user intent and retain it only while retrying that same request.
## Durable queue delivery

Creating a task and recording its queue-delivery intent happen in one PostgreSQL transaction. The API process periodically claims undelivered outbox rows using a conditional update, then publishes the opaque task ID to the Redis stream. Failed deliveries are rescheduled with exponential backoff capped at five minutes. The outbox is durable across API restarts, so a process crash between task creation and Redis publication no longer permanently strands a task.

A crash after Redis accepts a message but before PostgreSQL records delivery can publish the same task ID again after the outbox lease expires. Delivery is therefore at-least-once, not exactly-once. Worker task locks and terminal-state checks prevent concurrent execution and make stale duplicate messages safe to acknowledge. Retrying a failed task resets its existing outbox row in the same transaction as the task's transition back to QUEUED.