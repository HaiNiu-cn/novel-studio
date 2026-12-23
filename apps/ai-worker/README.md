# Novel Studio AI Worker

Python service consuming Redis Stream tasks and calling an OpenAI-compatible chat-completions endpoint.

## Run locally
```bash
python -m venv .venv
source .venv/bin/activate
pip install -e ".[dev]"
uvicorn novel_worker.main:app --app-dir src --host 0.0.0.0 --port 8000
```

The worker consumes `novel-studio:ai-tasks` in consumer group `novel-studio-workers` and reports state to the API using `AI_WORKER_SHARED_SECRET`. Model credentials are delivered transiently through the private Redis stream; protect Redis with network isolation and authentication in production.
