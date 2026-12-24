"use client";

import { FormEvent, useState } from "react";
import Link from "next/link";

export function ForgotPasswordForm() {
  const [email, setEmail] = useState("");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true); setMessage(""); setError("");
    try {
      const response = await fetch("/api/auth/password-reset/request", {
        method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ email }),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.message || "暂时无法发送恢复邮件");
      setMessage(data.message || "如果该邮箱已注册，你将收到一封账户恢复邮件。");
    } catch (err) {
      setError(err instanceof Error ? err.message : "请求失败，请稍后重试");
    } finally { setBusy(false); }
  }

  return <main className="auth-shell"><section className="auth-card">
    <Link href="/login" className="brand auth-brand"><span className="brand-mark">N</span> Novel Studio</Link>
    <div className="eyebrow">Account recovery</div><h1>找回你的账户。</h1>
    <p className="subtitle">输入注册邮箱。如果账户存在且邮件服务已配置，我们会发送一条限时恢复链接。</p>
    <form className="auth-form" onSubmit={submit}>
      <label>注册邮箱<input type="email" value={email} onChange={(event) => setEmail(event.target.value)} required autoComplete="email" /></label>
      {error && <p className="form-error" role="alert">{error}</p>}
      {message && <p className="form-success" role="status">{message}</p>}
      <button className="primary-button" disabled={busy}>{busy ? "正在发送…" : "发送恢复邮件"}</button>
    </form>
    <p className="auth-switch"><Link href="/login">返回登录</Link></p>
  </section></main>;
}
