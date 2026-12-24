import asyncio
import ipaddress
import os
import socket
import time
from urllib.parse import urlsplit, urlunsplit

import httpx

from .prompts import build_messages
from .schemas import TaskPayload


def _resolve_public_addresses(hostname: str, port: int) -> list[str]:
    try:
        literal = ipaddress.ip_address(hostname)
        addresses = [literal]
    except ValueError:
        records = socket.getaddrinfo(hostname, port, type=socket.SOCK_STREAM)
        addresses = list(dict.fromkeys(ipaddress.ip_address(record[4][0]) for record in records))

    if not addresses or any(not address.is_global for address in addresses):
        raise ValueError("模型服务地址解析到非公网 IP")
    return [str(address) for address in addresses]


async def validate_provider_url(raw_url: str) -> str:
    try:
        parsed = urlsplit(raw_url)
        hostname = parsed.hostname
        port = parsed.port
    except ValueError as exc:
        raise ValueError("模型服务地址格式无效") from exc

    if not hostname or parsed.scheme not in {"http", "https"}:
        raise ValueError("模型服务地址格式无效")
    if parsed.username or parsed.password or parsed.query or parsed.fragment:
        raise ValueError("模型服务地址不能包含凭据、查询参数或片段")
    if "%" in hostname:
        raise ValueError("模型服务地址不能包含带作用域的 IP 地址")

    if os.getenv("NODE_ENV") == "production":
        if parsed.scheme != "https":
            raise ValueError("生产环境模型服务必须使用 HTTPS")
        hostname = hostname.encode("idna").decode("ascii").lower()
        if hostname == "localhost" or hostname.endswith((".localhost", ".local", ".internal")):
            raise ValueError("生产环境不允许访问本地或内部模型服务")
        await asyncio.to_thread(_resolve_public_addresses, hostname, port or 443)

    return raw_url.rstrip("/")


async def _pin_public_provider_url(raw_url: str) -> tuple[str, str, dict[str, bytes]]:
    """Resolve once, validate every answer, then connect to a literal IP.

    The HTTP Host header and TLS SNI remain the configured hostname, while the
    TCP destination is pinned to the validated IP. This closes the validation /
    connection DNS-rebinding window in the HTTP client.
    """
    parsed = urlsplit(raw_url)
    hostname = parsed.hostname
    if not hostname:
        raise ValueError("模型服务地址格式无效")
    hostname = hostname.encode("idna").decode("ascii").lower()
    port = parsed.port or 443
    addresses = await asyncio.to_thread(_resolve_public_addresses, hostname, port)
    selected = ipaddress.ip_address(addresses[0])

    pinned_host = f"[{selected}]" if selected.version == 6 else str(selected)
    pinned_netloc = f"{pinned_host}:{port}" if parsed.port is not None else pinned_host
    pinned_url = urlunsplit((parsed.scheme, pinned_netloc, parsed.path, "", ""))

    host_header = f"[{hostname}]" if ":" in hostname else hostname
    if parsed.port is not None:
        host_header = f"{host_header}:{port}"

    extensions: dict[str, bytes] = {}
    if not isinstance(selected, (ipaddress.IPv4Address, ipaddress.IPv6Address)) or not _is_ip_literal(hostname):
        extensions["sni_hostname"] = hostname.encode("ascii")
    return pinned_url, host_header, extensions


def _is_ip_literal(hostname: str) -> bool:
    try:
        ipaddress.ip_address(hostname)
        return True
    except ValueError:
        return False


async def generate(task: TaskPayload) -> dict:
    if task.model is None or task.prompt is None:
        raise ValueError("Task is missing model settings or prompt")
    model = task.model
    prompt = task.prompt
    base = await validate_provider_url(model.baseUrl)
    headers = {"Authorization": f"Bearer {model.apiKey}", "Content-Type": "application/json"}
    extensions: dict[str, bytes] = {}

    if os.getenv("NODE_ENV") == "production":
        base, host_header, extensions = await _pin_public_provider_url(base)
        headers["Host"] = host_header

    url = base if base.endswith("/chat/completions") else f"{base}/chat/completions"
    body = {
        "model": model.model,
        "messages": build_messages(task.type, prompt, task.context),
        "temperature": 0.75,
        "stream": False,
    }
    started_at = time.perf_counter()
    async with httpx.AsyncClient(
        timeout=httpx.Timeout(180.0, connect=15.0),
        trust_env=False,
        follow_redirects=False,
    ) as client:
        response = await client.post(url, headers=headers, json=body, extensions=extensions)
        response.raise_for_status()
        data = response.json()
    latency_ms = max(0, round((time.perf_counter() - started_at) * 1000))
    choices = data.get("choices") or []
    if not choices or not choices[0].get("message", {}).get("content"):
        raise ValueError("模型服务未返回有效文本")
    return {
        "text": choices[0]["message"]["content"],
        "model": data.get("model", model.model),
        "usage": data.get("usage", {}),
        "latencyMs": latency_ms,
    }
