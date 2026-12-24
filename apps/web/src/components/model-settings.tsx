"use client";

import { FormEvent, useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";

type ModelConfig = { id: string; name: string; provider: string; baseUrl: string; model: string; inputPricePerMillion: string | number | null; outputPricePerMillion: string | number | null; isDefault: boolean };

export function ModelSettings() {
  const router = useRouter();
  const [models, setModels] = useState<ModelConfig[]>([]);
  const [name, setName] = useState("默认模型");
  const [provider, setProvider] = useState("openai-compatible");
  const [baseUrl, setBaseUrl] = useState("https://api.openai.com/v1");
  const [model, setModel] = useState("gpt-4o-mini");
  const [apiKey, setApiKey] = useState("");
  const [inputPricePerMillion, setInputPricePerMillion] = useState("");
  const [outputPricePerMillion, setOutputPricePerMillion] = useState("");
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editInputPrice, setEditInputPrice] = useState("");
  const [editOutputPrice, setEditOutputPrice] = useState("");
  const [priceSaving, setPriceSaving] = useState(false);
  const [isDefault, setIsDefault] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");
  const [testing, setTesting] = useState(false);
  const [connectionMessage, setConnectionMessage] = useState("");
  const [connectionOk, setConnectionOk] = useState<boolean | null>(null);

  async function load() {
    const response = await fetch("/api/models", { cache: "no-store" });
    if (response.status === 401) { router.replace("/login"); return; }
    const data = await response.json();
    if (!response.ok) throw new Error(data.message || "模型配置加载失败");
    setModels(data);
  }
  useEffect(() => { load().catch((e) => setError(e instanceof Error ? e.message : "加载失败")); }, []);

  async function savePrices(id: string) {
    setPriceSaving(true); setError(""); setSuccess("");
    try {
      const response = await fetch(`/api/models/${encodeURIComponent(id)}`, {
        method: "PATCH", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          inputPricePerMillion: editInputPrice.trim() ? Number(editInputPrice) : null,
          outputPricePerMillion: editOutputPrice.trim() ? Number(editOutputPrice) : null,
        }),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.message || "价格更新失败");
      setSuccess("模型价格已更新；此前任务仍使用创建时保存的价格快照。");
      setEditingId(null);
      await load();
    } catch (e) { setError(e instanceof Error ? e.message : "价格更新失败"); }
    finally { setPriceSaving(false); }
  }

  async function testConnection() {
    setTesting(true); setConnectionMessage(""); setConnectionOk(null); setError("");
    try {
      if (provider === "ollama" || provider === "vllm") {
        const endpoint = baseUrl.replace(/\\/$/, "") + (provider === "ollama" ? "/api/tags" : "/models");
        const headers: Record<string, string> = {};
        if (provider === "vllm" && apiKey) headers.Authorization = `Bearer ${apiKey}`;
        const localResponse = await fetch(endpoint, { headers, cache: "no-store" });
        if (!localResponse.ok) throw new Error(`本地模型服务返回 HTTP ${localResponse.status}`);
        const localData = await localResponse.json();
        const modelCount = provider === "ollama" ? (Array.isArray(localData.models) ? localData.models.length : 0) : (Array.isArray(localData.data) ? localData.data.length : 0);
        setConnectionOk(true);
        setConnectionMessage(`本地服务连接成功，发现 ${modelCount} 个模型。请确认模型名称填写正确。`);
        return;
      }
      const response = await fetch("/api/models/test-connection", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ provider, baseUrl, model, apiKey }),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.message || "连接测试失败");
      setConnectionOk(Boolean(data.success));
      setConnectionMessage(data.message || (data.success ? "模型服务连接成功" : "模型服务连接失败"));
    } catch (e) {
      setConnectionOk(false); setConnectionMessage(e instanceof Error ? e.message : "连接测试失败");
    } finally { setTesting(false); }
  }
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); setBusy(true); setError(""); setSuccess("");
    try {
      const response = await fetch("/api/models", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name, provider, baseUrl, model, ...(apiKey ? { apiKey } : {}), isDefault, ...(inputPricePerMillion.trim() ? { inputPricePerMillion: Number(inputPricePerMillion) } : {}), ...(outputPricePerMillion.trim() ? { outputPricePerMillion: Number(outputPricePerMillion) } : {}) }),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.message || "保存失败");
      setApiKey(""); setSuccess("模型配置已安全保存，API Key 不会再次显示。"); await load();
    } catch (e) { setError(e instanceof Error ? e.message : "保存失败"); }
    finally { setBusy(false); }
  }

  return <main className="settings-shell">
    <header className="editor-topbar"><Link href="/" className="brand"><span className="brand-mark">N</span> Novel Studio</Link><span className="breadcrumb">设置 / 模型连接</span><Link href="/" className="quiet">返回工作台</Link></header>
    <section className="settings-content">
      <div className="eyebrow">Model connections</div><h1>连接你的 AI 模型。</h1>
      <p className="subtitle">支持 OpenAI 兼容接口。密钥会在服务端加密保存，不会发送给浏览器以外的第三方。</p>
      <div className="settings-card"><h2>已配置模型</h2>
        {models.length ? models.map((item) => <div className="model-row" key={item.id}><div><strong>{item.name}</strong><p>{item.provider} · {item.model}</p><small>{item.baseUrl}</small><small>输入：{item.inputPricePerMillion ?? "未设置"} USD / 百万 tokens · 输出：{item.outputPricePerMillion ?? "未设置"} USD / 百万 tokens</small>{editingId === item.id && <div className="model-price-editor"><label>输入价格（USD / 百万 tokens）<input type="number" min="0" max="999999.999999" step="0.000001" value={editInputPrice} onChange={(e) => setEditInputPrice(e.target.value)} /></label><label>输出价格（USD / 百万 tokens）<input type="number" min="0" max="999999.999999" step="0.000001" value={editOutputPrice} onChange={(e) => setEditOutputPrice(e.target.value)} /></label><p className="quiet">留空将清除该项价格，并停止计算相应任务的费用估算。</p><button type="button" className="secondary-button" disabled={priceSaving} onClick={() => void savePrices(item.id)}>{priceSaving ? "保存中…" : "保存价格"}</button><button type="button" className="text-button" disabled={priceSaving} onClick={() => setEditingId(null)}>取消</button></div>}</div><div>{item.isDefault && <span className="model-default">默认模型</span>}<button type="button" className="text-button" disabled={priceSaving} onClick={() => { setEditingId(editingId === item.id ? null : item.id); setEditInputPrice(item.inputPricePerMillion == null ? "" : String(item.inputPricePerMillion)); setEditOutputPrice(item.outputPricePerMillion == null ? "" : String(item.outputPricePerMillion)); }}>调整价格</button></div></div>) : <p className="quiet">暂未配置模型。</p>}
      </div>
      <form className="settings-card settings-form" onSubmit={submit}>
        <h2>添加模型服务</h2>
        <label>模型服务类型<select value={provider} onChange={(e) => { const next = e.target.value; setProvider(next); setBaseUrl(next === "ollama" ? "http://127.0.0.1:11434" : next === "vllm" ? "http://127.0.0.1:8000/v1" : "https://api.openai.com/v1"); setApiKey(""); setModel(next === "ollama" ? "llama3.1" : next === "vllm" ? "your-model-name" : "gpt-4o-mini"); setConnectionMessage(""); setConnectionOk(null); }}><option value="openai-compatible">云端 OpenAI 兼容 API</option><option value="ollama">本地 Ollama（Local Bridge）</option><option value="vllm">本地 vLLM（Local Bridge）</option></select></label>
        <label>配置名称<input value={name} onChange={(e) => setName(e.target.value)} required maxLength={80} /></label>
        <label>API Base URL<input type="url" value={baseUrl} onChange={(e) => setBaseUrl(e.target.value)} required placeholder="https://api.example.com/v1" /></label>
        <label>模型名称<input value={model} onChange={(e) => setModel(e.target.value)} required maxLength={120} placeholder="模型服务商提供的 model id" /></label>
        <label>输入价格（USD / 百万 tokens，可选）<input type="number" min="0" max="999999.999999" step="0.000001" value={inputPricePerMillion} onChange={(e) => setInputPricePerMillion(e.target.value)} placeholder="例如 0.15" /></label>
        <label>输出价格（USD / 百万 tokens，可选）<input type="number" min="0" max="999999.999999" step="0.000001" value={outputPricePerMillion} onChange={(e) => setOutputPricePerMillion(e.target.value)} placeholder="例如 0.60" /></label>
        <p className="quiet">价格由你根据服务商当前报价填写；留空则只记录 Token 用量，不估算费用。历史任务会保留提交时的价格快照。</p>
        <label>API Key{provider !== "openai-compatible" && <span className="quiet">（本地 Ollama 无需填写；vLLM 按需填写）</span>}<input type="password" value={apiKey} onChange={(e) => setApiKey(e.target.value)} required={provider === "openai-compatible"} minLength={provider === "openai-compatible" ? 8 : 0} maxLength={500} autoComplete="off" placeholder={provider === "openai-compatible" ? "输入云端模型 API Key" : "可选，仅用于本地 vLLM"} /></label>
        <button type="button" className="secondary-button" onClick={() => void testConnection()} disabled={testing || (provider === "openai-compatible" && !apiKey) || !baseUrl || !model}>{testing ? "正在测试连接…" : "测试模型连接"}</button>
        {connectionMessage && <p className={connectionOk ? "form-success" : "form-error"} role="status">{connectionMessage}</p>}
        <label className="checkbox-label"><input type="checkbox" checked={isDefault} onChange={(e) => setIsDefault(e.target.checked)} />设为默认模型</label>
        {error && <p className="form-error">{error}</p>}{success && <p className="form-success">{success}</p>}
        <button className="primary-button" disabled={busy || (provider === "openai-compatible" && !apiKey)}>{busy ? "保存中…" : "保存模型配置"}</button>
      </form>
      <p className="quiet">云端模型使用公网 HTTPS。Ollama / vLLM 仅允许 127.0.0.1 或 ::1 回环地址，并由 Local Bridge 在你的电脑上领取任务；请先在「Local Bridge」页面创建凭据并运行本地客户端。</p>
    </section>
  </main>;
}
