import asyncio
import logging
import os
import uuid
from contextlib import asynccontextmanager

import httpx
from fastapi import FastAPI
from pydantic import ValidationError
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
TASK_LOCK_TTL_SECONDS = 300
TASK_LOCK_PREFIX = "novel-studio:ai-task-lock"
RELEASE_LOCK_SCRIPT = """
if redis.call("get", KEYS[1]) == ARGV[1] then
  return redis.call("del", KEYS[1])
end
return 0
"""

redis: Redis | None = None
worker_task: asyncio.Task | None = None

async def report(task_id: str, status: str, output=None, error=None) -> dict:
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
        data = response.json()
        return data if isinstance(data, dict) else {}

async def acquire_task_lock(task_id: str, token: str) -> bool:
    assert redis is not None
    key = f"{TASK_LOCK_PREFIX}:{task_id}"
    result = await redis.set(key, token, nx=True, ex=TASK_LOCK_TTL_SECONDS)
    return result == "OK"

async def release_task_lock(task_id: str, token: str):
    assert redis is not None
    key = f"{TASK_LOCK_PREFIX}:{task_id}"
    await redis.eval(RELEASE_LOCK_SCRIPT, 1, key, token)

async def process_message(message_id: str, fields: dict) -> bool:
    raw = fields.get("payload")
    if not raw:
        await redis.xadd(DEAD_LETTER, {"messageId": message_id, "reason": "missing payload"})
        return True
    try:
        payload = TaskPayload.model_validate_json(raw)
    except ValidationError as exc:
        await redis.xadd(DEAD_LETTER, {"messageId": message_id, "reason": f"invalid payload: {type(exc).__name__}"})
        return True

    token = uuid.uuid4().hex
    if not await acquire_task_lock(payload.taskId, token):
        logger.info("AI task %s is already being processed; leaving message pending", payload.taskId)
        return False

    try:
        state = await report(payload.taskId, "RUNNING")
        if state.get("status") in {"COMPLETED", "FAILED", "CANCELLED"}:
            return True

        try:
            result = await generate(payload)
        except (httpx.HTTPError, ValueError, KeyError, TypeError) as exc:
            # Avoid leaking provider URLs, response bodies, or other exception details.
            logger.error("AI task %s failed (%s)", payload.taskId, type(exc).__name__)
            await report(payload.taskId, "FAILED", error=f"{type(exc).__name__}: provider request failed")
            return True

        # Keep completion callback failures distinct from provider failures.
        # If persistence is unavailable, leave the stream entry pending for recovery.
        await report(payload.taskId, "COMPLETED", output=result)
        return True
    finally:
        await release_task_lock(payload.taskId, token)

async def handle_messages(messages):
    assert redis is not None
    for message_id, fields in messages:
        try:
            should_ack = await process_message(message_id, fields)
            if should_ack:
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
