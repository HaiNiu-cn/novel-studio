"use client";

import { useState } from "react";

type CharacterState = { id: string; label: string; description: string; chapterId: string | null; sortOrder: number };

export function CharacterStateManager({ projectId, entityId }: { projectId: string; entityId: string }) {
  const [states, setStates] = useState<CharacterState[]>([]);
  const [expanded, setExpanded] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const endpoint = `/api/projects/${encodeURIComponent(projectId)}/story-bible/${encodeURIComponent(entityId)}/states`;

  async function toggle() {
    if (expanded) { setExpanded(false); return; }
    setError("");
    try {
      const response = await fetch(endpoint, { cache: "no-store" });
      const data = await response.json();
      if (!response.ok) throw new Error(data.message || "人物状态加载失败");
      setStates(data); setExpanded(true);
    } catch (err) { setError(err instanceof Error ? err.message : "人物状态加载失败"); }
  }

  async function add() {
    const label = window.prompt("状态名称，例如：受伤、失忆、掌握火系魔法");
    if (!label?.trim()) return;
    const description = window.prompt("状态说明（可选）", "") ?? "";
    setBusy(true); setError("");
    try {
      const response = await fetch(endpoint, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ label: label.trim(), description }) });
      const data = await response.json();
      if (!response.ok) throw new Error(data.message || "添加人物状态失败");
      setStates((current) => [...current, data]);
    } catch (err) { setError(err instanceof Error ? err.message : "添加人物状态失败"); }
    finally { setBusy(false); }
  }

  async function update(state: CharacterState, patch: Partial<Pick<CharacterState, "label" | "description">>) {
    setBusy(true); setError("");
    try {
      const response = await fetch(`${endpoint}/${encodeURIComponent(state.id)}`, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify(patch) });
      const data = await response.json();
      if (!response.ok) throw new Error(data.message || "更新人物状态失败");
      setStates((current) => current.map((item) => item.id === state.id ? data : item));
    } catch (err) { setError(err instanceof Error ? err.message : "更新人物状态失败"); }
    finally { setBusy(false); }
  }

  async function remove(state: CharacterState) {
    if (!window.confirm(`删除人物状态「${state.label}」？`)) return;
    setBusy(true); setError("");
    try {
      const response = await fetch(`${endpoint}/${encodeURIComponent(state.id)}`, { method: "DELETE" });
      if (!response.ok) { const data = await response.json(); throw new Error(data.message || "删除人物状态失败"); }
      setStates((current) => current.filter((item) => item.id !== state.id));
    } catch (err) { setError(err instanceof Error ? err.message : "删除人物状态失败"); }
    finally { setBusy(false); }
  }

  return <div className="character-state-section">
    <button className="text-button" disabled={busy} onClick={() => void toggle()}>{expanded ? "收起人物状态" : "管理人物状态"}</button>
    {error && <p className="form-error" role="alert">{error}</p>}
    {expanded && <div className="character-state-list">
      {states.map((state) => <div className="character-state-item" key={state.id}>
        <div><strong>{state.label}</strong>{state.description && <p>{state.description}</p>}</div>
        <div className="story-item-actions">
          <button className="text-button" disabled={busy} onClick={() => { const value = window.prompt("状态名称", state.label); if (value?.trim()) void update(state, { label: value.trim() }); }}>编辑</button>
          <button className="text-button" disabled={busy} onClick={() => { const value = window.prompt("状态说明", state.description); if (value !== null) void update(state, { description: value }); }}>说明</button>
          <button className="text-button danger-text" disabled={busy} onClick={() => void remove(state)}>删除</button>
        </div>
      </div>)}
      {!states.length && <p className="quiet">还没有记录人物状态。</p>}
      <button className="text-button" disabled={busy} onClick={() => void add()}>+ 添加状态</button>
    </div>}
  </div>;
}
