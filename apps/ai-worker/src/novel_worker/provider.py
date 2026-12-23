import httpx
from .prompts import build_messages
from .schemas import TaskPayload

async def generate(task: TaskPayload) -> dict:
    base = task.model.baseUrl.rstrip("/")
    url = base if base.endswith("/chat/completions") else f"{base}/chat/completions"
    headers = {"Authorization": f"Bearer {task.model.apiKey}", "Content-Type": "application/json"}
    body = {
        "model": task.model.model,
        "messages": build_messages(task.type, task.prompt, task.context),
        "temperature": 0.75,
        "stream": False,
    }
    timeout = httpx.Timeout(180.0, connect=15.0)
    async with httpx.AsyncClient(timeout=timeout) as client:
        response = await client.post(url, headers=headers, json=body)
        response.raise_for_status()
        data = response.json()
    choices = data.get("choices") or []
    if not choices or not choices[0].get("message", {}).get("content"):
        raise ValueError("模型服务未返回有效文本")
    return {
        "text": choices[0]["message"]["content"],
        "model": data.get("model", task.model.model),
        "usage": data.get("usage", {}),
    }
