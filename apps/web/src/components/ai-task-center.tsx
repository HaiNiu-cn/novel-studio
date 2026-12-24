"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";

type TaskStatus = "QUEUED" | "RUNNING" | "COMPLETED" | "FAILED" | "CANCELLED";
type Task = {
  id: string;
  type: "CONTINUE" | "POLISH" | "EXPAND" | string;
  status: TaskStatus;
  progress: number;
  phase: string;
  providerModel: string | null;
  promptTokens: number | null;
  completionTokens: number | null;
  totalTokens: number | null;
  latencyMs: number | null;
  estimatedCostUsd: string | number | null;
  output: { text?: string } | null;
  error: string | null;
  retryCount: number;
  createdAt: string;
  startedAt: string | null;
  completedAt: string | null;
};
type UsageSummary = { taskCount: number; promptTokens: number; completionTokens: number; totalTokens: number; estimatedCostUsd: string | null; pricedTaskCount: number };
type Filter = "ALL" | "ACTIVE" | "COMPLETED" | "FAILED";
type TaskDetail = { input: { prompt?: string; context?: string } | null; output: { text?: string } | null; error: string | null };

const statusLabels: Record<TaskStatus, string> = {
  QUEUED: "排队中", RUNNING: "生成中", COMPLETED: "已完成", FAILED: "失败", CANCELLED: "已取消",
};
const typeLabels: Record<string, string> = { CONTINUE: "续写", POLISH: "润色", EXPAND: "扩写", CONSISTENCY_CHECK: "一致性检查" };

export function AiTaskCenter() {
  const router = useRouter();
  const [tasks, setTasks] = useState<Task[]>([]);
  const [usage, setUsage] = useState<UsageSummary | null>(null);
  const [filter, setFilter] = useState<Filter>("ALL");
  const [loading, setLoading] = useState(true);
  const [actionId, setActionId] = useState<string | null>(null);
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [taskDetails, setTaskDetails] = useState<Record<string, TaskDetail>>({});
  const [detailLoadingId, setDetailLoadingId] = useState<string | null>(null);
  const [error, setError] = useState("");

  const loadTasks = useCallback(async (showLoading = false) => {
    if (showLoading) setLoading(true);
    try {
      const response = await fetch("/api/ai-tasks", { cache: "no-store" });
      if (response.status === 401) { router.replace("/login"); return; }
      const data = await response.json();
      if (!response.ok) throw new Error(data.message || "任务记录加载失败");
      setTasks(data);
      setError("");
    } catch (err) {
      setError(err instanceof Error ? err.message : "任务记录加载失败");
    } finally {
      if (showLoading) setLoading(false);
    }
  }, [router]);

  const loadUsageSummary = useCallback(async () => {
    try {
      const response = await fetch("/api/ai-tasks/usage", { cache: "no-store" });
      if (response.status === 401) { router.replace("/login"); return; }
      const data = await response.json();
      if (!response.ok) throw new Error(data.message || "用量统计加载失败");
      setUsage(data);
    } catch (err) {
      setError(err instanceof Error ? err.message : "用量统计加载失败");
    }
  }, [router]);

  useEffect(() => { void loadTasks(true); void loadUsageSummary(); }, [loadTasks, loadUsageSummary]);

  const hasActiveTasks = tasks.some((task) => task.status === "QUEUED" || task.status === "RUNNING");
  useEffect(() => {
    if (!hasActiveTasks) return;
    const timer = window.setInterval(() => { void loadTasks(); void loadUsageSummary(); }, 5000);
    return () => window.clearInterval(timer);
  }, [hasActiveTasks, loadTasks, loadUsageSummary]);

  const counts = useMemo(() => ({
    ALL: tasks.length,
    ACTIVE: tasks.filter((task) => task.status === "QUEUED" || task.status === "RUNNING").length,
    COMPLETED: tasks.filter((task) => task.status === "COMPLETED").length,
    FAILED: tasks.filter((task) => task.status === "FAILED" || task.status === "CANCELLED").length,
  }), [tasks]);

  const visibleTasks = useMemo(() => tasks.filter((task) => {
    if (filter === "ACTIVE") return task.status === "QUEUED" || task.status === "RUNNING";
    if (filter === "COMPLETED") return task.status === "COMPLETED";
    if (filter === "FAILED") return task.status === "FAILED" || task.status === "CANCELLED";
    return true;
  }), [filter, tasks]);

  async function toggleTaskDetails(task: Task) {
    if (expandedId === task.id) { setExpandedId(null); return; }
    setExpandedId(task.id);
    if (taskDetails[task.id]) return;
    setDetailLoadingId(task.id);
    try {
      const response = await fetch(`/api/ai-tasks/${encodeURIComponent(task.id)}`, { cache: "no-store" });
      if (response.status === 401) { router.replace("/login"); return; }
      const data = await response.json();
      if (!response.ok) throw new Error(data.message || "任务详情加载失败");
      setTaskDetails((current) => ({ ...current, [task.id]: data }));
    } catch (err) {
      setError(err instanceof Error ? err.message : "任务详情加载失败");
      setExpandedId(null);
    } finally { setDetailLoadingId(null); }
  }
  async function updateTask(task: Task, action: "cancel" | "retry") {
    setActionId(task.id); setError("");
    try {
      const response = await fetch(`/api/ai-tasks/${encodeURIComponent(task.id)}/${action}`, { method: "POST" });
      const data = await response.json();
      if (!response.ok) throw new Error(data.message || (action === "cancel" ? "取消任务失败" : "重试任务失败"));
      if (action === "retry" && !data.retried) {
        throw new Error(data.retryLimitReached ? "该任务已达到最多 3 次重试次数。" : "任务状态已变化，请刷新后再试。");
      }
      await Promise.all([loadTasks(), loadUsageSummary()]);
    } catch (err) {
      setError(err instanceof Error ? err.message : "任务操作失败");
    } finally {
      setActionId(null);
    }
  }

  return <section id="tasks" className="task-center">
    <div className="section-head"><div><h2>AI 任务记录</h2><p className="quiet">最近 50 条任务，运行中的任务会自动刷新状态。</p></div><button className="text-button" onClick={() => { void loadTasks(true); void loadUsageSummary(); }} disabled={loading}>刷新</button></div>
    {error && <p className="form-error" role="alert">{error}</p>}
    {usage && <div className="usage-summary" aria-label="累计 AI 用量统计">
      <div><span>累计任务</span><strong>{usage.taskCount.toLocaleString("zh-CN")}</strong></div>
      <div><span>累计 Token</span><strong>{usage.totalTokens.toLocaleString("zh-CN")}</strong><small>输入 {usage.promptTokens.toLocaleString("zh-CN")} · 输出 {usage.completionTokens.toLocaleString("zh-CN")}</small></div>
      <div><span>预估总费用</span><strong>{usage.estimatedCostUsd === null ? "—" : `${Number(usage.estimatedCostUsd).toFixed(6)} USD`}</strong><small>{usage.pricedTaskCount.toLocaleString("zh-CN")} 条任务已配置价格</small></div>
    </div>}

    <div className="task-filters" role="group" aria-label="AI 任务状态筛选">
      {(["ALL", "ACTIVE", "COMPLETED", "FAILED"] as Filter[]).map((value) => <button key={value} className={filter === value ? "selected" : ""} aria-pressed={filter === value} onClick={() => setFilter(value)}>
        {{ ALL: "全部", ACTIVE: "进行中", COMPLETED: "已完成", FAILED: "失败/取消" }[value]} <span>{counts[value]}</span>
      </button>)}
    </div>
    {loading ? <p className="quiet">正在加载任务记录…</p> : visibleTasks.length === 0 ? <div className="task-empty">{filter === "ACTIVE" ? "当前没有正在运行的 AI 任务。" : filter === "COMPLETED" ? "还没有已完成的任务。" : filter === "FAILED" ? "没有失败或取消的任务。" : "你提交的 AI 写作任务会显示在这里。"}</div> : <div className="task-list">
      {visibleTasks.map((task) => {
        const canCancel = task.status === "QUEUED" || task.status === "RUNNING";
        const canRetry = task.retryCount < 3 && (task.status === "FAILED" || (task.status === "CANCELLED" && !task.startedAt));
        return <article className="task-row" key={task.id}>
          <div className="task-row-main">
            <div className="task-row-title"><strong>{typeLabels[task.type] ?? "AI 写作任务"}</strong><span className={`task-state task-state-${task.status.toLowerCase()}`}>{statusLabels[task.status]}</span></div>
            <div className="task-row-meta">{new Date(task.createdAt).toLocaleString("zh-CN")} · 重试 {task.retryCount}/3 次{task.completedAt ? ` · 用时 ${Math.max(0, Math.round((new Date(task.completedAt).getTime() - new Date(task.startedAt ?? task.createdAt).getTime()) / 1000))} 秒` : ""}</div>
            {(task.totalTokens !== null || task.latencyMs !== null || task.providerModel) && <div className="task-usage">
              {task.providerModel && <span>{task.providerModel}</span>}
              {task.promptTokens !== null && <span>输入 {task.promptTokens.toLocaleString("zh-CN")} tokens</span>}
              {task.completionTokens !== null && <span>输出 {task.completionTokens.toLocaleString("zh-CN")} tokens</span>}
              {task.totalTokens !== null && <strong>合计 {task.totalTokens.toLocaleString("zh-CN")} tokens</strong>}
              {task.latencyMs !== null && <span>模型耗时 {(task.latencyMs / 1000).toFixed(1)} 秒</span>}
              {task.estimatedCostUsd !== null && <strong>估算费用 ${Number(task.estimatedCostUsd).toFixed(6)} USD</strong>}
            </div>}
            {(task.status === "QUEUED" || task.status === "RUNNING") && <div className="task-progress"><div className="task-progress-track" role="progressbar" aria-label="AI 任务进度" aria-valuemin={0} aria-valuemax={100} aria-valuenow={task.progress}><span style={{ width: `${Math.max(0, Math.min(100, task.progress))}%` }} /></div><small>{task.progress}% · {task.phase}</small></div>}
            {task.error && <p className="task-error">{task.error}</p>}
          </div>
          <div className="task-row-actions">
            <button className="text-button" onClick={() => void toggleTaskDetails(task)}>{detailLoadingId === task.id ? "加载中…" : expandedId === task.id ? "收起详情" : "任务详情"}</button>
            {canCancel && <button className="text-button" disabled={actionId !== null} onClick={() => updateTask(task, "cancel")}>{actionId === task.id ? "处理中…" : "取消"}</button>}
            {canRetry && <button className="text-button" disabled={actionId !== null} onClick={() => updateTask(task, "retry")}>{actionId === task.id ? "处理中…" : "重试"}</button>}
          </div>
          {expandedId === task.id && <div className="task-detail">
            {detailLoadingId === task.id ? <p className="quiet">正在加载任务详情…</p> : taskDetails[task.id] ? <>
              {taskDetails[task.id].input?.prompt && <div><strong>提交提示词</strong><pre className="task-output">{taskDetails[task.id].input?.prompt}</pre></div>}
              {taskDetails[task.id].input?.context && <details><summary>创作上下文</summary><pre className="task-output">{taskDetails[task.id].input?.context}</pre></details>}
              {taskDetails[task.id].output?.text && <div><strong>生成结果</strong><pre className="task-output">{taskDetails[task.id].output?.text}</pre></div>}
              {!taskDetails[task.id].input?.prompt && !taskDetails[task.id].input?.context && !taskDetails[task.id].output?.text && <p className="quiet">该任务没有可展示的文本内容。</p>}
            </> : null}
          </div>}
        </article>;
      })}
    </div>}
  </section>;
}
