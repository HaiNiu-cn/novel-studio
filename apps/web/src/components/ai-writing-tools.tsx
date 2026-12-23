"use client";

import { useState } from "react";

type Task = { id: string; status: string; output?: { text?: string } | null; error?: string | null };

export function AiWritingTools({ projectId, context }: { projectId: string; context: string }) {
  const [instruction, setInstruction] = useState("");
  const [task, setTask] = useState<Task | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function run(type: "CONTINUE" | "POLISH" | "EXPAND") {
    setBusy(true); setError(""); setTask(null);
    try {
      const prompt = instruction.trim() || (type === "CONTINUE" ? "请接着当前章节继续写作，保持人物、叙事视角和语言风格一致。" : type === "POLISH" ? "请润色当前章节，提升语言流畅度和表现力，保持原有情节与事实。" : "请扩写当前章节，补充必要的细节、动作和环境描写。");
      const response = await fetch("/api/ai-tasks", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ type, prompt, context, projectId }),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.message || "AI 任务提交失败");
      setTask(data);
      for (let attempt = 0; attempt < 90; attempt++) {
        await new Promise((resolve) => setTimeout(resolve, 2000));
        const poll = await fetch(`/api/ai-tasks/${encodeURIComponent(data.id)}`, { cache: "no-store" });
        const latest = await poll.json();
        if (!poll.ok) throw new Error(latest.message || "任务状态查询失败");
        setTask(latest);
        if (latest.status === "COMPLETED") return;
        if (latest.status === "FAILED") throw new Error(latest.error || "模型生成失败");
      }
      throw new Error("生成时间较长，任务仍在后台运行；可稍后从任务列表查看。");
    } catch (e) { setError(e instanceof Error ? e.message : "AI 生成失败"); }
    finally { setBusy(false); }
  }

  return <section className="ai-tools-panel">
    <div className="ai-tools-heading"><div><div className="eyebrow">AI writing assistant</div><h3>AI 创作助手</h3></div><span className="quiet">生成结果不会自动覆盖正文</span></div>
    <textarea value={instruction} onChange={(e) => setInstruction(e.target.value)} rows={2} maxLength={3000} placeholder="补充你的创作要求（选填）…" />
    <div className="ai-tool-actions">
      <button className="secondary-button" disabled={busy || !context.trim()} onClick={() => run("CONTINUE")}>接着写</button>
      <button className="secondary-button" disabled={busy || !context.trim()} onClick={() => run("POLISH")}>润色</button>
      <button className="secondary-button" disabled={busy || !context.trim()} onClick={() => run("EXPAND")}>扩写</button>
      {busy && <span className="quiet">正在生成，请稍候…</span>}
    </div>
    {error && <p className="form-error">{error}</p>}
    {task?.status === "COMPLETED" && task.output?.text && <div className="ai-result"><div className="ai-result-head"><strong>生成结果</strong><button className="text-button" onClick={() => navigator.clipboard.writeText(task.output?.text ?? "")}>复制结果</button></div><pre>{task.output.text}</pre></div>}
  </section>;
}
