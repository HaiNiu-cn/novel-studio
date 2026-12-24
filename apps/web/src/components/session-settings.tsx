"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";

type Session = {
  id: string;
  userAgent: string | null;
  ipAddress: string | null;
  createdAt: string;
  lastUsedAt: string;
  expiresAt: string;
};

export function SessionSettings() {
  const router = useRouter();
  const [sessions, setSessions] = useState<Session[]>([]);
  const [loading, setLoading] = useState(true);
  const [revokingId, setRevokingId] = useState<string | null>(null);
  const [error, setError] = useState("");

  async function load() {
    const response = await fetch("/api/auth/sessions", { cache: "no-store" });
    if (response.status === 401) { router.replace("/login"); return; }
    const data = await response.json();
    if (!response.ok) throw new Error(data.message || "加载会话失败");
    setSessions(data);
  }

  useEffect(() => {
    load().catch((err) => setError(err instanceof Error ? err.message : "加载会话失败")).finally(() => setLoading(false));
  }, []);

  async function revoke(session: Session) {
    if (!window.confirm("确定撤销这个设备的登录会话吗？该设备下次请求将需要重新登录。")) return;
    setRevokingId(session.id);
    setError("");
    try {
      const response = await fetch(`/api/auth/sessions/${encodeURIComponent(session.id)}`, { method: "DELETE" });
      const data = await response.json();
      if (response.status === 401) { router.replace("/login"); return; }
      if (!response.ok) throw new Error(data.message || "撤销会话失败");
      setSessions((current) => current.filter((item) => item.id !== session.id));
    } catch (err) {
      setError(err instanceof Error ? err.message : "撤销会话失败");
    } finally {
      setRevokingId(null);
    }
  }

  return <main className="settings-shell">
    <header className="editor-topbar"><Link href="/" className="brand"><span className="brand-mark">N</span> Novel Studio</Link><span className="breadcrumb">设置 / 登录会话</span><Link href="/" className="quiet">返回工作台</Link></header>
    <section className="settings-content">
      <div className="eyebrow">Account security</div>
      <h1>管理登录设备。</h1>
      <p className="subtitle">查看当前有效的登录会话，并撤销不再使用或不认识的设备。刷新凭据会定期轮换。</p>
      <div className="settings-card">
        <h2>有效会话</h2>
        {error && <p className="form-error" role="alert">{error}</p>}
        {loading ? <p className="quiet">正在加载会话…</p> : sessions.length ? sessions.map((session) => <div className="model-row" key={session.id}>
          <div>
            <strong>{session.userAgent || "未知设备"}</strong>
            <p>IP：{session.ipAddress || "未知"}</p>
            <small>最近活动：{new Date(session.lastUsedAt).toLocaleString("zh-CN")}</small>
            <small>创建：{new Date(session.createdAt).toLocaleString("zh-CN")} · 到期：{new Date(session.expiresAt).toLocaleString("zh-CN")}</small>
          </div>
          <button className="text-button" disabled={revokingId !== null} onClick={() => void revoke(session)}>
            {revokingId === session.id ? "撤销中…" : "撤销会话"}
          </button>
        </div>) : <p className="quiet">当前没有其他有效会话。</p>}
      </div>
      <p className="quiet">退出登录会撤销账户下所有刷新会话，并使现有访问令牌失效。</p>
    </section>
  </main>;
}
