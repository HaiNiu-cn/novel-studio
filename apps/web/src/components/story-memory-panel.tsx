"use client";

import { useEffect, useState } from "react";

type MemoryType = "MEMORY" | "FORESHADOWING";
type MemoryStatus = "ACTIVE" | "RESOLVED";
type StoryMemory = { id: string; type: MemoryType; status: MemoryStatus; title: string; content: string; chapterId: string | null; sortOrder: number };
type ChapterOption = { id: string; title: string; sortOrder: number };

export function StoryMemoryPanel({ projectId }: { projectId: string }) {
  const [items, setItems] = useState<StoryMemory[]>([]);
  const [type, setType] = useState<MemoryType>("MEMORY");
  const [title, setTitle] = useState("");
  const [content, setContent] = useState("");
  const [chapters, setChapters] = useState<ChapterOption[]>([]);
  const [chapterId, setChapterId] = useState("");
  const [busy, setBusy] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const endpoint = `/api/projects/${encodeURIComponent(projectId)}/story-memories`;

  async function load() {
    const response = await fetch(endpoint, { cache: "no-store" });
    const data = await response.json();
    if (!response.ok) throw new Error(data.message || "记忆与伏笔加载失败");
    setItems(data);
  }

  useEffect(() => { Promise.all([load(), fetch(`/api/projects/${encodeURIComponent(projectId)}`, { cache: "no-store" }).then(async (response) => { const data = await response.json(); if (!response.ok) throw new Error(data.message || "章节目录加载失败"); setChapters(data.chapters ?? []); })]).catch((err) => setError(err instanceof Error ? err.message : "记忆与伏笔加载失败")).finally(() => setLoading(false)); }, [projectId]);

  async function create(event: React.FormEvent) {
    event.preventDefault();
    if (!title.trim()) return;
    setBusy(true); setError("");
    try {
      const response = await fetch(endpoint, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ type, title: title.trim(), content: content.trim(), chapterId: chapterId || null }) });
      const data = await response.json();
      if (!response.ok) throw new Error(data.message || "添加记录失败");
      setItems((current) => [...current, data]); setTitle(""); setContent(""); setChapterId("");
    } catch (err) { setError(err instanceof Error ? err.message : "添加记录失败"); }
    finally { setBusy(false); }
  }

  async function update(item: StoryMemory, patch: Partial<Pick<StoryMemory, "title" | "content" | "status" | "chapterId">>) {
    setBusy(true); setError("");
    try {
      const response = await fetch(`${endpoint}/${encodeURIComponent(item.id)}`, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify(patch) });
      const data = await response.json();
      if (!response.ok) throw new Error(data.message || "更新记录失败");
      setItems((current) => current.map((entry) => entry.id === item.id ? data : entry));
    } catch (err) { setError(err instanceof Error ? err.message : "更新记录失败"); }
    finally { setBusy(false); }
  }

  async function remove(item: StoryMemory) {
    if (!window.confirm(`删除「${item.title}」？`)) return;
    setBusy(true); setError("");
    try {
      const response = await fetch(`${endpoint}/${encodeURIComponent(item.id)}`, { method: "DELETE" });
      if (!response.ok) { const data = await response.json(); throw new Error(data.message || "删除记录失败"); }
      setItems((current) => current.filter((entry) => entry.id !== item.id));
    } catch (err) { setError(err instanceof Error ? err.message : "删除记录失败"); }
    finally { setBusy(false); }
  }

  return <div className="story-memory-panel">
    <div className="story-memory-intro"><p>记录不会立即兑现的线索、人物经历和必须保持一致的故事事实。伏笔可在回收后标记为已解决。</p></div>
    {error && <p className="form-error" role="alert">{error}</p>}
    <form className="story-create-form" onSubmit={create}>
      <label>记录类型<select value={type} onChange={(event) => setType(event.target.value as MemoryType)}><option value="MEMORY">故事记忆</option><option value="FORESHADOWING">伏笔</option></select></label>
      <label>标题<input value={title} onChange={(event) => setTitle(event.target.value)} maxLength={180} required placeholder="例如：主角曾听见钟楼下的三声敲击" /></label>
      <label className="story-summary-field">内容<textarea value={content} onChange={(event) => setContent(event.target.value)} maxLength={30000} rows={3} placeholder="记录细节、触发条件、回收方向或连续性约束…" /></label>
      {chapters.length > 0 && <label>关联章节<select value={chapterId} onChange={(event) => setChapterId(event.target.value)}><option value="">不关联章节</option>{chapters.map((chapter) => <option key={chapter.id} value={chapter.id}>{chapter.title}</option>)}</select></label>}
      <button className="primary-button compact" disabled={busy || !title.trim()}>{busy ? "处理中…" : "添加记录"}</button>
    </form>
    {loading ? <p className="quiet">正在加载…</p> : <div className="story-memory-list">
      {items.map((item) => <article className="story-memory-card" key={item.id}>
        <div className="story-memory-meta"><span>{item.type === "MEMORY" ? "故事记忆" : "伏笔"}</span><span>{item.status === "ACTIVE" ? "进行中" : "已解决"}</span></div>
        <h3>{item.title}</h3>
        {item.content && <p>{item.content}</p>}
        {chapters.length > 0 && <label className="character-state-chapter">关联章节<select disabled={busy} value={item.chapterId ?? ""} onChange={(event) => void update(item, { chapterId: event.target.value || null })}><option value="">不关联章节</option>{chapters.map((chapter) => <option key={chapter.id} value={chapter.id}>{chapter.title}</option>)}</select></label>}
        <div className="story-item-actions">
          {item.type === "FORESHADOWING" && <button className="text-button" disabled={busy} onClick={() => void update(item, { status: item.status === "ACTIVE" ? "RESOLVED" : "ACTIVE" })}>{item.status === "ACTIVE" ? "标记已回收" : "重新打开"}</button>}
          <button className="text-button" disabled={busy} onClick={() => { const value = window.prompt("修改标题", item.title); if (value?.trim()) void update(item, { title: value.trim() }); }}>改标题</button>
          <button className="text-button" disabled={busy} onClick={() => { const value = window.prompt("修改内容", item.content); if (value !== null) void update(item, { content: value }); }}>改内容</button>
          <button className="text-button danger-text" disabled={busy} onClick={() => void remove(item)}>删除</button>
        </div>
      </article>)}
      {!items.length && <p className="quiet story-empty">还没有故事记忆或伏笔记录。</p>}
    </div>}
  </div>;
}
