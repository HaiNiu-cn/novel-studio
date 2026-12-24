"use client";

import { useRef, useState } from "react";

type Task = { id: string; status: string; startedAt?: string | null; retryCount?: number; output?: { text?: string } | null; error?: string | null };
const activeStatuses = new Set(["QUEUED", "RUNNING"]);
const statusLabels: Record<string, string> = {
  PENDING: "等待排队", QUEUED: "排队中", RUNNING: "生成中",
  COMPLETED: "已完成", FAILED: "失败", CANCELLED: "已取消",
};

export function AiWritingTools({ projectId, chapterId, context }: { projectId: string; chapterId: string; context: string }) {
  const [instruction, setInstruction] = useState("");
  const [task, setTask] = useState<Task | null>(null);
  const [busy, setBusy] = useState(false);
  const [cancelling, setCancelling] = useState(false);
  const [localBridgeMode, setLocalBridgeMode] = useState(false);
  const [error, setError] = useState("");
  const submissionRef = useRef<{ fingerprint: string; key: string } | null>(null);

  async function pollTask(taskId: string) {
    for (let attempt = 0; attempt < 90; attempt++) {
      await new Promise((resolve) => setTimeout(resolve, 2000));
      const poll = await fetch(`/api/ai-tasks/${encodeURIComponent(taskId)}`, { cache: "no-store" });
      const latest = await poll.json();
      if (!poll.ok) throw new Error(latest.message || "任务状态查询失败");
      setTask(latest);
      if (latest.status === "COMPLETED") return;
      if (latest.status === "CANCELLED") {
        setError("任务已取消。你可以调整要求后重新提交，或重试本次任务。");
        return;
      }
      if (latest.status === "FAILED") throw new Error(latest.error || "模型生成失败");
    }
    throw new Error("生成时间较长，任务仍在后台运行；可稍后查看任务状态。");
  }

  async function run(type: "CONTINUE" | "POLISH" | "EXPAND" | "CONSISTENCY_CHECK") {
    setBusy(true); setError(""); setTask(null); setLocalBridgeMode(false);
    try {
      const prompt = instruction.trim() || (type === "CONTINUE" ? "请接着当前章节继续写作，保持人物、叙事视角和语言风格一致。" : type === "POLISH" ? "请润色当前章节，提升语言流畅度和表现力，保持原有情节与事实。" : type === "EXPAND" ? "请扩写当前章节，补充必要的细节、动作和环境描写。" : "请检查当前章节与本作品设定、时间线及其他章节之间的一致性。列出明确矛盾、潜在风险、引用证据和建议，不要改写正文。");
      const fingerprint = JSON.stringify({ type, prompt, context, projectId, chapterId });
      if (!submissionRef.current || submissionRef.current.fingerprint !== fingerprint) {
        submissionRef.current = { fingerprint, key: crypto.randomUUID() };
      }
      const response = await fetch("/api/ai-tasks", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ type, prompt, context, projectId, chapterId, idempotencyKey: submissionRef.current.key }),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.message || "AI 任务提交失败");
      submissionRef.current = null;
      setLocalBridgeMode(Boolean(data.localExecution));
      setTask(data);
      await pollTask(data.id);
    } catch (e) { setError(e instanceof Error ? e.message : "AI 生成失败"); }
    finally { setBusy(false); }
  }

  async function cancelTask() {
    if (!task || !activeStatuses.has(task.status)) return;
    setCancelling(true); setError("");
    try {
      const response = await fetch(`/api/ai-tasks/${encodeURIComponent(task.id)}/cancel`, { method: "POST" });
      const data = await response.json();
      if (!response.ok) throw new Error(data.message || "取消任务失败");
      setTask((current) => current ? { ...current, status: data.status } : current);
      if (!data.cancelled) setError("任务已进入终态，已刷新当前状态。");
    } catch (e) { setError(e instanceof Error ? e.message : "取消任务失败"); }
    finally { setCancelling(false); }
  }

  async function retryTask() {
    if (!task || !["FAILED", "CANCELLED"].includes(task.status)) return;
    setBusy(true); setError("");
    try {
      const response = await fetch(`/api/ai-tasks/${encodeURIComponent(task.id)}/retry`, { method: "POST" });
      const data = await response.json();
      if (!response.ok) throw new Error(data.message || "重试任务失败");
      if (!data.retried) {
        setTask((current) => current ? { ...current, status: data.status, retryCount: current.retryCount ?? 0 } : current);
        throw new Error(data.retryLimitReached ? "该任务已达到最多 3 次重试次数，请重新提交新任务。" : "任务状态已变化，请刷新后再试。");
      }
      setTask({ id: data.id, status: data.status });
      await pollTask(data.id);
    } catch (e) { setError(e instanceof Error ? e.message : "AI 重试失败"); }
    finally { setBusy(false); }
  }

  return <section className="ai-tools-panel">
    <div className="ai-tools-heading"><div><div className="eyebrow">AI writing assistant</div><h3>AI 创作助手</h3></div><span className="quiet">生成结果不会自动覆盖正文</span></div>
    <textarea value={instruction} onChange={(e) => setInstruction(e.target.value)} rows={2} maxLength={3000} placeholder="补充你的创作要求（选填）…" />
    <div className="ai-tool-actions">
      <button className="secondary-button" disabled={busy || !context.trim()} onClick={() => run("CONTINUE")}>接着写</button>
      <button className="secondary-button" disabled={busy || !context.trim()} onClick={() => run("POLISH")}>润色</button>
      <button className="secondary-button" disabled={busy || !context.trim()} onClick={() => run("EXPAND")}>扩写</button>
      <button className="secondary-button" disabled={busy || !context.trim()} onClick={() => run("CONSISTENCY_CHECK")}>检查章节一致性</button>
      {busy && <span className="quiet">正在生成，请稍候…</span>}
      {task && activeStatuses.has(task.status) && <button className="secondary-button" disabled={cancelling} onClick={cancelTask}>{cancelling ? "正在取消…" : "取消任务"}</button>}
      {task && (task.retryCount ?? 0) < 3 && (task.status === "FAILED" || (task.status === "CANCELLED" && !task.startedAt)) && <button className="secondary-button" disabled={busy} onClick={retryTask}>重试任务</button>}
    </div>
    {localBridgeMode && <p className="quiet" role="status">此任务使用本地模型，等待 Local Bridge 在你的电脑上领取并执行。请保持 Bridge 客户端运行。</p>}
    {task && <p className="task-status" role="status">任务状态：{statusLabels[task.status] ?? task.status}{(task.retryCount ?? 0) > 0 ? ` · 已重试 ${task.retryCount}/3 次` : ""}</p>}
    {error && <p className="form-error">{error}</p>}
    {task?.status === "COMPLETED" && task.output?.text && <div className="ai-result"><div className="ai-result-head"><strong>生成结果</strong><button className="text-button" onClick={() => navigator.clipboard.writeText(task.output?.text ?? "")}>复制结果</button></div><pre>{task.output.text}</pre></div>}
  </section>;
}
