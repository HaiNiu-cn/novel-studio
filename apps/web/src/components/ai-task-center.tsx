"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";

type TaskStatus = "QUEUED" | "RUNNING" | "COMPLETED" | "FAILED" | "CANCELLED";
type Task = {
  id: string;
  type: "CONTINUE" | "POLISH" | "EXPAND" | string;
  status: TaskStatus;
  output: { text?: string } | null;
  error: string | null;
  retryCount: number;
  createdAt: string;
  startedAt: string | null;
  completedAt: string | null;
};
type Filter = "ALL" | "ACTIVE" | "COMPLETED" | "FAILED";

const statusLabels: Record<TaskStatus, string> = {
  QUEUED: "排队中", RUNNING: "生成中", COMPLETED: "已完成", FAILED: "失败", CANCELLED: "已取消",
};
const typeLabels: Record<string, string> = { CONTINUE: "续写", POLISH: "润色", EXPAND: "扩写" };

export function AiTaskCenter() {
  const router = useRouter();
  const [tasks, setTasks] = useState<Task[]>([]);
  const [filter, setFilter] = useState<Filter>("ALL");
  const [loading, setLoading] = useState(true);
  const [actionId, setActionId] = useState<string | null>(null);
  const [expandedId, setExpandedId] = useState<string | null>(null);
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

  useEffect(() => { void loadTasks(true); }, [loadTasks]);

  const hasActiveTasks = tasks.some((task) => task.status === "QUEUED" || task.status === "RUNNING");
  useEffect(() => {
    if (!hasActiveTasks) return;
    const timer = window.setInterval(() => { void loadTasks(); }, 5000);
    return () => window.clearInterval(timer);
  }, [hasActiveTasks, loadTasks]);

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

  async function updateTask(task: Task, action: "cancel" | "retry") {
    setActionId(task.id); setError("");
    try {
      const response = await fetch(`/api/ai-tasks/${encodeURIComponent(task.id)}/${action}`, { method: "POST" });
      const data = await response.json();
      if (!response.ok) throw new Error(data.message || (action === "cancel" ? "取消任务失败" : "重试任务失败"));
      if (action === "retry" && !data.retried) {
        throw new Error(data.retryLimitReached ? "该任务已达到最多 3 次重试次数。" : "任务状态已变化，请刷新后再试。");
      }
      await loadTasks();
    } catch (err) {
      setError(err instanceof Error ? err.message : "任务操作失败");
    } finally {
      setActionId(null);
    }
  }

  return <section id="tasks" className="task-center">
    <div className="section-head"><div><h2>AI 任务记录</h2><p className="quiet">最近 50 条任务，运行中的任务会自动刷新状态。</p></div><button className="text-button" onClick={() => loadTasks(true)} disabled={loading}>刷新</button></div>
    {error && <p className="form-error" role="alert">{error}</p>}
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
            {task.error && <p className="task-error">{task.error}</p>}
          </div>
          <div className="task-row-actions">
            {(task.output?.text || task.error) && <button className="text-button" onClick={() => setExpandedId((current) => current === task.id ? null : task.id)}>{expandedId === task.id ? "收起详情" : "查看详情"}</button>}
            {canCancel && <button className="text-button" disabled={actionId !== null} onClick={() => updateTask(task, "cancel")}>{actionId === task.id ? "处理中…" : "取消"}</button>}
            {canRetry && <button className="text-button" disabled={actionId !== null} onClick={() => updateTask(task, "retry")}>{actionId === task.id ? "处理中…" : "重试"}</button>}
          </div>
          {expandedId === task.id && task.output?.text && <pre className="task-output">{task.output.text}</pre>}
        </article>;
      })}
    </div>}
  </section>;
}
