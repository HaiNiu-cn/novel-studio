from __future__ import annotations

import asyncio
import ipaddress
import os
import time
from urllib.parse import urlsplit

import httpx

from .prompts import build_messages


def _required(name: str) -> str:
    value = os.getenv(name, "").strip()
    if not value:
        raise RuntimeError(f"Missing required environment variable: {name}")
    return value


def _validate_api_url(raw: str) -> str:
    parsed = urlsplit(raw)
    if parsed.scheme not in {"https", "http"} or not parsed.hostname or parsed.username or parsed.password or parsed.query or parsed.fragment:
        raise RuntimeError("NOVEL_STUDIO_API_URL must be a valid HTTP(S) origin")
    if parsed.scheme != "https" and parsed.hostname not in {"localhost", "127.0.0.1", "::1"}:
        raise RuntimeError("The bridge API URL must use HTTPS outside local development")
    return raw.rstrip("/")


def _validate_local_model_url(raw: str) -> str:
    parsed = urlsplit(raw)
    if parsed.scheme != "http" or not parsed.hostname or parsed.username or parsed.password or parsed.query or parsed.fragment:
        raise ValueError("Local model URL must be an HTTP loopback URL")
    try:
        address = ipaddress.ip_address(parsed.hostname)
    except ValueError as exc:
        raise ValueError("Local model URL must use 127.0.0.1 or ::1, not a hostname") from exc
    if not address.is_loopback:
        raise ValueError("Local Bridge only connects to loopback model endpoints")
    return raw.rstrip("/")


class LocalBridge:
    def __init__(self) -> None:
        self.api_url = _validate_api_url(_required("NOVEL_STUDIO_API_URL"))
        self.token = _required("NOVEL_STUDIO_BRIDGE_TOKEN")
        if len(self.token) < 32 or len(self.token) > 256:
            raise RuntimeError("NOVEL_STUDIO_BRIDGE_TOKEN has an invalid length")
        self.poll_interval = max(1.0, min(float(os.getenv("NOVEL_STUDIO_BRIDGE_POLL_SECONDS", "2")), 30.0))
        self.client = httpx.AsyncClient(
            base_url=self.api_url,
            headers={"x-bridge-token": self.token, "Content-Type": "application/json"},
            timeout=httpx.Timeout(30.0, connect=10.0),
            trust_env=False,
            follow_redirects=False,
        )

    async def close(self) -> None:
        await self.client.aclose()

    async def _generate(self, task: dict) -> dict:
        model = task["model"]
        provider = model["provider"]
        base_url = _validate_local_model_url(model["baseUrl"])
        messages = build_messages(task["type"], task["prompt"], task.get("context", ""))
        started = time.perf_counter()

        async with httpx.AsyncClient(
            timeout=httpx.Timeout(180.0, connect=10.0),
            trust_env=False,
            follow_redirects=False,
        ) as local:
            if provider == "ollama":
                response = await local.post(
                    f"{base_url}/api/chat",
                    json={"model": model["model"], "messages": messages, "stream": False},
                )
                response.raise_for_status()
                data = response.json()
                text = data.get("message", {}).get("content")
                usage = {
                    "prompt_tokens": data.get("prompt_eval_count", 0),
                    "completion_tokens": data.get("eval_count", 0),
                    "total_tokens": (data.get("prompt_eval_count", 0) or 0) + (data.get("eval_count", 0) or 0),
                }
                model_name = model["model"]
            elif provider == "vllm":
                headers = {"Content-Type": "application/json"}
                if model.get("apiKey"):
                    headers["Authorization"] = f"Bearer {model['apiKey']}"
                endpoint = base_url if base_url.endswith("/chat/completions") else f"{base_url}/chat/completions"
                response = await local.post(
                    endpoint,
                    headers=headers,
                    json={"model": model["model"], "messages": messages, "temperature": 0.75, "stream": False},
                )
                response.raise_for_status()
                data = response.json()
                choices = data.get("choices") or []
                text = choices[0].get("message", {}).get("content") if choices else None
                usage = data.get("usage", {})
                model_name = data.get("model", model["model"])
            else:
                raise ValueError("Unsupported local provider")

        if not isinstance(text, str) or not text.strip():
            raise ValueError("Local model returned no text")
        return {
            "text": text,
            "model": model_name,
            "usage": usage,
            "latencyMs": max(0, round((time.perf_counter() - started) * 1000)),
        }

    async def _heartbeat(self, task_id: str) -> None:
        while True:
            await asyncio.sleep(60)
            response = await self.client.post(f"/api/internal/local-bridge/tasks/{task_id}/heartbeat", json={})
            response.raise_for_status()

    async def run(self) -> None:
        print("Novel Studio Local Bridge started. Local model traffic stays on this device.")
        while True:
            try:
                response = await self.client.post("/api/internal/local-bridge/tasks/claim", json={})
                response.raise_for_status()
                task = response.json()
                if not task:
                    await asyncio.sleep(self.poll_interval)
                    continue
                task_id = task.get("taskId")
                if not isinstance(task_id, str):
                    await asyncio.sleep(self.poll_interval)
                    continue
                try:
                    heartbeat = asyncio.create_task(self._heartbeat(task_id))
                    try:
                        output = await self._generate(task)
                    finally:
                        heartbeat.cancel()
                        try:
                            await heartbeat
                        except asyncio.CancelledError:
                            pass
                    completed = await self.client.post(
                        f"/api/internal/local-bridge/tasks/{task_id}/complete",
                        json={"output": output},
                    )
                    completed.raise_for_status()
                    print(f"Completed local task {task_id}")
                except (httpx.HTTPError, ValueError, KeyError, TypeError) as exc:
                    message = str(exc)[:800] or exc.__class__.__name__
                    try:
                        failed = await self.client.post(
                            f"/api/internal/local-bridge/tasks/{task_id}/complete",
                            json={"error": message},
                        )
                        failed.raise_for_status()
                    except (httpx.HTTPError, ValueError):
                        print(f"Could not report failed task {task_id}; it will be reclaimed after its lease expires.")
                    print(f"Local task {task_id} failed: {message}")
            except httpx.HTTPStatusError as exc:
                if exc.response.status_code == 401:
                    raise RuntimeError("Bridge token was revoked or is invalid") from exc
                print(f"Bridge API returned HTTP {exc.response.status_code}")
                await asyncio.sleep(min(30.0, self.poll_interval * 3))
            except (httpx.HTTPError, OSError) as exc:
                print(f"Bridge connection unavailable: {exc.__class__.__name__}")
                await asyncio.sleep(min(30.0, self.poll_interval * 3))


async def run_bridge() -> None:
    bridge = LocalBridge()
    try:
        await bridge.run()
    finally:
        await bridge.close()
