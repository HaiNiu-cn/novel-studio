const projects = [
  { title: "雾海来信", genre: "悬疑 · 都市", chapters: "12 章", updated: "今天更新", tone: "mist" },
  { title: "群星边境", genre: "科幻 · 太空歌剧", chapters: "8 章", updated: "昨天更新", tone: "forest" },
  { title: "长夜之后", genre: "奇幻 · 史诗", chapters: "3 章", updated: "12 月 20 日", tone: "rose" },
];

export default function HomePage() {
  return (
    <div className="workspace">
      <aside className="sidebar">
        <div className="brand"><span className="brand-mark">N</span> Novel Studio</div>
        <div>
          <div className="nav-label">工作空间</div>
          <a className="nav-item active" href="/">◫ <span>创作总览</span></a>
          <a className="nav-item" href="#projects">▤ <span>我的作品</span></a>
          <a className="nav-item" href="#assistant">✧ <span>AI 创作助手</span></a>
        </div>
        <div>
          <div className="nav-label">管理</div>
          <a className="nav-item" href="#models">⌘ <span>模型与连接</span></a>
          <a className="nav-item" href="#settings">⚙ <span>设置</span></a>
        </div>
        <div className="sidebar-bottom">专注故事本身。<br />让灵感有处安放。</div>
      </aside>
      <main className="main">
        <header className="topbar">
          <div className="breadcrumb">工作空间&nbsp; / &nbsp;创作总览</div>
          <div className="avatar" aria-label="用户头像">NS</div>
        </header>
        <div className="eyebrow">Your writing space</div>
        <h1>每一个故事，都值得认真展开。</h1>
        <p className="subtitle">在这里整理世界观、规划情节、写下章节，并让 AI 在需要时成为你的创作搭档。</p>
        <section id="projects">
          <div className="section-head"><h2>最近的作品</h2><span className="quiet">共 {projects.length} 个项目</span></div>
          <div className="project-grid">
            {projects.map((project) => (
              <article className="project-card" key={project.title}>
                <div className={`project-cover ${project.tone}`} />
                <div className="project-title">{project.title}</div>
                <div className="project-meta">{project.genre} · {project.chapters} · {project.updated}</div>
              </article>
            ))}
            <button className="create-card" type="button" aria-label="创建新作品">
              <span className="create-plus">+</span><span>创建新作品</span>
            </button>
          </div>
        </section>
        <section id="assistant">
          <div className="section-head"><h2>创作工具</h2><span className="quiet">从灵感到成稿</span></div>
          <div className="feature-row">
            <article className="feature"><h3>AI 创作工作流</h3><p>从大纲生成、章节续写到润色与一致性检查，逐步构建可追踪、可中断的创作流程。</p><div className="status"><span className="status-dot" />基础工作台已就绪</div></article>
            <article className="feature" id="models"><h3>模型连接</h3><p>后续可配置云端模型 API，或通过本地 Bridge 接入 Ollama 与 vLLM。</p><div className="status"><span className="status-dot" />等待配置模型</div></article>
          </div>
        </section>
      </main>
    </div>
  );
}
