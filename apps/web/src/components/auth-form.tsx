"use client";

import { FormEvent, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";

export function AuthForm({ mode }: { mode: "login" | "register" }) {
  const router = useRouter();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [displayName, setDisplayName] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const isRegister = mode === "register";

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true);
    setError("");
    try {
      const response = await fetch(`/api/auth/${mode}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email, password, ...(isRegister ? { displayName } : {}) }),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.message || "操作失败，请稍后重试");
      router.replace("/");
      router.refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : "网络连接失败");
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className="auth-shell">
      <section className="auth-card">
        <Link href="/" className="brand auth-brand"><span className="brand-mark">N</span> Novel Studio</Link>
        <div className="eyebrow">{isRegister ? "Create your account" : "Welcome back"}</div>
        <h1>{isRegister ? "开启你的创作旅程。" : "继续写下去。"}</h1>
        <p className="subtitle">{isRegister ? "创建账号，保存你的作品与创作进度。" : "登录后继续管理作品、章节与创作任务。"}</p>
        <form className="auth-form" onSubmit={submit}>
          {isRegister && <label>显示名称<input value={displayName} onChange={(e) => setDisplayName(e.target.value)} maxLength={40} placeholder="怎么称呼你" /></label>}
          <label>邮箱<input type="email" value={email} onChange={(e) => setEmail(e.target.value)} required autoComplete="email" placeholder="you@example.com" /></label>
          <label>密码<input type="password" value={password} onChange={(e) => setPassword(e.target.value)} required minLength={8} maxLength={72} autoComplete={isRegister ? "new-password" : "current-password"} placeholder="至少 8 位字符" /></label>
          {error && <p className="form-error" role="alert">{error}</p>}
          <button className="primary-button" disabled={busy}>{busy ? "请稍候…" : isRegister ? "创建账号" : "登录"}</button>
        </form>
        <p className="auth-switch">{isRegister ? "已经有账号？" : "还没有账号？"} <Link href={isRegister ? "/login" : "/register"}>{isRegister ? "直接登录" : "创建账号"}</Link></p>
        {!isRegister && <p className="auth-switch"><Link href="/forgot-password">忘记密码？</Link></p>}
        <p className="auth-footnote">目前为早期版本。请勿使用与其他重要账户相同的密码。</p>
      </section>
    </main>
  );
}
