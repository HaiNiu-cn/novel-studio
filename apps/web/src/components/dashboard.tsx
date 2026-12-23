"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";

type Project = {
  id: string;
  title: string;
  description: string | null;
  genre: string | null;
  status: "ACTIVE" | "ARCHIVED";
  updatedAt: string;
  _count: { chapters: number };
};

export function Dashboard() {
  const router = useRouter();
  const [projects, setProjects] = useState<Project[]>([]);
  const [loading, setLoading] = useState(true);
  const [showCreate, setShowCreate] = useState(false);
  const [title, setTitle] = useState("");
  const [genre, setGenre] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [duplicatingId, setDuplicatingId] = useState<string | null>(null);

  async function loadProjects() {
    const response = await fetch("/api/projects", { cache: "no-store" });
    if (response.status === 401) {
      router.replace("/login");
      return;
    }
    const data = await response.json();
    if (!response.ok) throw new Error(data.message || "作品加载失败");
    setProjects(data);
  }

  useEffect(() => {
    loadProjects().catch((err) => setError(err instanceof Error ? err.message : "作品加载失败")).finally(() => setLoading(false));
  }, []);

  async function createProject(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true);
    setError("");
    try {
      const response = await fetch("/api/projects", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ title, genre: genre || undefined }),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.message || "创建失败");
      setProjects((current) => [data, ...current]);
      setTitle("");
      setGenre("");
      setShowCreate(false);
      router.push(`/projects/${data.id}`);
    } catch (err) {
      setError(err instanceof Error ? err.message : "创建失败");
    } finally {
      setBusy(false);
    }
  }

  async function duplicateProject(project: Project) {
    setDuplicatingId(project.id);
    setError("");
    try {
      const response = await fetch(`/api/projects/${encodeURIComponent(project.id)}/duplicate`, { method: "POST" });
      const data = await response.json();
      if (response.status === 401) { router.replace("/login"); return; }
      if (!response.ok) throw new Error(data.message || "复制作品失败");
      setProjects((current) => [data, ...current]);
    } catch (err) {
      setError(err instanceof Error ? err.message : "复制作品失败");
    } finally {
      setDuplicatingId(null);
    }
  }

  async function logout() {
    await fetch("/api/auth/logout", { method: "POST" });
    router.replace("/login");
    router.refresh();
  }

  return (
    <div className="workspace">
      <aside className="sidebar">
        <Link href="/" className="brand"><span className="brand-mark">N</span> Novel Studio</Link>
        <div>
          <div className="nav-label">工作空间</div>
          <a className="nav-item active" href="/">◫ <span>创作总览</span></a>
          <a className="nav-item" href="#projects">▤ <span>我的作品</span></a>
          <a className="nav-item" href="#assistant">✧ <span>AI 创作助手</span></a>
        </div>
        <div>
          <div className="nav-label">管理</div>
          <Link className="nav-item" href="/settings/models">⌘ <span>模型与连接</span></Link>
        </div>
        <div className="sidebar-bottom">专注故事本身。<br />让灵感有处安放。<br /><button className="text-button" onClick={logout}>退出登录</button></div>
      </aside>
      <main className="main">
        <header className="topbar"><div className="breadcrumb">工作空间&nbsp; / &nbsp;创作总览</div><div className="avatar">NS</div></header>
        <div className="eyebrow">Your writing space</div>
        <h1>每一个故事，都值得认真展开。</h1>
        <p className="subtitle">在这里整理世界观、规划情节、写下章节，并让 AI 在需要时成为你的创作搭档。</p>
        <section id="projects">
          <div className="section-head"><h2>我的作品</h2><button className="small-button" onClick={() => setShowCreate((v) => !v)}>＋ 创建作品</button></div>
          {error && <p className="form-error" role="alert">{error}</p>}
          {showCreate && <form className="create-project-form" onSubmit={createProject}>
            <label>作品名称<input value={title} onChange={(e) => setTitle(e.target.value)} required maxLength={120} placeholder="给你的故事起个名字" /></label>
            <label>题材（选填）<input value={genre} onChange={(e) => setGenre(e.target.value)} maxLength={60} placeholder="例如：悬疑、奇幻、科幻" /></label>
            <div className="form-actions"><button type="button" className="secondary-button" onClick={() => setShowCreate(false)}>取消</button><button className="primary-button compact" disabled={busy}>{busy ? "创建中…" : "创建作品"}</button></div>
          </form>}
          {loading ? <p className="quiet">正在加载作品…</p> : projects.length === 0 ? <div className="empty-state"><div className="create-plus">＋</div><strong>还没有作品</strong><p>创建你的第一个项目，开始构建故事世界。</p><button className="small-button" onClick={() => setShowCreate(true)}>创建第一部作品</button></div> : <div className="project-grid">
            {projects.map((project, index) => <div className="project-card-container" key={project.id}>
              <Link className="project-card" href={`/projects/${project.id}`}>
                <div className={`project-cover cover-${index % 3}`} />
                <div className="project-title">{project.title}</div>
                <div className="project-meta">{project.genre || "未设置题材"} · {project._count.chapters} 章 · {new Date(project.updatedAt).toLocaleDateString("zh-CN")}</div>
              </Link>
              <div className="project-actions">
                <a className="text-button" href={`/api/projects/${encodeURIComponent(project.id)}/export`} download>导出 Markdown</a>
                <button className="text-button" onClick={() => duplicateProject(project)} disabled={duplicatingId !== null}>
                  {duplicatingId === project.id ? "复制中…" : "复制作品"}
                </button>
              </div>
            </div>)}
          </div>}
        </section>
        <section id="assistant">
          <div className="section-head"><h2>创作工具</h2><span className="quiet">从灵感到成稿</span></div>
          <div className="feature-row">
            <article className="feature"><h3>章节编辑与版本记录</h3><p>创建章节、编辑正文，并通过版本号避免多个窗口互相覆盖。</p><div className="status"><span className="status-dot" />章节 API 已接入</div></article>
            <article className="feature" id="models"><h3>模型连接</h3><p>下一阶段将接入云端模型 API，以及本地 Bridge 的 Ollama / vLLM 推理。</p><div className="status"><span className="status-dot" />等待配置模型</div></article>
          </div>
        </section>
      </main>
    </div>
  );
}
