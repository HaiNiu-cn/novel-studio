import asyncio

from novel_worker import main


class FakeRedis:
    def __init__(self):
        self.set_call = None
        self.eval_call = None

    async def set(self, key, value, **kwargs):
        self.set_call = (key, value, kwargs)
        return "OK"

    async def eval(self, script, numkeys, key, token):
        self.eval_call = (script, numkeys, key, token)
        return 1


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
