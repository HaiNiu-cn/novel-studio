"use client";

import { FormEvent, useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { AiWritingTools } from "./ai-writing-tools";

type Chapter = { id: string; title: string; content: string; sortOrder: number; status: string; version: number; wordCount: number };
type Project = { id: string; title: string; genre: string | null; chapters: Chapter[] };

export function ChapterWorkspace({ projectId }: { projectId: string }) {
  const router = useRouter();
  const [project, setProject] = useState<Project | null>(null);
  const [chapters, setChapters] = useState<Chapter[]>([]);
  const [selected, setSelected] = useState<Chapter | null>(null);
  const [title, setTitle] = useState("");
  const [content, setContent] = useState("");
  const [versions, setVersions] = useState<{ id: string; version: number; title: string; wordCount: number; createdAt: string }[]>([]);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  async function load() {
    const response = await fetch(`/api/projects/${projectId}`, { cache: "no-store" });
    if (response.status === 401) { router.replace("/login"); return; }
    const data = await response.json();
    if (!response.ok) throw new Error(data.message || "作品加载失败");
    setProject(data);
    setChapters(data.chapters);
    if (data.chapters.length) await selectChapter(data.chapters[0] as Chapter);
  }

  async function selectChapter(chapter: Chapter) {
    setError("");
    const detail = await fetch(`/api/projects/${projectId}/chapters/${chapter.id}`, { cache: "no-store" });
    if (!detail.ok) throw new Error("章节加载失败");
    const fullChapter = await detail.json() as Chapter;
    setSelected(fullChapter);
    setTitle(fullChapter.title);
    setContent(fullChapter.content);
    const response = await fetch(`/api/projects/${projectId}/chapters/${chapter.id}/versions`);
    if (response.ok) setVersions(await response.json());
  }

  useEffect(() => { load().catch((err) => setError(err instanceof Error ? err.message : "加载失败")); }, []);

  async function createChapter() {
    setBusy(true);
    setError("");
    try {
      const response = await fetch(`/api/projects/${projectId}/chapters`, {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ title: `第 ${chapters.length + 1} 章` }),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.message || "创建章节失败");
      setChapters((current) => [...current, data]);
      await selectChapter(data);
    } catch (err) { setError(err instanceof Error ? err.message : "创建失败"); }
    finally { setBusy(false); }
  }

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!selected) return;
    setBusy(true);
    setError("");
    try {
      const response = await fetch(`/api/projects/${projectId}/chapters/${selected.id}`, {
        method: "PATCH", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ expectedVersion: selected.version, title, content }),
      });
      const data = await response.json();
      if (response.status === 409) throw new Error("检测到版本冲突：章节可能已在其他窗口更新。请重新加载后再编辑。");
      if (!response.ok) throw new Error(data.message || "保存失败");
      setSelected(data);
      setChapters((current) => current.map((item) => item.id === data.id ? data : item));
      const historyResponse = await fetch(`/api/projects/${projectId}/chapters/${data.id}/versions`);
      if (historyResponse.ok) setVersions(await historyResponse.json());
    } catch (err) { setError(err instanceof Error ? err.message : "保存失败"); }
    finally { setBusy(false); }
  }

  return <div className="editor-shell">
    <header className="editor-topbar"><Link href="/" className="brand"><span className="brand-mark">N</span> Novel Studio</Link><div className="breadcrumb">{project?.title || "正在加载作品"}</div><Link href="/" className="quiet">返回作品列表</Link></header>
    <div className="editor-layout">
      <aside className="chapter-sidebar">
        <div className="section-head"><h2>章节目录</h2><button className="icon-button" onClick={createChapter} disabled={busy} aria-label="新建章节">＋</button></div>
        {chapters.map((chapter) => <button key={chapter.id} className={`chapter-nav ${selected?.id === chapter.id ? "selected" : ""}`} onClick={() => selectChapter(chapter)}><span>{chapter.title}</span><small>{chapter.wordCount} 字</small></button>)}
        {!chapters.length && <p className="quiet">还没有章节，点击 + 开始写作。</p>}
      </aside>
      <main className="editor-main">
        <div className="eyebrow">{project?.genre || "Novel project"}</div>
        {selected ? <form onSubmit={save} className="writing-form">
          <input className="chapter-title-input" value={title} onChange={(e) => setTitle(e.target.value)} maxLength={160} aria-label="章节标题" />
          <div className="editor-meta">版本 v{selected.version} · {Array.from(content.replace(/\s/g, "")).length} 字</div>
          <textarea className="chapter-content-input" value={content} onChange={(e) => setContent(e.target.value)} placeholder="从这里开始写下你的故事…" />
          {error && <p className="form-error" role="alert">{error}</p>}
          <div className="editor-actions"><span className="quiet">保存时会自动生成上一版本快照</span><button className="primary-button compact" disabled={busy}>{busy ? "保存中…" : "保存章节"}</button></div>
        </form> : <div className="empty-state"><strong>开始写作</strong><p>创建第一章，或从左侧选择已有章节。</p><button className="small-button" onClick={createChapter}>新建章节</button></div>}
        {selected && <AiWritingTools projectId={projectId} context={content} />}
        {selected && <section className="version-panel"><h3>历史版本</h3>{versions.length ? versions.map((v) => <div className="version-row" key={v.id}><span>v{v.version} · {v.title}</span><small>{new Date(v.createdAt).toLocaleString("zh-CN")}</small></div>) : <p className="quiet">保存修改后会在这里记录旧版本。</p>}</section>}
      </main>
    </div>
  </div>;
}
