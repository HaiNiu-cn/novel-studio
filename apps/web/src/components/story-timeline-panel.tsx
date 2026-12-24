"use client";

import { useEffect, useState } from "react";

type TimelineEvent = {
  id: string;
  storyDate: string;
  title: string;
  summary: string;
  sortOrder: number;
};

export function StoryTimelinePanel({ projectId }: { projectId: string }) {
  const [events, setEvents] = useState<TimelineEvent[]>([]);
  const [storyDate, setStoryDate] = useState("");
  const [title, setTitle] = useState("");
  const [summary, setSummary] = useState("");
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function load() {
    const response = await fetch(`/api/projects/${encodeURIComponent(projectId)}/timeline`, { cache: "no-store" });
    if (response.status === 401) throw new Error("登录状态已失效，请重新登录。");
    const data = await response.json();
    if (!response.ok) throw new Error(data.message || "时间线加载失败");
    setEvents(data);
  }

  useEffect(() => {
    load().catch((err) => setError(err instanceof Error ? err.message : "时间线加载失败")).finally(() => setLoading(false));
  }, [projectId]);

  async function createEvent(event: React.FormEvent) {
    event.preventDefault();
    if (!title.trim()) return;
    setBusy(true); setError("");
    try {
      const response = await fetch(`/api/projects/${encodeURIComponent(projectId)}/timeline`, {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ title: title.trim(), storyDate: storyDate.trim(), summary: summary.trim() }),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.message || "添加事件失败");
      setEvents((current) => [...current, data].sort((a, b) => a.sortOrder - b.sortOrder));
      setStoryDate(""); setTitle(""); setSummary("");
    } catch (err) { setError(err instanceof Error ? err.message : "添加事件失败"); }
    finally { setBusy(false); }
  }

  async function updateEvent(item: TimelineEvent, patch: Partial<Pick<TimelineEvent, "title" | "storyDate" | "summary">>) {
    setBusy(true); setError("");
    try {
      const response = await fetch(`/api/projects/${encodeURIComponent(projectId)}/timeline/${encodeURIComponent(item.id)}`, {
        method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify(patch),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.message || "更新事件失败");
      setEvents((current) => current.map((event) => event.id === item.id ? data : event));
    } catch (err) { setError(err instanceof Error ? err.message : "更新事件失败"); }
    finally { setBusy(false); }
  }

  async function moveEvent(item: TimelineEvent, direction: "UP" | "DOWN") {
    setBusy(true); setError("");
    try {
      const response = await fetch(`/api/projects/${encodeURIComponent(projectId)}/timeline/${encodeURIComponent(item.id)}/reorder`, {
        method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ direction }),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.message || "调整时间线顺序失败");
      if (data.moved) await load();
    } catch (err) { setError(err instanceof Error ? err.message : "调整时间线顺序失败"); }
    finally { setBusy(false); }
  }
  async function deleteEvent(item: TimelineEvent) {
    if (!window.confirm(`删除时间线事件「${item.title}」？`)) return;
    setBusy(true); setError("");
    try {
      const response = await fetch(`/api/projects/${encodeURIComponent(projectId)}/timeline/${encodeURIComponent(item.id)}`, { method: "DELETE" });
      if (!response.ok) { const data = await response.json(); throw new Error(data.message || "删除事件失败"); }
      setEvents((current) => current.filter((event) => event.id !== item.id));
    } catch (err) { setError(err instanceof Error ? err.message : "删除事件失败"); }
    finally { setBusy(false); }
  }

  return <section className="story-timeline-panel">
    <div className="story-panel-head">
      <div><div className="eyebrow">Story chronology</div><h2>故事时间线</h2><p>按故事内的时间顺序记录关键事件，避免情节前后矛盾。</p></div>
      <span className="quiet">{events.length} 个事件</span>
    </div>
    {error && <p className="form-error" role="alert">{error}</p>}
    <form className="timeline-create-form" onSubmit={createEvent}>
      <label>故事时间<input value={storyDate} onChange={(event) => setStoryDate(event.target.value)} maxLength={120} placeholder="例如：帝国历 302 年·初春" /></label>
      <label>事件名称<input value={title} onChange={(event) => setTitle(event.target.value)} maxLength={180} required placeholder="例如：雾港失踪案发生" /></label>
      <label className="timeline-summary-field">事件摘要<input value={summary} onChange={(event) => setSummary(event.target.value)} maxLength={20000} placeholder="事件经过、影响与伏笔" /></label>
      <button className="primary-button compact" disabled={busy || !title.trim()}>{busy ? "处理中…" : "添加事件"}</button>
    </form>
    {loading ? <p className="quiet">正在加载时间线…</p> : events.length === 0 ? <p className="quiet story-empty">还没有时间线事件。可以先记录故事开端、转折和结局。</p> : <div className="timeline-list">
      {events.map((item, index) => <article className="timeline-item" key={item.id}>
        <div className="timeline-marker">{index + 1}</div>
        <div className="timeline-content">
          {item.storyDate && <div className="timeline-date">{item.storyDate}</div>}
          <strong>{item.title}</strong>
          {item.summary && <p>{item.summary}</p>}
        </div>
        <div className="story-item-actions">
          <button className="text-button" disabled={busy || index === 0} aria-label={`将${item.title}上移`} onClick={() => void moveEvent(item, "UP")}>上移</button>
          <button className="text-button" disabled={busy || index === events.length - 1} aria-label={`将${item.title}下移`} onClick={() => void moveEvent(item, "DOWN")}>下移</button>
          <button className="text-button" disabled={busy} onClick={() => { const value = window.prompt("修改事件名称", item.title); if (value?.trim()) void updateEvent(item, { title: value.trim() }); }}>改名</button>
          <button className="text-button" disabled={busy} onClick={() => { const value = window.prompt("修改事件摘要", item.summary); if (value !== null) void updateEvent(item, { summary: value }); }}>修改摘要</button>
          <button className="text-button danger-text" disabled={busy} onClick={() => deleteEvent(item)}>删除</button>
        </div>
      </article>)}
    </div>}
  </section>;
}
