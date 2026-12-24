"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";

type AuditEntry = {
  id: string;
  action: string;
  resourceType: string | null;
  resourceId: string | null;
  statusCode: number;
  ipAddress: string | null;
  userAgent: string | null;
  metadata: { durationMs?: number } | null;
  createdAt: string;
};

export function AuditLogSettings() {
  const router = useRouter();
  const [entries, setEntries] = useState<AuditEntry[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  useEffect(() => {
    fetch("/api/audit-logs", { cache: "no-store" })
      .then(async (response) => {
        const data = await response.json();
        if (response.status === 401) { router.replace("/login"); return; }
        if (!response.ok) throw new Error(data.message || "加载审计记录失败");
        setEntries(data);
      })
      .catch((err) => setError(err instanceof Error ? err.message : "加载审计记录失败"))
      .finally(() => setLoading(false));
  }, [router]);

  return <main className="settings-shell">
    <header className="editor-topbar"><Link href="/" className="brand"><span className="brand-mark">N</span> Novel Studio</Link><span className="breadcrumb">管理 / 操作审计</span><Link href="/" className="quiet">返回工作台</Link></header>
    <section className="settings-content">
      <div className="eyebrow">Security and transparency</div>
      <h1>操作审计记录。</h1>
      <p className="subtitle">展示最近 100 条已登录账户的写入操作。为保护作品隐私，审计记录不保存正文、密码、API Key 或请求体。</p>
      <div className="settings-card">
        <h2>最近操作</h2>
        {error && <p className="form-error" role="alert">{error}</p>}
        {loading ? <p className="quiet">正在加载审计记录…</p> : entries.length ? entries.map((entry) => <div className="model-row" key={entry.id}>
          <div>
            <strong>{entry.action}</strong>
            <p>{entry.resourceType || "资源"}{entry.resourceId ? ` · ${entry.resourceId}` : ""} · HTTP {entry.statusCode}</p>
            <small>{new Date(entry.createdAt).toLocaleString("zh-CN")} · {entry.ipAddress || "未知 IP"}{entry.metadata?.durationMs != null ? ` · ${entry.metadata.durationMs} ms` : ""}</small>
            <small>{entry.userAgent || "未知设备"}</small>
          </div>
        </div>) : <p className="quiet">暂时没有可展示的操作记录。</p>}
      </div>
    </section>
  </main>;
}
