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

from .documents import router as documents_router
from .provider import generate
from .retry import generate_with_retry as retry_provider
from .schemas import TaskMessage, TaskPayload

logging.basicConfig(level=os.getenv("LOG_LEVEL", "INFO"))
logger = logging.getLogger("novel-studio.worker")
STREAM = "novel-studio:ai-tasks"
DEAD_LETTER = "novel-studio:ai-tasks:dead-letter"
GROUP = "novel-studio-workers"
CONSUMER = os.getenv("WORKER_CONSUMER", f"worker-{uuid.uuid4().hex[:8]}")
PENDING_IDLE_MS = 60_000
TASK_LOCK_TTL_SECONDS = 300
TASK_LOCK_PREFIX = "novel-studio:ai-task-lock"
TASK_STATUS_POLL_SECONDS = 5.0
RELEASE_LOCK_SCRIPT = """
if redis.call("get", KEYS[1]) == ARGV[1] then
  return redis.call("del", KEYS[1])
end
return 0
"""
RENEW_LOCK_SCRIPT = """
if redis.call("get", KEYS[1]) == ARGV[1] then
  return redis.call("expire", KEYS[1], ARGV[2])
end
return 0
"""
TASK_LOCK_RENEW_INTERVAL_SECONDS = max(1, TASK_LOCK_TTL_SECONDS // 3)
# There is currently one worker consumer group. ACK+XDEL is atomic so completed
# entries do not accumulate indefinitely in the task stream.
ACK_AND_DELETE_SCRIPT = """
local acknowledged = redis.call("XACK", KEYS[1], ARGV[1], ARGV[2])
if acknowledged == 1 then
  return redis.call("XDEL", KEYS[1], ARGV[2])
end
return 0
"""
MAX_DEAD_LETTER_LENGTH = 10_000

redis: Redis | None = None
worker_task: asyncio.Task | None = None


def internal_api_url() -> str:
    return os.getenv("API_INTERNAL_URL", "http://localhost:4000").rstrip("/")


def worker_headers() -> dict[str, str]:
    secret = os.getenv("AI_WORKER_SHARED_SECRET", "")
    if not secret:
        raise RuntimeError("AI_WORKER_SHARED_SECRET is not configured")
    return {"x-worker-secret": secret}


async def report(task_id: str, status: str, output=None, error=None) -> dict:
    async with httpx.AsyncClient(timeout=15, trust_env=False) as client:
        response = await client.post(
            f"{internal_api_url()}/api/internal/ai-tasks/{task_id}/status",
            headers=worker_headers(),
            json={"status": status, "output": output, "error": error},
        )
        response.raise_for_status()
        data = response.json()
        return data if isinstance(data, dict) else {}


async def report_progress(task_id: str, progress: int, phase: str) -> dict:
    if not os.getenv("AI_WORKER_SHARED_SECRET"):
        return {}
    try:
        async with httpx.AsyncClient(timeout=10, trust_env=False) as client:
            response = await client.post(
                f"{internal_api_url()}/api/internal/ai-tasks/{task_id}/progress",
                headers=worker_headers(),
                json={"progress": progress, "phase": phase},
            )
            response.raise_for_status()
            data = response.json()
            return data if isinstance(data, dict) else {}
    except (httpx.HTTPError, RuntimeError) as exc:
        logger.warning("Unable to report AI task %s progress (%s)", task_id, type(exc).__name__)
        return {}


async def fetch_task_payload(task_id: str) -> TaskPayload:
    async with httpx.AsyncClient(timeout=15, trust_env=False) as client:
        response = await client.get(
            f"{internal_api_url()}/api/internal/ai-tasks/{task_id}/payload",
            headers=worker_headers(),
        )
        response.raise_for_status()
        return TaskPayload.model_validate(response.json())


async def fetch_task_status(task_id: str) -> dict:
    async with httpx.AsyncClient(timeout=10, trust_env=False) as client:
        response = await client.get(
            f"{internal_api_url()}/api/internal/ai-tasks/{task_id}/status",
            headers=worker_headers(),
        )
        response.raise_for_status()
        data = response.json()
        return data if isinstance(data, dict) else {}


async def generate_with_cancellation(payload: TaskPayload, generate_fn=None, lock_heartbeat: asyncio.Task | None = None) -> dict | None:
    await report_progress(payload.taskId, 25, "正在请求模型服务")
    progress = 25
    generation = asyncio.create_task(generate_fn(payload) if generate_fn else retry_provider(payload, generate_fn=generate))
    try:
        while not generation.done():
            watched = {generation}
            if lock_heartbeat is not None:
                watched.add(lock_heartbeat)
            done, _ = await asyncio.wait(watched, timeout=TASK_STATUS_POLL_SECONDS, return_when=asyncio.FIRST_COMPLETED)
            if lock_heartbeat is not None and lock_heartbeat in done:
                await lock_heartbeat
                raise RuntimeError(f"AI task {payload.taskId} lock heartbeat stopped")
            if generation in done:
                return await generation
            progress = min(85, progress + 3)
            await report_progress(payload.taskId, progress, "正在生成内容")
            try:
                state = await fetch_task_status(payload.taskId)
            except httpx.HTTPStatusError as exc:
                if exc.response.status_code == 404:
                    logger.info("AI task %s was removed during generation", payload.taskId)
                    state = {"status": "CANCELLED"}
                else:
                    logger.warning("Unable to poll AI task %s status (%s)", payload.taskId, exc.response.status_code)
                    continue
            except httpx.HTTPError as exc:
                logger.warning("Unable to poll AI task %s status (%s)", payload.taskId, type(exc).__name__)
                continue

            if state.get("status") in {"CANCELLED", "FAILED", "COMPLETED"}:
                generation.cancel()
                await asyncio.gather(generation, return_exceptions=True)
                return None
        return await generation
    except BaseException:
        if not generation.done():
            generation.cancel()
            await asyncio.gather(generation, return_exceptions=True)
        raise


async def acquire_task_lock(task_id: str, token: str) -> bool:
    assert redis is not None
    key = f"{TASK_LOCK_PREFIX}:{task_id}"
    result = await redis.set(key, token, nx=True, ex=TASK_LOCK_TTL_SECONDS)
    return result == "OK"


async def release_task_lock(task_id: str, token: str):
    assert redis is not None
    key = f"{TASK_LOCK_PREFIX}:{task_id}"
    await redis.eval(RELEASE_LOCK_SCRIPT, 1, key, token)


async def renew_task_lock(task_id: str, token: str) -> bool:
    assert redis is not None
    key = f"{TASK_LOCK_PREFIX}:{task_id}"
    result = await redis.eval(RENEW_LOCK_SCRIPT, 1, key, token, TASK_LOCK_TTL_SECONDS)
    return result == 1


async def maintain_task_lock(task_id: str, token: str):
    while True:
        await asyncio.sleep(TASK_LOCK_RENEW_INTERVAL_SECONDS)
        if not await renew_task_lock(task_id, token):
            raise RuntimeError(f"AI task {task_id} lock ownership was lost")


async def process_message(message_id: str, fields: dict) -> bool:
    raw = fields.get("payload")
    if not raw:
        await redis.xadd(DEAD_LETTER, {"messageId": message_id, "reason": "missing payload"}, maxlen=MAX_DEAD_LETTER_LENGTH, approximate=True)
        return True
    try:
        message = TaskMessage.model_validate_json(raw)
    except ValidationError as exc:
        await redis.xadd(DEAD_LETTER, {"messageId": message_id, "reason": f"invalid payload: {type(exc).__name__}"}, maxlen=MAX_DEAD_LETTER_LENGTH, approximate=True)
        return True

    token = uuid.uuid4().hex
    if not await acquire_task_lock(message.taskId, token):
        logger.info("AI task %s is already being processed; leaving message pending", message.taskId)
        return False

    lock_heartbeat = asyncio.create_task(maintain_task_lock(message.taskId, token))
    try:
        try:
            state = await report(message.taskId, "RUNNING")
        except httpx.HTTPStatusError as exc:
            if exc.response.status_code in {404, 410}:
                logger.info("AI task %s no longer exists; acknowledging stale queue entry", message.taskId)
                return True
            raise
        if state.get("status") in {"COMPLETED", "FAILED", "CANCELLED"}:
            return True
        await report_progress(message.taskId, 5, "准备任务")

        try:
            payload = await fetch_task_payload(message.taskId)
        except httpx.HTTPStatusError as exc:
            if exc.response.status_code in {404, 410}:
                logger.warning("AI task %s has no executable payload/model configuration", message.taskId)
                await report(message.taskId, "FAILED", error="Task payload or model configuration is unavailable")
                return True
            raise
        except (ValidationError, ValueError) as exc:
            logger.error("AI task %s returned an invalid payload (%s)", message.taskId, type(exc).__name__)
            await report(message.taskId, "FAILED", error="Task payload is invalid")
            return True

        await report_progress(message.taskId, 15, "已加载任务配置")
        if payload.existingOutput is not None:
            result = payload.existingOutput
        else:
            try:
                result = await generate_with_cancellation(payload, lock_heartbeat=lock_heartbeat)
            except (httpx.HTTPError, OSError, ValueError, KeyError, TypeError) as exc:
                logger.error("AI task %s failed (%s)", message.taskId, type(exc).__name__)
                await report(message.taskId, "FAILED", error=f"{type(exc).__name__}: provider request failed")
                return True

            if result is None:
                logger.info("AI task %s was cancelled while generating", message.taskId)
                return True

            await report_progress(message.taskId, 90, "正在保存生成结果")
            # Persist the generated output while the task is still RUNNING.
            # A retry can fetch this result and avoid paying for another call.
            persisted = await report(message.taskId, "RUNNING", output=result)
            if persisted.get("status") != "RUNNING":
                return True

        await report(message.taskId, "COMPLETED", output=result)
        return True
    finally:
        lock_heartbeat.cancel()
        await asyncio.gather(lock_heartbeat, return_exceptions=True)
        await release_task_lock(message.taskId, token)


async def acknowledge_message(message_id: str):
    assert redis is not None
    await redis.eval(ACK_AND_DELETE_SCRIPT, 1, STREAM, GROUP, message_id)


async def handle_messages(messages):
    assert redis is not None
    for message_id, fields in messages:
        try:
            should_ack = await process_message(message_id, fields)
            if should_ack:
                await acknowledge_message(message_id)
        except Exception:
            logger.exception("Unable to process message %s; leaving it pending", message_id)


async def consume():
    assert redis is not None
    try:
        await redis.xgroup_create(STREAM, GROUP, id="0", mkstream=True)
    except ResponseError as exc:
        if "BUSYGROUP" not in str(exc):
            raise

    while True:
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

app.include_router(documents_router)
