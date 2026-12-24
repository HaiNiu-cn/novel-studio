"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";

type Plan = {
  key: string;
  name: string;
  maxActiveTasks: number;
  maxTasksPerHour: number;
  monthlyTokenLimit: number;
  availableForPurchase: boolean;
};
type Usage = {
  plan: Plan;
  periodStart: string;
  taskCount: number;
  usedTokens: number;
  reservedTokens: number;
  monthlyTokenLimit: number;
  remainingTokens: number | null;
  subscription: { status: string; currentPeriodEnd: string | null; cancelAtPeriodEnd: boolean } | null;
};

function formatTokens(value: number) {
  return new Intl.NumberFormat("zh-CN").format(value);
}

export function BillingSettings() {
  const router = useRouter();
  const [plans, setPlans] = useState<Plan[]>([]);
  const [usage, setUsage] = useState<Usage | null>(null);
  const [loading, setLoading] = useState(true);
  const [busyPlan, setBusyPlan] = useState<string | null>(null);
  const [portalBusy, setPortalBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  async function load() {
    const [planResponse, usageResponse] = await Promise.all([
      fetch("/api/billing/plans", { cache: "no-store" }),
      fetch("/api/billing/usage", { cache: "no-store" }),
    ]);
    if (planResponse.status === 401 || usageResponse.status === 401) { router.replace("/login"); return; }
    const [planData, usageData] = await Promise.all([planResponse.json(), usageResponse.json()]);
    if (!planResponse.ok) throw new Error(planData.message || "加载套餐失败");
    if (!usageResponse.ok) throw new Error(usageData.message || "加载用量失败");
    setPlans(planData);
    setUsage(usageData);
  }

  useEffect(() => {
    const checkout = new URLSearchParams(window.location.search).get("checkout");
    if (checkout === "success") setNotice("支付流程已返回，套餐状态将在支付服务商 webhook 确认后更新。");
    if (checkout === "cancelled") setNotice("你已取消本次支付。");
    load().catch((err) => setError(err instanceof Error ? err.message : "加载计费信息失败")).finally(() => setLoading(false));
  }, []);

  async function checkout(planKey: string) {
    setBusyPlan(planKey); setError("");
    try {
      const response = await fetch("/api/billing/checkout", {
        method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ planKey }),
      });
      const data = await response.json();
      if (response.status === 401) { router.replace("/login"); return; }
      if (!response.ok) throw new Error(data.message || "创建支付会话失败");
      window.location.assign(data.url);
    } catch (err) {
      setError(err instanceof Error ? err.message : "创建支付会话失败");
    } finally { setBusyPlan(null); }
  }

  async function openPortal() {
    setPortalBusy(true); setError("");
    try {
      const response = await fetch("/api/billing/portal", { method: "POST" });
      const data = await response.json();
      if (response.status === 401) { router.replace("/login"); return; }
      if (!response.ok) throw new Error(data.message || "打开订阅管理失败");
      window.location.assign(data.url);
    } catch (err) {
      setError(err instanceof Error ? err.message : "打开订阅管理失败");
    } finally { setPortalBusy(false); }
  }

  return <main className="settings-shell">
    <header className="editor-topbar"><Link href="/" className="brand"><span className="brand-mark">N</span> Novel Studio</Link><span className="breadcrumb">账户 / 套餐与用量</span><Link href="/" className="quiet">返回工作台</Link></header>
    <section className="settings-content">
      <div className="eyebrow">Plans and usage</div>
      <h1>套餐与用量。</h1>
      <p className="subtitle">套餐权限和月度 Token 额度由部署配置决定；支付通过 Stripe 托管，卡片信息不会经过 Novel Studio。</p>
      {error && <p className="form-error" role="alert">{error}</p>}
      {notice && <p className="form-success" role="status">{notice}</p>}
      {loading ? <p className="quiet">正在加载套餐与用量…</p> : <>
        {usage && <div className="settings-card">
          <h2>本月用量</h2>
          <div className="model-row"><div><strong>当前套餐：{usage.plan.name}</strong><p>{usage.taskCount} 个任务 · 已使用 {formatTokens(usage.usedTokens)} Tokens</p><small>统计周期自 {new Date(usage.periodStart).toLocaleDateString("zh-CN")} 起</small></div>
            {usage.subscription && <button className="secondary-button" disabled={portalBusy} onClick={() => void openPortal()}>{portalBusy ? "正在打开…" : "管理订阅"}</button>}
          </div>
          <div className="usage-meter"><div className="usage-meter-track"><span style={{ width: usage.monthlyTokenLimit > 0 ? `${Math.min(100, (usage.usedTokens + usage.reservedTokens) / usage.monthlyTokenLimit * 100)}%` : "0%" }} /></div>
            <p>{usage.monthlyTokenLimit > 0 ? `已使用及预留 ${formatTokens(usage.usedTokens + usage.reservedTokens)} / ${formatTokens(usage.monthlyTokenLimit)} Tokens` : "当前套餐未设置月度 Token 上限"}{usage.reservedTokens ? `（其中预留 ${formatTokens(usage.reservedTokens)}）` : ""}</p>
          </div>
          <p className="quiet">并发任务上限：{usage.plan.maxActiveTasks} · 每小时任务上限：{usage.plan.maxTasksPerHour}</p>
          {usage.subscription && <p className="quiet">订阅状态：{usage.subscription.status}{usage.subscription.currentPeriodEnd ? ` · 当前周期结束 ${new Date(usage.subscription.currentPeriodEnd).toLocaleDateString("zh-CN")}` : ""}{usage.subscription.cancelAtPeriodEnd ? " · 周期结束时取消" : ""}</p>}
        </div>}
        <div className="settings-card">
          <h2>可用套餐</h2>
          {plans.map((plan) => <div className="model-row" key={plan.key}>
            <div><strong>{plan.name}{usage?.plan.key === plan.key ? " · 当前套餐" : ""}</strong><p>并发 {plan.maxActiveTasks} 个 · 每小时 {plan.maxTasksPerHour} 个任务</p><small>{plan.monthlyTokenLimit > 0 ? `每月 ${formatTokens(plan.monthlyTokenLimit)} Tokens` : "无月度 Token 上限"}</small></div>
            {plan.key !== "free" && <button className="small-button" disabled={!plan.availableForPurchase || usage?.plan.key === plan.key || Boolean(usage?.subscription && ["active", "trialing", "past_due", "incomplete"].includes(usage.subscription.status)) || busyPlan !== null} onClick={() => void checkout(plan.key)}>{busyPlan === plan.key ? "正在跳转…" : usage?.subscription && ["active", "trialing", "past_due", "incomplete"].includes(usage.subscription.status) ? "请在订阅管理中调整" : plan.availableForPurchase ? "订阅此套餐" : "暂未开放"}</button>}
          </div>)}
          {!plans.some((plan) => plan.availableForPurchase) && <p className="quiet">付费套餐尚未配置。配置 Stripe Price ID 与对应套餐额度后，将自动显示可订阅套餐。</p>}
        </div>
      </>}
    </section>
  </main>;
}
