# Novel Studio AI Worker

Python service that consumes Redis Stream tasks and calls an OpenAI-compatible chat-completions endpoint.

## Run locally

```bash
python -m venv .venv
source .venv/bin/activate
pip install -e ".[worker,dev]"
uvicorn novel_worker.main:app --host 0.0.0.0 --port 8000
```

The worker consumes the Redis stream `novel-studio:ai-tasks` using consumer group `novel-studio-workers`. It reports task state to the API using `AI_WORKER_SHARED_SECRET`.

Required environment:
- `REDIS_URL`
- `API_INTERNAL_URL`
- `AI_WORKER_SHARED_SECRET`

Model API credentials are delivered only to the worker process for the duration of a task. Protect Redis with network isolation and authentication in production; never expose it publicly.

## Health

- `GET /health` — process health and configuration presence (never returns secrets).
