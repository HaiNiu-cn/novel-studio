"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";

type Bridge = { id: string; name: string; lastSeenAt: string | null; createdAt: string };
type CreatedBridge = Bridge & { token: string };

export function BridgeSettings() {
  const router = useRouter();
  const [bridges, setBridges] = useState<Bridge[]>([]);
  const [name, setName] = useState("我的本地电脑");
  const [created, setCreated] = useState<CreatedBridge | null>(null);
  const [busy, setBusy] = useState(false);
  const [revokingId, setRevokingId] = useState<string | null>(null);
  const [error, setError] = useState("");
  const [copied, setCopied] = useState(false);

  async function load() {
    const response = await fetch("/api/bridges", { cache: "no-store" });
    if (response.status === 401) { router.replace("/login"); return; }
    const data = await response.json();
    if (!response.ok) throw new Error(data.message || "加载 Bridge 列表失败");
    setBridges(data);
  }

  useEffect(() => {
    load().catch((err) => setError(err instanceof Error ? err.message : "加载 Bridge 列表失败"));
  }, []);

  async function create() {
    setBusy(true); setError(""); setCreated(null); setCopied(false);
    try {
      const response = await fetch("/api/bridges", {
        method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ name }),
      });
      const data = await response.json();
      if (response.status === 401) { router.replace("/login"); return; }
      if (!response.ok) throw new Error(data.message || "创建 Bridge 失败");
      setCreated(data);
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : "创建 Bridge 失败");
    } finally { setBusy(false); }
  }

  async function revoke(bridge: Bridge) {
    if (!window.confirm("撤销后，该设备将无法再领取或提交本地模型任务。确定继续吗？")) return;
    setRevokingId(bridge.id); setError("");
    try {
      const response = await fetch(`/api/bridges/${encodeURIComponent(bridge.id)}`, { method: "DELETE" });
      const data = await response.json();
      if (response.status === 401) { router.replace("/login"); return; }
      if (!response.ok) throw new Error(data.message || "撤销 Bridge 失败");
      setBridges((current) => current.filter((item) => item.id !== bridge.id));
      if (created?.id === bridge.id) setCreated(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : "撤销 Bridge 失败");
    } finally { setRevokingId(null); }
  }

  async function copyToken() {
    if (!created) return;
    await navigator.clipboard.writeText(created.token);
    setCopied(true);
  }

  return <main className="settings-shell">
    <header className="editor-topbar"><Link href="/" className="brand"><span className="brand-mark">N</span> Novel Studio</Link><span className="breadcrumb">设置 / Local Bridge</span><Link href="/" className="quiet">返回工作台</Link></header>
    <section className="settings-content">
      <div className="eyebrow">Local inference bridge</div>
      <h1>让本地模型接入创作工作流。</h1>
      <p className="subtitle">Local Bridge 在你的电脑上运行，主动连接 Novel Studio 并领取任务。云端服务不会主动访问你的本机或局域网。</p>
      <div className="settings-card">
        <h2>已连接的 Bridge</h2>
        {bridges.length ? bridges.map((bridge) => <div className="model-row" key={bridge.id}>
          <div><strong>{bridge.name}</strong><p>状态：{bridge.lastSeenAt && Date.now() - new Date(bridge.lastSeenAt).getTime() < 120_000 ? "在线" : "离线"} · 最近活动：{bridge.lastSeenAt ? new Date(bridge.lastSeenAt).toLocaleString("zh-CN") : "尚未连接"}</p><small>创建于 {new Date(bridge.createdAt).toLocaleString("zh-CN")}</small></div>
          <button className="text-button" disabled={revokingId !== null} onClick={() => void revoke(bridge)}>{revokingId === bridge.id ? "撤销中…" : "撤销"}</button>
        </div>) : <p className="quiet">尚未创建本地 Bridge。</p>}
      </div>
      <div className="settings-card settings-form">
        <h2>创建本地 Bridge 凭据</h2>
        <label>设备名称<input value={name} onChange={(event) => setName(event.target.value)} maxLength={80} /></label>
        <button className="primary-button" disabled={busy || !name.trim()} onClick={() => void create()}>{busy ? "创建中…" : "生成 Bridge Token"}</button>
        {created && <div className="bridge-token-panel">
          <p className="form-success">Bridge 凭据已创建。Token 只显示这一次，请立即复制并保存。</p>
          <code>{created.token}</code>
          <button className="secondary-button" onClick={() => void copyToken()}>{copied ? "已复制" : "复制 Token"}</button>
          <p className="quiet">在本地安装 apps/local-bridge，然后设置 NOVEL_STUDIO_API_URL 和 NOVEL_STUDIO_BRIDGE_TOKEN 环境变量并运行 novel-studio-bridge。</p>
        </div>}
        {error && <p className="form-error" role="alert">{error}</p>}
      </div>
      <div className="settings-card">
        <h2>支持的本地推理服务</h2>
        <div className="model-row"><div><strong>Ollama</strong><p>默认地址：http://127.0.0.1:11434</p><small>模型名称使用 ollama list 显示的名称。</small></div></div>
        <div className="model-row"><div><strong>vLLM</strong><p>常见地址：http://127.0.0.1:8000/v1</p><small>兼容 OpenAI Chat Completions API，可选配置 API Key。</small></div></div>
        <p className="quiet">本地模型配置仅允许 127.0.0.1 或 ::1 回环地址。请勿将 Ollama 或 vLLM 服务端口暴露到公网。</p>
      </div>
    </section>
  </main>;
}
