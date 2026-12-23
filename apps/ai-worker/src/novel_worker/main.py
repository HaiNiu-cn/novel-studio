import asyncio
import logging
import os
import uuid
from contextlib import asynccontextmanager

import httpx
from pydantic import ValidationError
from fastapi import FastAPI
from redis.asyncio import Redis
from redis.exceptions import ResponseError

from .provider import generate
from .schemas import TaskPayload

logging.basicConfig(level=os.getenv("LOG_LEVEL", "INFO"))
logger = logging.getLogger("novel-studio.worker")
STREAM = "novel-studio:ai-tasks"
DEAD_LETTER = "novel-studio:ai-tasks:dead-letter"
GROUP = "novel-studio-workers"
CONSUMER = os.getenv("WORKER_CONSUMER", f"worker-{uuid.uuid4().hex[:8]}")
PENDING_IDLE_MS = 60_000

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
        await redis.xadd(DEAD_LETTER, {"messageId": message_id, "reason": "missing payload"})
        return
    try:
        payload = TaskPayload.model_validate_json(raw)
    except ValidationError as exc:
        await redis.xadd(DEAD_LETTER, {"messageId": message_id, "reason": f"invalid payload: {type(exc).__name__}"})
        return

    await report(payload.taskId, "RUNNING")
    try:
        result = await generate(payload)
        await report(payload.taskId, "COMPLETED", output=result)
    except Exception as exc:
        logger.exception("AI task %s failed", payload.taskId)
        # Never persist provider response bodies; they may contain sensitive data.
        await report(payload.taskId, "FAILED", error=f"{type(exc).__name__}: {str(exc)[:500]}")

async def handle_messages(messages):
    assert redis is not None
    for message_id, fields in messages:
        try:
            await process_message(message_id, fields)
            await redis.xack(STREAM, GROUP, message_id)
        except Exception:
            # Leave the entry pending. XAUTOCLAIM retries it after the idle threshold.
            logger.exception("Unable to process message %s; leaving it pending", message_id)

async def consume():
    assert redis is not None
    try:
        await redis.xgroup_create(STREAM, GROUP, id="0", mkstream=True)
    except ResponseError as exc:
        if "BUSYGROUP" not in str(exc):
            raise

    while True:
        # Recover work abandoned by a worker that crashed after reading it.
        claimed = await redis.xautoclaim(STREAM, GROUP, CONSUMER, min_idle_time=PENDING_IDLE_MS, start_id="0-0", count=5)
        if len(claimed) > 1 and claimed[1]:
            await handle_messages(claimed[1])
        batches = await redis.xreadgroup(GROUP, CONSUMER, {STREAM: ">"}, count=5, block=5000)
        for _, messages in batches:
            await handle_messages(messages)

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
