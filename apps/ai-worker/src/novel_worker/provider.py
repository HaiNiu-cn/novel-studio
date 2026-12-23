import asyncio
import ipaddress
import os
import socket
from urllib.parse import urlsplit

import httpx

from .prompts import build_messages
from .schemas import TaskPayload


def _resolve_public_addresses(hostname: str, port: int) -> None:
    try:
        literal = ipaddress.ip_address(hostname)
        addresses = [literal]
    except ValueError:
        records = socket.getaddrinfo(hostname, port, type=socket.SOCK_STREAM)
        addresses = [ipaddress.ip_address(record[4][0]) for record in records]

    if not addresses or any(not address.is_global for address in addresses):
        raise ValueError("模型服务地址解析到非公网 IP")


async def validate_provider_url(raw_url: str) -> str:
    parsed = urlsplit(raw_url)
    if parsed.scheme not in {"http", "https"} or not parsed.hostname:
        raise ValueError("模型服务地址格式无效")
    if parsed.username or parsed.password or parsed.query or parsed.fragment:
        raise ValueError("模型服务地址不能包含凭据、查询参数或片段")
    if os.getenv("NODE_ENV") == "production":
        if parsed.scheme != "https":
            raise ValueError("生产环境模型服务必须使用 HTTPS")
        hostname = parsed.hostname.lower()
        if hostname == "localhost" or hostname.endswith((".localhost", ".local", ".internal")):
            raise ValueError("生产环境不允许访问本地或内部模型服务")
        await asyncio.to_thread(_resolve_public_addresses, hostname, parsed.port or 443)
    return raw_url.rstrip("/")


async def generate(task: TaskPayload) -> dict:
    if task.model is None or task.prompt is None:
        raise ValueError("Task is missing model settings or prompt")
    model = task.model
    prompt = task.prompt
    base = await validate_provider_url(model.baseUrl)
    url = base if base.endswith("/chat/completions") else f"{base}/chat/completions"
    headers = {"Authorization": f"Bearer {model.apiKey}", "Content-Type": "application/json"}
    body = {"model": model.model, "messages": build_messages(task.type, prompt, task.context), "temperature": 0.75, "stream": False}
    async with httpx.AsyncClient(timeout=httpx.Timeout(180.0, connect=15.0), trust_env=False) as client:
        response = await client.post(url, headers=headers, json=body)
        response.raise_for_status()
        data = response.json()
    choices = data.get("choices") or []
    if not choices or not choices[0].get("message", {}).get("content"):
        raise ValueError("模型服务未返回有效文本")
    return {"text": choices[0]["message"]["content"], "model": data.get("model", model.model), "usage": data.get("usage", {})}
