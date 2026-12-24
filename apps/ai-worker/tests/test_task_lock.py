import asyncio
import json
import socket

import httpx
import pytest

from novel_worker import main


class FakeRedis:
    def __init__(self):
        self.set_call = None
        self.eval_call = None
        self.xadd_call = None

    async def set(self, key, value, **kwargs):
        self.set_call = (key, value, kwargs)
        return "OK"

    async def eval(self, script, numkeys, *args):
        self.eval_call = (script, numkeys, *args)
        return 1

    async def xadd(self, stream, fields, **kwargs):
        self.xadd_call = (stream, fields, kwargs)
        return "1-0"


def test_acquire_task_lock_uses_atomic_expiring_set(monkeypatch):
    fake = FakeRedis()
    monkeypatch.setattr(main, "redis", fake)
    acquired = asyncio.run(main.acquire_task_lock("task-1", "token-1"))
    assert acquired is True
    assert fake.set_call == (
        f"{main.TASK_LOCK_PREFIX}:task-1",
        "token-1",
        {"nx": True, "ex": main.TASK_LOCK_TTL_SECONDS},
    )


def test_release_task_lock_uses_compare_and_delete_script(monkeypatch):
    fake = FakeRedis()
    monkeypatch.setattr(main, "redis", fake)
    asyncio.run(main.release_task_lock("task-1", "token-1"))
    assert fake.eval_call == (
        main.RELEASE_LOCK_SCRIPT,
        1,
        f"{main.TASK_LOCK_PREFIX}:task-1",
        "token-1",
    )


def test_renew_task_lock_uses_compare_and_expire_script(monkeypatch):
    fake = FakeRedis()
    monkeypatch.setattr(main, "redis", fake)
    renewed = asyncio.run(main.renew_task_lock("task-1", "token-1"))
    assert renewed is True
    assert fake.eval_call == (
        main.RENEW_LOCK_SCRIPT,
        1,
        f"{main.TASK_LOCK_PREFIX}:task-1",
        "token-1",
        main.TASK_LOCK_TTL_SECONDS,
    )


def test_renew_task_lock_fails_when_ownership_changed(monkeypatch):
    fake = FakeRedis()

    async def another_worker_owns_lock(*_args):
        return 0

    fake.eval = another_worker_owns_lock
    monkeypatch.setattr(main, "redis", fake)
    assert asyncio.run(main.renew_task_lock("task-1", "old-token")) is False


def queue_message():
    return json.dumps({"taskId": "task-1"})


def full_task_payload():
    return main.TaskPayload.model_validate({
        "taskId": "task-1",
        "type": "CONTINUE",
        "prompt": "continue",
        "context": "",
        "model": {"baseUrl": "https://model.example/v1", "model": "test-model", "apiKey": "test-key"},
    })


def test_busy_task_lock_leaves_message_pending(monkeypatch):
    fake = FakeRedis()

    async def busy_set(key, value, **kwargs):
        return None

    fake.set = busy_set
    monkeypatch.setattr(main, "redis", fake)
    should_ack = asyncio.run(main.process_message("message-1", {"payload": queue_message()}))
    assert should_ack is False
    assert fake.eval_call is None


def test_terminal_task_is_not_generated_again(monkeypatch):
    fake = FakeRedis()
    monkeypatch.setattr(main, "redis", fake)

    async def terminal_report(*args, **kwargs):
        return {"status": "COMPLETED"}

    async def unexpected_fetch(_task_id):
        raise AssertionError("terminal task must not fetch credentials or call provider")

    async def unexpected_generate(_payload):
        raise AssertionError("terminal task must not call provider again")

    monkeypatch.setattr(main, "report", terminal_report)
    monkeypatch.setattr(main, "fetch_task_payload", unexpected_fetch)
    monkeypatch.setattr(main, "generate", unexpected_generate)
    should_ack = asyncio.run(main.process_message("message-1", {"payload": queue_message()}))
    assert should_ack is True
    assert fake.eval_call is not None


def test_persisted_result_is_reused_after_completion_callback_failure(monkeypatch):
    fake = FakeRedis()
    monkeypatch.setattr(main, "redis", fake)
    statuses = []
    journal = {}
    generation_calls = 0
    fail_completion_once = True

    async def report_with_result_journal(_task_id, status, output=None, **kwargs):
        nonlocal fail_completion_once
        statuses.append(status)
        if status == "RUNNING" and output is not None:
            journal["output"] = output
        if status == "COMPLETED" and fail_completion_once:
            fail_completion_once = False
            raise httpx.ConnectError("API unavailable")
        return {"status": status}

    async def generated_result(_payload):
        nonlocal generation_calls
        generation_calls += 1
        return {"text": "generated"}

    async def fetch_payload(_task_id):
        if "output" in journal:
            return main.TaskPayload.model_validate({
                "taskId": "task-1",
                "type": "CONTINUE",
                "existingOutput": journal["output"],
            })
        return full_task_payload()

    monkeypatch.setattr(main, "report", report_with_result_journal)
    monkeypatch.setattr(main, "fetch_task_payload", fetch_payload)
    monkeypatch.setattr(main, "generate", generated_result)

    with pytest.raises(httpx.ConnectError):
        asyncio.run(main.process_message("message-1", {"payload": queue_message()}))

    assert journal["output"] == {"text": "generated"}
    assert statuses == ["RUNNING", "RUNNING", "COMPLETED"]

    should_ack = asyncio.run(main.process_message("message-2", {"payload": queue_message()}))
    assert should_ack is True
    assert generation_calls == 1
    assert statuses == ["RUNNING", "RUNNING", "COMPLETED", "RUNNING", "COMPLETED"]
    assert fake.eval_call is not None


def test_queue_payload_contains_only_task_reference():
    message = main.TaskMessage.model_validate_json(queue_message())
    assert message.taskId == "task-1"
    assert "apiKey" not in queue_message()
    assert "prompt" not in queue_message()


def test_provider_dns_resolution_failure_marks_task_failed(monkeypatch):
    fake = FakeRedis()
    monkeypatch.setattr(main, "redis", fake)
    statuses = []

    async def report_status(_task_id, status, **kwargs):
        statuses.append(status)
        return {"status": status}

    async def fetch_payload(_task_id):
        return full_task_payload()

    async def provider_dns_failure(_payload):
        raise socket.gaierror("temporary DNS failure")

    monkeypatch.setattr(main, "report", report_status)
    monkeypatch.setattr(main, "fetch_task_payload", fetch_payload)
    monkeypatch.setattr(main, "generate", provider_dns_failure)

    async def no_retry(_payload, generate_fn):
        return await generate_fn(_payload)

    # Retry behavior is covered in test_provider_retry.py; keep this test focused
    # on the worker terminal-failure path without real backoff sleeps.
    monkeypatch.setattr(main, "retry_provider", no_retry)
    should_ack = asyncio.run(main.process_message("message-1", {"payload": queue_message()}))

    assert should_ack is True
    assert statuses == ["RUNNING", "FAILED"]


def make_http_status_error(status_code: int) -> httpx.HTTPStatusError:
    request = httpx.Request("GET", "http://api.internal/payload")
    response = httpx.Response(status_code, request=request)
    return httpx.HTTPStatusError("internal API error", request=request, response=response)


def test_missing_model_payload_marks_task_failed_and_acknowledges(monkeypatch):
    fake = FakeRedis()
    monkeypatch.setattr(main, "redis", fake)
    statuses = []

    async def report_status(_task_id, status, **kwargs):
        statuses.append(status)
        return {"status": status}

    async def missing_payload(_task_id):
        raise make_http_status_error(404)

    async def unexpected_generate(_payload):
        raise AssertionError("provider must not run when the model payload is missing")

    monkeypatch.setattr(main, "report", report_status)
    monkeypatch.setattr(main, "fetch_task_payload", missing_payload)
    monkeypatch.setattr(main, "generate", unexpected_generate)

    should_ack = asyncio.run(main.process_message("message-1", {"payload": queue_message()}))

    assert should_ack is True
    assert statuses == ["RUNNING", "FAILED"]


def test_temporary_payload_api_failure_stays_pending(monkeypatch):
    fake = FakeRedis()
    monkeypatch.setattr(main, "redis", fake)

    async def running_report(_task_id, status, **kwargs):
        return {"status": status}

    async def unavailable_payload(_task_id):
        raise make_http_status_error(503)

    monkeypatch.setattr(main, "report", running_report)
    monkeypatch.setattr(main, "fetch_task_payload", unavailable_payload)

    with pytest.raises(httpx.HTTPStatusError):
        asyncio.run(main.process_message("message-1", {"payload": queue_message()}))

    assert fake.eval_call is not None


def test_deleted_task_is_acknowledged_without_provider_call(monkeypatch):
    fake = FakeRedis()
    monkeypatch.setattr(main, "redis", fake)

    async def deleted_report(_task_id, status, **kwargs):
        raise make_http_status_error(404)

    async def unexpected_fetch(_task_id):
        raise AssertionError("deleted task must not fetch payload")

    monkeypatch.setattr(main, "report", deleted_report)
    monkeypatch.setattr(main, "fetch_task_payload", unexpected_fetch)

    should_ack = asyncio.run(main.process_message("message-1", {"payload": queue_message()}))

    assert should_ack is True


def test_acknowledgement_atomically_removes_processed_stream_entry(monkeypatch):
    fake = FakeRedis()
    monkeypatch.setattr(main, "redis", fake)

    asyncio.run(main.acknowledge_message("message-1"))

    assert fake.eval_call == (
        main.ACK_AND_DELETE_SCRIPT,
        1,
        main.STREAM,
        main.GROUP,
        "message-1",
    )


def test_dead_letter_stream_has_a_bounded_retention_limit(monkeypatch):
    fake = FakeRedis()
    monkeypatch.setattr(main, "redis", fake)

    should_ack = asyncio.run(main.process_message("message-1", {}))

    assert should_ack is True
    assert fake.xadd_call == (
        main.DEAD_LETTER,
        {"messageId": "message-1", "reason": "missing payload"},
        {"maxlen": main.MAX_DEAD_LETTER_LENGTH, "approximate": True},
    )


def test_generation_is_cancelled_when_task_is_cancelled(monkeypatch):
    cancelled = asyncio.Event()

    async def slow_generation(_payload):
        try:
            await asyncio.Event().wait()
        except asyncio.CancelledError:
            cancelled.set()
            raise

    async def cancelled_status(_task_id):
        return {"status": "CANCELLED"}

    monkeypatch.setattr(main, "generate", slow_generation)
    monkeypatch.setattr(main, "fetch_task_status", cancelled_status)
    monkeypatch.setattr(main, "TASK_STATUS_POLL_SECONDS", 0.001)

    result = asyncio.run(main.generate_with_cancellation(full_task_payload()))

    assert result is None
    assert cancelled.is_set()


def test_generation_continues_when_status_api_has_temporary_error(monkeypatch):
    calls = 0

    async def short_generation(_payload):
        return {"text": "generated"}

    async def unavailable_status(_task_id):
        nonlocal calls
        calls += 1
        raise httpx.ConnectError("temporary outage")

    monkeypatch.setattr(main, "generate", short_generation)
    monkeypatch.setattr(main, "fetch_task_status", unavailable_status)

    result = asyncio.run(main.generate_with_cancellation(full_task_payload()))

    assert result == {"text": "generated"}
    assert calls == 0

def test_report_progress_uses_authenticated_internal_progress_endpoint(monkeypatch):
    captured = {}
    monkeypatch.setenv("AI_WORKER_SHARED_SECRET", "test-secret")

    class FakeResponse:
        def raise_for_status(self):
            return None

        def json(self):
            return {"status": "RUNNING", "progress": 25, "phase": "正在请求模型服务"}

    class FakeClient:
        def __init__(self, **kwargs):
            captured["timeout"] = kwargs["timeout"]

        async def __aenter__(self):
            return self

        async def __aexit__(self, *_args):
            return None

        async def post(self, url, **kwargs):
            captured["url"] = url
            captured["headers"] = kwargs["headers"]
            captured["json"] = kwargs["json"]
            return FakeResponse()

    monkeypatch.setattr(main.httpx, "AsyncClient", FakeClient)
    result = asyncio.run(main.report_progress("task-1", 25, "正在请求模型服务"))

    assert result["progress"] == 25
    assert captured["url"].endswith("/api/internal/ai-tasks/task-1/progress")
    assert captured["headers"] == {"x-worker-secret": "test-secret"}
    assert captured["json"] == {"progress": 25, "phase": "正在请求模型服务"}

