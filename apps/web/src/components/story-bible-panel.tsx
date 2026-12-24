"use client";

import { useEffect, useMemo, useState } from "react";
import { CharacterStateManager } from "./character-state-manager";
import { StoryMemoryPanel } from "./story-memory-panel";

type OutlineNode = {
  id: string;
  parentId: string | null;
  title: string;
  summary: string;
  sortOrder: number;
};
type EntityType = "CHARACTER" | "LOCATION" | "FACTION" | "ITEM" | "CONCEPT" | "EVENT";
type StoryEntity = {
  id: string;
  type: EntityType;
  name: string;
  description: string;
  details: string;
};
type ChapterOption = { id: string; title: string; sortOrder: number };
type Tab = "outline" | "bible" | "memories";
type EntityFilter = "ALL" | EntityType;
const typeLabels: Record<EntityType, string> = {
  CHARACTER: "人物", LOCATION: "地点", FACTION: "势力",
  ITEM: "物品", CONCEPT: "概念", EVENT: "事件",
};

export function StoryBiblePanel({ projectId }: { projectId: string }) {
  const [tab, setTab] = useState<Tab>("outline");
  const [outline, setOutline] = useState<OutlineNode[]>([]);
  const [entities, setEntities] = useState<StoryEntity[]>([]);\n  const [chapters, setChapters] = useState<ChapterOption[]>([]);
  const [title, setTitle] = useState("");
  const [summary, setSummary] = useState("");
  const [parentId, setParentId] = useState<string | null>(null);
  const [entityName, setEntityName] = useState("");
  const [entityDescription, setEntityDescription] = useState("");
  const [entityDetails, setEntityDetails] = useState("");
  const [entityType, setEntityType] = useState<EntityType>("CHARACTER");
  const [entityFilter, setEntityFilter] = useState<EntityFilter>("ALL");
  const [entitySearch, setEntitySearch] = useState("");
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function load() {
    const [outlineResponse, entityResponse, chapterResponse] = await Promise.all([
      fetch(`/api/projects/${encodeURIComponent(projectId)}/outline`, { cache: "no-store" }),
      fetch(`/api/projects/${encodeURIComponent(projectId)}/story-bible`, { cache: "no-store" }),\n      fetch(`/api/projects/${encodeURIComponent(projectId)}/chapters`, { cache: "no-store" }),
    ]);
    if (outlineResponse.status === 401 || entityResponse.status === 401 || chapterResponse.status === 401) throw new Error("登录状态已失效，请重新登录。");
    const [outlineData, entityData, chapterData] = await Promise.all([outlineResponse.json(), entityResponse.json(), chapterResponse.json()]);
    if (!outlineResponse.ok || !entityResponse.ok || !chapterResponse.ok) throw new Error(outlineData.message || entityData.message || chapterData.message || "故事资料加载失败");
    setOutline(outlineData);
    setEntities(entityData);\n    setChapters(chapterData);
  }

  useEffect(() => {
    load().catch((err) => setError(err instanceof Error ? err.message : "故事资料加载失败")).finally(() => setLoading(false));
  }, [projectId]);

  const orderedOutline = useMemo(() => {
    const children = new Map<string | null, OutlineNode[]>();
    for (const node of outline) {
      const siblings = children.get(node.parentId) ?? [];
      siblings.push(node);
      children.set(node.parentId, siblings);
    }
    for (const siblings of children.values()) siblings.sort((a, b) => a.sortOrder - b.sortOrder);
    const result: Array<OutlineNode & { depth: number }> = [];
    const visited = new Set<string>();
    const stack = [...(children.get(null) ?? [])].reverse().map((node) => ({ node, depth: 0 }));
    while (stack.length) {
      const entry = stack.pop()!;
      if (visited.has(entry.node.id)) continue;
      visited.add(entry.node.id);
      result.push({ ...entry.node, depth: entry.depth });
      const descendants = children.get(entry.node.id) ?? [];
      for (let index = descendants.length - 1; index >= 0; index -= 1) {
        stack.push({ node: descendants[index], depth: Math.min(entry.depth + 1, 20) });
      }
    }
    for (const node of [...outline].sort((a, b) => a.sortOrder - b.sortOrder)) {
      if (!visited.has(node.id)) result.push({ ...node, depth: 0 });
    }
    return result;
  }, [outline]);

  const filteredEntities = useMemo(() => {
    const query = entitySearch.trim().toLocaleLowerCase();
    return entities.filter((entity) => {
      if (entityFilter !== "ALL" && entity.type !== entityFilter) return false;
      if (!query) return true;
      return [entity.name, entity.description, entity.details].some((value) => value.toLocaleLowerCase().includes(query));
    });
  }, [entities, entityFilter, entitySearch]);
  async function createOutline(event: React.FormEvent) {
    event.preventDefault();
    if (!title.trim()) return;
    setBusy(true); setError("");
    try {
      const response = await fetch(`/api/projects/${encodeURIComponent(projectId)}/outline`, {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ title: title.trim(), summary: summary.trim(), parentId }),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.message || "添加大纲失败");
      setOutline((current) => [...current, data]);
      setTitle(""); setSummary(""); setParentId(null);
    } catch (err) { setError(err instanceof Error ? err.message : "添加大纲失败"); }
    finally { setBusy(false); }
  }

  async function updateNode(node: OutlineNode, patch: Partial<Pick<OutlineNode, "title" | "summary" | "sortOrder">>) {
    setBusy(true); setError("");
    try {
      const response = await fetch(`/api/projects/${encodeURIComponent(projectId)}/outline/${encodeURIComponent(node.id)}`, {
        method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify(patch),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.message || "更新大纲失败");
      setOutline((current) => current.map((item) => item.id === node.id ? data : item));
    } catch (err) { setError(err instanceof Error ? err.message : "更新大纲失败"); }
    finally { setBusy(false); }
  }

  async function moveNode(node: OutlineNode, direction: "UP" | "DOWN") {
    setBusy(true); setError("");
    try {
      const response = await fetch(`/api/projects/${encodeURIComponent(projectId)}/outline/${encodeURIComponent(node.id)}/reorder`, {
        method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ direction }),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.message || "调整大纲顺序失败");
      if (data.moved) await load();
    } catch (err) { setError(err instanceof Error ? err.message : "调整大纲顺序失败"); }
    finally { setBusy(false); }
  }
  async function deleteNode(node: OutlineNode) {
    if (!window.confirm(`删除「${node.title}」？其子节点会保留并提升为根节点。`)) return;
    setBusy(true); setError("");
    try {
      const response = await fetch(`/api/projects/${encodeURIComponent(projectId)}/outline/${encodeURIComponent(node.id)}`, { method: "DELETE" });
      if (!response.ok) { const data = await response.json(); throw new Error(data.message || "删除大纲失败"); }
      setOutline((current) => current.filter((item) => item.id !== node.id).map((item) => item.parentId === node.id ? { ...item, parentId: null } : item));
    } catch (err) { setError(err instanceof Error ? err.message : "删除大纲失败"); }
    finally { setBusy(false); }
  }

  async function createEntity(event: React.FormEvent) {
    event.preventDefault();
    if (!entityName.trim()) return;
    setBusy(true); setError("");
    try {
      const response = await fetch(`/api/projects/${encodeURIComponent(projectId)}/story-bible`, {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ type: entityType, name: entityName.trim(), description: entityDescription.trim(), details: entityDetails.trim() }),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.message || "添加设定失败");
      setEntities((current) => [...current, data]);
      setEntityName(""); setEntityDescription(""); setEntityDetails("");
    } catch (err) { setError(err instanceof Error ? err.message : "添加设定失败"); }
    finally { setBusy(false); }
  }

  async function updateEntity(entity: StoryEntity, patch: Partial<Pick<StoryEntity, "name" | "description" | "details">>) {
    setBusy(true); setError("");
    try {
      const response = await fetch(`/api/projects/${encodeURIComponent(projectId)}/story-bible/${encodeURIComponent(entity.id)}`, {
        method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify(patch),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.message || "更新设定失败");
      setEntities((current) => current.map((item) => item.id === entity.id ? data : item));
    } catch (err) { setError(err instanceof Error ? err.message : "更新设定失败"); }
    finally { setBusy(false); }
  }

  async function deleteEntity(entity: StoryEntity) {
    if (!window.confirm(`删除设定「${entity.name}」？`)) return;
    setBusy(true); setError("");
    try {
      const response = await fetch(`/api/projects/${encodeURIComponent(projectId)}/story-bible/${encodeURIComponent(entity.id)}`, { method: "DELETE" });
      if (!response.ok) { const data = await response.json(); throw new Error(data.message || "删除设定失败"); }
      setEntities((current) => current.filter((item) => item.id !== entity.id));
    } catch (err) { setError(err instanceof Error ? err.message : "删除设定失败"); }
    finally { setBusy(false); }
  }

  return <section className="story-bible-panel">
    <div className="story-panel-head">
      <div><div className="eyebrow">Story planning</div><h2>故事资料库</h2><p>把情节结构、人物关系和世界设定集中管理，写作时随时查阅。</p></div>
      <div className="story-tabs" role="tablist" aria-label="故事资料类型">
        <button role="tab" aria-selected={tab === "outline"} className={tab === "outline" ? "selected" : ""} onClick={() => setTab("outline")}>故事大纲</button>
        <button role="tab" aria-selected={tab === "bible"} className={tab === "bible" ? "selected" : ""} onClick={() => setTab("bible")}>人物与设定</button>
        <button role="tab" aria-selected={tab === "memories"} className={tab === "memories" ? "selected" : ""} onClick={() => setTab("memories")}>记忆与伏笔</button>
      </div>
    </div>
    {error && <p className="form-error" role="alert">{error}</p>}
    {loading ? <p className="quiet">正在加载故事资料…</p> : tab === "outline" ? <>
      <form className="story-create-form" onSubmit={createOutline}>
        <label>大纲标题<input id="story-outline-title" value={title} onChange={(event) => setTitle(event.target.value)} maxLength={180} required placeholder="例如：第一幕·意外来客" /></label>
        <label>父级大纲<select value={parentId ?? ""} onChange={(event) => setParentId(event.target.value || null)}><option value="">顶层大纲</option>{orderedOutline.map((node) => <option key={node.id} value={node.id}>{node.title}</option>)}</select></label>
        <label className="story-summary-field">情节摘要<input value={summary} onChange={(event) => setSummary(event.target.value)} maxLength={20000} placeholder="这一段要发生什么？" /></label>
        <button className="primary-button compact" disabled={busy || !title.trim()}>{busy ? "处理中…" : "添加大纲"}</button>
      </form>
      <div className="story-outline-list">
        {orderedOutline.map((node) => { const siblings = orderedOutline.filter((item) => item.parentId === node.parentId); const siblingIndex = siblings.findIndex((item) => item.id === node.id); return <article className="story-outline-item" key={node.id} style={{ marginLeft: `${Math.min(node.depth, 5) * 18}px` }}>
          <div className="story-item-main"><strong>{node.title}</strong>{node.summary && <p>{node.summary}</p>}</div>
          <div className="story-item-actions">
            <button className="text-button" disabled={busy} onClick={() => { setParentId(node.id); setTitle(""); setSummary(""); window.setTimeout(() => document.getElementById("story-outline-title")?.focus(), 0); }}>添加子节点</button>
            <button className="text-button" disabled={busy || siblingIndex === 0} aria-label={`将${node.title}上移`} onClick={() => void moveNode(node, "UP")}>上移</button>
            <button className="text-button" disabled={busy || siblingIndex === siblings.length - 1} aria-label={`将${node.title}下移`} onClick={() => void moveNode(node, "DOWN")}>下移</button>
            <button className="text-button" disabled={busy} onClick={() => { const value = window.prompt("修改大纲标题", node.title); if (value?.trim()) void updateNode(node, { title: value.trim() }); }}>改名</button>
            <button className="text-button danger-text" disabled={busy} onClick={() => deleteNode(node)}>删除</button>
          </div>
        </article>; })}
        {!orderedOutline.length && <p className="quiet story-empty">还没有大纲节点。先创建一个故事阶段或章节概要。</p>}
      </div>
    </> : tab === "bible" ? <>
      <form className="story-create-form entity-create-form" onSubmit={createEntity}>
        <label>类别<select value={entityType} onChange={(event) => setEntityType(event.target.value as EntityType)}>{Object.entries(typeLabels).map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select></label>
        <label>名称<input value={entityName} onChange={(event) => setEntityName(event.target.value)} maxLength={180} required placeholder="例如：林澈" /></label>
        <label>简要描述<input value={entityDescription} onChange={(event) => setEntityDescription(event.target.value)} maxLength={20000} placeholder="身份、作用或核心特征" /></label>
        <label className="story-summary-field">详细设定<textarea value={entityDetails} onChange={(event) => setEntityDetails(event.target.value)} maxLength={50000} rows={3} placeholder="外貌、性格、背景、规则、关联事件等" /></label>
        <button className="primary-button compact" disabled={busy || !entityName.trim()}>{busy ? "处理中…" : "添加设定"}</button>
      </form>
      <div className="story-entity-tools">
        <input aria-label="搜索人物与设定" value={entitySearch} onChange={(event) => setEntitySearch(event.target.value)} placeholder="搜索名称、描述和详细设定…" />
        <select aria-label="按设定类别筛选" value={entityFilter} onChange={(event) => setEntityFilter(event.target.value as EntityFilter)}>
          <option value="ALL">全部类别</option>{Object.entries(typeLabels).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
        </select>
        <span className="quiet">{filteredEntities.length} / {entities.length} 条</span>
      </div>
      <div className="story-entity-grid">
        {filteredEntities.map((entity) => <article className="story-entity-card" key={entity.id}>
          <div className="story-entity-type">{typeLabels[entity.type]}</div>
          <div className="story-entity-title">{entity.name}</div>
          {entity.description && <p>{entity.description}</p>}
          {entity.details && <details><summary>查看详细设定</summary><p>{entity.details}</p></details>}
          {entity.type === "CHARACTER" && <CharacterStateManager projectId={projectId} entityId={entity.id} chapters={chapters} />}
          <button className="text-button" disabled={busy} onClick={() => { const value = window.prompt("编辑详细设定", entity.details); if (value !== null) void updateEntity(entity, { details: value }); }}>编辑详细设定</button>
          <div className="story-item-actions">
            <button className="text-button" disabled={busy} onClick={() => { const value = window.prompt("修改名称", entity.name); if (value?.trim()) void updateEntity(entity, { name: value.trim() }); }}>改名</button>
            <button className="text-button" disabled={busy} onClick={() => { const value = window.prompt("修改简要描述", entity.description); if (value !== null) void updateEntity(entity, { description: value }); }}>修改描述</button>
            <button className="text-button danger-text" disabled={busy} onClick={() => deleteEntity(entity)}>删除</button>
          </div>
        </article>)}
        {!entities.length && <p className="quiet story-empty">还没有人物或世界观设定。添加条目后，这里会成为作品的资料库。</p>}
        {entities.length > 0 && !filteredEntities.length && <p className="quiet story-empty">没有符合当前搜索和筛选条件的设定。</p>}
      </div>
    </> : <StoryMemoryPanel projectId={projectId} />}
  </section>;
}
