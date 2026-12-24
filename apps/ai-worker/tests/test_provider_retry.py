import asyncio
import socket

import httpx
import pytest

from novel_worker import retry
from novel_worker.schemas import TaskPayload


def payload():
    return TaskPayload.model_validate({
        "taskId": "task-1",
        "type": "CONTINUE",
        "prompt": "continue",
        "context": "",
        "model": {"baseUrl": "https://model.example/v1", "model": "test-model", "apiKey": "secret"},
    })


def status_error(status: int, headers=None):
    request = httpx.Request("POST", "https://model.example/v1/chat/completions")
    response = httpx.Response(status, request=request, headers=headers or {})
    return httpx.HTTPStatusError("provider response", request=request, response=response)


def test_retries_connection_errors_with_bounded_exponential_backoff():
    calls = 0
    delays = []

    async def generate(_payload):
        nonlocal calls
        calls += 1
        if calls < 4:
            raise httpx.ConnectError("connection refused")
        return {"text": "ok"}

    async def sleep(delay):
        delays.append(delay)

    result = asyncio.run(retry.generate_with_retry(payload(), generate, sleep))

    assert result == {"text": "ok"}
    assert calls == 4
    assert delays == [2.0, 4.0, 8.0]


def test_retries_dns_failures_but_stops_after_retry_limit():
    calls = 0
    delays = []

    async def generate(_payload):
        nonlocal calls
        calls += 1
        raise socket.gaierror("temporary DNS failure")

    async def sleep(delay):
        delays.append(delay)

    with pytest.raises(socket.gaierror):
        asyncio.run(retry.generate_with_retry(payload(), generate, sleep))

    assert calls == retry.MAX_PROVIDER_RETRIES + 1
    assert delays == [2.0, 4.0, 8.0]


def test_retries_rate_limit_and_honors_bounded_retry_after():
    calls = 0
    delays = []

    async def generate(_payload):
        nonlocal calls
        calls += 1
        if calls == 1:
            raise status_error(429, {"Retry-After": "45"})
        return {"text": "ok"}

    async def sleep(delay):
        delays.append(delay)

    assert asyncio.run(retry.generate_with_retry(payload(), generate, sleep)) == {"text": "ok"}
    assert delays == [retry.MAX_RETRY_DELAY_SECONDS]


@pytest.mark.parametrize("status", [400, 401, 403, 500, 502, 503])
def test_does_not_retry_provider_statuses_that_may_be_billed_or_need_configuration(status):
    calls = 0

    async def generate(_payload):
        nonlocal calls
        calls += 1
        raise status_error(status)

    async def sleep(_delay):
        raise AssertionError("non-retryable failure must not sleep")

    with pytest.raises(httpx.HTTPStatusError):
        asyncio.run(retry.generate_with_retry(payload(), generate, sleep))

    assert calls == 1


@pytest.mark.parametrize("error", [httpx.ReadTimeout("read timed out"), httpx.WriteTimeout("write timed out")])
def test_does_not_retry_ambiguous_provider_timeouts(error):
    calls = 0

    async def generate(_payload):
        nonlocal calls
        calls += 1
        raise error

    async def sleep(_delay):
        raise AssertionError("ambiguous timeout must not be retried")

    with pytest.raises(type(error)):
        asyncio.run(retry.generate_with_retry(payload(), generate, sleep))

    assert calls == 1
