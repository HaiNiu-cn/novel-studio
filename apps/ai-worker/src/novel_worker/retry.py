import asyncio
import logging
import socket
from collections.abc import Awaitable, Callable

import httpx

from .provider import generate
from .schemas import TaskPayload

logger = logging.getLogger("novel-studio.worker.retry")
MAX_PROVIDER_RETRIES = 3
BASE_RETRY_DELAY_SECONDS = 2.0
MAX_RETRY_DELAY_SECONDS = 30.0


def _retry_delay(exc: Exception, retry_number: int) -> float:
    if isinstance(exc, httpx.HTTPStatusError):
        retry_after = exc.response.headers.get("retry-after", "").strip()
        try:
            requested = float(retry_after)
            if requested >= 0:
                return min(requested, MAX_RETRY_DELAY_SECONDS)
        except ValueError:
            pass
    return min(BASE_RETRY_DELAY_SECONDS * (2 ** (retry_number - 1)), MAX_RETRY_DELAY_SECONDS)


def _is_safe_to_retry(exc: Exception) -> bool:
    # These failures happen before an HTTP request is sent, or explicitly tell
    # the client it was rate limited. Never retry read/write timeouts or 5xx:
    # the provider may already have accepted and billed the generation.
    if isinstance(exc, (httpx.ConnectError, httpx.ConnectTimeout, socket.gaierror)):
        return True
    return isinstance(exc, httpx.HTTPStatusError) and exc.response.status_code == 429


async def generate_with_retry(
    payload: TaskPayload,
    generate_fn: Callable[[TaskPayload], Awaitable[dict]] = generate,
    sleep_fn: Callable[[float], Awaitable[None]] = asyncio.sleep,
) -> dict:
    for attempt in range(MAX_PROVIDER_RETRIES + 1):
        try:
            return await generate_fn(payload)
        except (httpx.HTTPError, OSError) as exc:
            if attempt >= MAX_PROVIDER_RETRIES or not _is_safe_to_retry(exc):
                raise
            delay = _retry_delay(exc, attempt + 1)
            logger.warning(
                "Transient provider connection failure; retry %s/%s in %.1fs (%s)",
                attempt + 1,
                MAX_PROVIDER_RETRIES,
                delay,
                type(exc).__name__,
            )
            await sleep_fn(delay)
    raise RuntimeError("Provider retry loop exited unexpectedly")
