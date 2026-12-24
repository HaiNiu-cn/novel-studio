# Novel Studio Local Bridge

Local Bridge lets the cloud-hosted Novel Studio queue send generation jobs to Ollama or vLLM running on your own computer. The bridge makes outbound HTTPS requests to Novel Studio and connects only to loopback model endpoints; the cloud API never connects to your private network.

## Requirements

- Python 3.11+
- A running Ollama or vLLM server on the same computer
- A Novel Studio account and a bridge token created under Settings → Local Bridge

## Install

From the repository root:

```bash
python -m venv .venv
# Windows PowerShell: .venv\\Scripts\\Activate.ps1
# macOS / Linux: source .venv/bin/activate
pip install -e apps/local-bridge
```

## Configure

Set the API URL and the one-time bridge token shown when you create a bridge in Novel Studio:

```bash
export NOVEL_STUDIO_API_URL="https://your-novel-studio.example.com"
export NOVEL_STUDIO_BRIDGE_TOKEN="paste-the-token-once"
novel-studio-bridge
```

Windows PowerShell:

```powershell
$env:NOVEL_STUDIO_API_URL = "https://your-novel-studio.example.com"
$env:NOVEL_STUDIO_BRIDGE_TOKEN = "paste-the-token-once"
novel-studio-bridge
```

The bridge token is stored hashed on the server. Save it in a local secret manager or environment variable; it is not shown again after creation. Revoke the bridge in settings if the token is lost or exposed.

## Add a local model in Novel Studio

- **Ollama**: provider `ollama`, base URL `http://127.0.0.1:11434`, model name exactly as shown by `ollama list`.
- **vLLM**: provider `vllm`, base URL such as `http://127.0.0.1:8000/v1`, model name matching the model served by vLLM. An API key is optional and is used only by the local bridge when calling vLLM.

Use loopback addresses only (`127.0.0.1` or `::1`). LAN, public, hostname-based, and HTTPS model URLs are intentionally rejected for local providers. Cloud model configurations continue to require the existing public HTTPS policy.

## Operation and safety

- The bridge polls for tasks belonging only to the account that created its token.
- Refreshing or revoking a bridge token immediately blocks future claims and completions.
- Local model traffic and API keys remain on the local computer; only prompts, context, and generated results pass through the authenticated Novel Studio API.
- A claimed task is made available again if its bridge stops responding for fifteen minutes.
- Do not share bridge tokens. Do not expose Ollama or vLLM ports to the public internet.
