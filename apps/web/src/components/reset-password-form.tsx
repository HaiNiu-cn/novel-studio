"use client";

import { FormEvent, useState } from "react";
import Link from "next/link";

export function ResetPasswordForm({ token }: { token: string }) {
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (password !== confirm) { setError("两次输入的密码不一致"); return; }
    setBusy(true); setError(""); setMessage("");
    try {
      const response = await fetch("/api/auth/password-reset/confirm", {
        method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ token, password }),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.message || "密码重置失败");
      setMessage(data.message || "密码已重置，请重新登录。");
    } catch (err) {
      setError(err instanceof Error ? err.message : "密码重置失败");
    } finally { setBusy(false); }
  }

  return <main className="auth-shell"><section className="auth-card">
    <Link href="/login" className="brand auth-brand"><span className="brand-mark">N</span> Novel Studio</Link>
    <div className="eyebrow">Reset password</div><h1>设置新密码。</h1>
    {!token ? <p className="form-error">恢复链接无效，请重新申请。</p> : <form className="auth-form" onSubmit={submit}>
      <label>新密码<input type="password" value={password} onChange={(event) => setPassword(event.target.value)} required minLength={8} maxLength={72} autoComplete="new-password" /></label>
      <label>确认新密码<input type="password" value={confirm} onChange={(event) => setConfirm(event.target.value)} required minLength={8} maxLength={72} autoComplete="new-password" /></label>
      {error && <p className="form-error" role="alert">{error}</p>}
      {message && <p className="form-success" role="status">{message}</p>}
      <button className="primary-button" disabled={busy || Boolean(message)}>{busy ? "正在重置…" : "重置密码"}</button>
    </form>}
    <p className="auth-switch"><Link href="/login">返回登录</Link></p>
  </section></main>;
}
