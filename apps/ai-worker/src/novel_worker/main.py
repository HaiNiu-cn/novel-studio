import asyncio
import logging
import os
import uuid
from contextlib import asynccontextmanager

import httpx
from fastapi import FastAPI
from redis.asyncio import Redis
from redis.exceptions import ResponseError

from .provider import generate
from .schemas import TaskPayload

logging.basicConfig(level=os.getenv("LOG_LEVEL", "INFO"))
logger = logging.getLogger("novel-studio.worker")
STREAM = "novel-studio:ai-tasks"
GROUP = "novel-studio-workers"
CONSUMER = os.getenv("WORKER_CONSUMER", f"worker-{uuid.uuid4().hex[:8]}")
redis: Redis | None = None
worker_task: asyncio.Task | None = None

async def report(task_id: str, status: str, output=None, error=None):
    secret = os.getenv("AI_WORKER_SHARED_SECRET", "")
    api = os.getenv("API_INTERNAL_URL", "http://localhost:4000").rstrip("/")
    if not secret:
        raise RuntimeError("AI_WORKER_SHARED_SECRET is not configured")
    async with httpx.AsyncClient(timeout=15) as client:
        response = await client.post(
            f"{api}/api/internal/ai-tasks/{task_id}/status",
            headers={"x-worker-secret": secret},
            json={"status": status, "output": output, "error": error},
        )
        response.raise_for_status()

async def process_message(message_id: str, fields: dict):
    raw = fields.get("payload")
    if not raw:
        logger.error("Message %s has no payload", message_id)
        return
    payload = TaskPayload.model_validate_json(raw)
    await report(payload.taskId, "RUNNING")
    try:
        result = await generate(payload)
        await report(payload.taskId, "COMPLETED", output=result)
    except Exception as exc:
        logger.exception("AI task %s failed", payload.taskId)
        await report(payload.taskId, "FAILED", error=f"{type(exc).__name__}: {str(exc)[:500]}")

async def consume():
    assert redis is not None
    try:
        await redis.xgroup_create(STREAM, GROUP, id="0", mkstream=True)
    except ResponseError as exc:
        if "BUSYGROUP" not in str(exc):
            raise
    while True:
        batches = await redis.xreadgroup(GROUP, CONSUMER, {STREAM: ">"}, count=5, block=5000)
        for _, messages in batches:
            for message_id, fields in messages:
                try:
                    await process_message(message_id, fields)
                except Exception:
                    logger.exception("Unable to process message %s", message_id)
                finally:
                    await redis.xack(STREAM, GROUP, message_id)

@asynccontextmanager
async def lifespan(_: FastAPI):
    global redis, worker_task
    redis = Redis.from_url(os.getenv("REDIS_URL", "redis://localhost:6379"), decode_responses=True)
    await redis.ping()
    worker_task = asyncio.create_task(consume())
    yield
    if worker_task:
        worker_task.cancel()
        try:
            await worker_task
        except asyncio.CancelledError:
            pass
    if redis:
        await redis.aclose()

app = FastAPI(title="Novel Studio AI Worker", version="0.1.0", lifespan=lifespan)

@app.get("/health")
async def health():
    connected = bool(redis and await redis.ping())
    return {"status": "ok" if connected else "degraded", "queue": connected}
