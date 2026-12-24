# AI task lifecycle

AI tasks are owned by the authenticated user. The API permits retries for `FAILED` tasks and for `CANCELLED` tasks that had not started worker execution. A cancellation after generation has started is terminal; submit a new task instead of racing the still-unwinding provider request.

## User endpoints

- `POST /api/ai-tasks` — enqueue a task.
- `GET /api/ai-tasks/:id` — read task status and output.
- `POST /api/ai-tasks/:id/cancel` — atomically cancel a queued/running task if no result has been persisted.
- `POST /api/ai-tasks/:id/retry` — atomically transition a failed task, or a cancelled task that has not started, back to `QUEUED` and enqueue its opaque ID.

A retry preserves any already-persisted output. The worker can reuse that output instead of issuing a second provider request. If queue insertion fails, the API returns the task to `FAILED` with a bounded error message. Concurrent retry requests cannot enqueue the same terminal task twice because only one conditional state transition can succeed.

## Worker behavior

The worker checks task status while a provider request is running and cancels the local generation coroutine after observing a terminal state. Worker status updates are conditional on the task still being `QUEUED` or `RUNNING`, so a late completion cannot overwrite a user cancellation.
