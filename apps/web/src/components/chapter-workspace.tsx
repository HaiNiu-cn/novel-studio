"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { EditorContent, useEditor } from "@tiptap/react";
import StarterKit from "@tiptap/starter-kit";
import { AiWritingTools } from "./ai-writing-tools";
import { StoryBiblePanel } from "./story-bible-panel";
import { StoryTimelinePanel } from "./story-timeline-panel";

type Chapter = {
  id: string;
  title: string;
  content: string;
  sortOrder: number;
  status: string;
  version: number;
  wordCount: number;
};
type Project = { id: string; title: string; genre: string | null; chapters: Chapter[] };
type ChapterVersion = {
  id: string;
  version: number;
  title: string;
  wordCount: number;
  createdAt: string;
};
type SaveState = "saved" | "dirty" | "saving" | "error" | "conflict";

const SAVE_DELAY_MS = 1200;
const EDITOR_HTML_TAG = /<\/?(?:p|h[1-6]|ul|ol|li|blockquote|pre|strong|em|s|code|br|hr)\b[^>]*>/i;

function toEditorHtml(content: string): string {
  if (!content) return "";
  if (EDITOR_HTML_TAG.test(content)) return content;
  const escaped = content
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/\r?\n/g, "<br>");
  return `<p>${escaped}</p>`;
}

function toPlainText(content: string): string {
  if (!EDITOR_HTML_TAG.test(content)) return content;
  return content
    .replace(/<[^>]*>/g, " ")
    .replace(/&nbsp;|&#160;/gi, " ")
    .replace(/&amp;/gi, "&")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">")
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'");
}

export function ChapterWorkspace({ projectId }: { projectId: string }) {
  const router = useRouter();
  const activeChapterId = useRef<string | null>(null);
  const editRevision = useRef(0);
  const [project, setProject] = useState<Project | null>(null);
  const [chapters, setChapters] = useState<Chapter[]>([]);
  const [selected, setSelected] = useState<Chapter | null>(null);
  const [title, setTitle] = useState("");
  const [content, setContent] = useState("");
  const [plainText, setPlainText] = useState("");
  const [versions, setVersions] = useState<ChapterVersion[]>([]);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [dirty, setDirty] = useState(false);
  const [saving, setSaving] = useState(false);
  const [saveNow, setSaveNow] = useState(false);
  const [saveState, setSaveState] = useState<SaveState>("saved");

  const editor = useEditor({
    extensions: [StarterKit],
    content: "",
    immediatelyRender: false,
    editorProps: {
      attributes: {
        class: "chapter-rich-editor",
        "aria-label": "章节正文",
        spellcheck: "true",
      },
    },
    onUpdate: ({ editor: currentEditor }) => {
      setContent(currentEditor.getHTML());
      setPlainText(currentEditor.getText());
      editRevision.current += 1;
      setDirty(true);
      setSaveState("dirty");
    },
  });

  useEffect(() => {
    if (!editor || !selected) return;
    editor.commands.setContent(toEditorHtml(selected.content || ""), { emitUpdate: false });
    setPlainText(editor.getText());
  }, [editor, selected?.id]);

  useEffect(() => {
    editor?.setEditable(!busy);
  }, [editor, busy]);

  useEffect(() => {
    if (!dirty && !saving) return;
    const preventLoss = (event: BeforeUnloadEvent) => {
      event.preventDefault();
      event.returnValue = "";
    };
    window.addEventListener("beforeunload", preventLoss);
    return () => window.removeEventListener("beforeunload", preventLoss);
  }, [dirty, saving]);

  async function loadVersions(chapterId: string) {
    const response = await fetch(`/api/projects/${projectId}/chapters/${chapterId}/versions`, { cache: "no-store" });
    if (response.ok && activeChapterId.current === chapterId) setVersions(await response.json());
  }

  async function selectChapter(chapter: Chapter, force = false) {
    if (!force && (dirty || saving || saveState === "error" || saveState === "conflict")) return;
    activeChapterId.current = chapter.id;
    setError("");
    const detail = await fetch(`/api/projects/${projectId}/chapters/${chapter.id}`, { cache: "no-store" });
    if (detail.status === 401) { router.replace("/login"); return; }
    const data = await detail.json();
    if (!detail.ok) throw new Error(data.message || "章节加载失败");
    if (activeChapterId.current !== chapter.id) return;
    const fullChapter = data as Chapter;
    setSelected(fullChapter);
    setTitle(fullChapter.title);
    setContent(fullChapter.content);
    setPlainText(toPlainText(fullChapter.content));
    editRevision.current = 0;
    setDirty(false);
    setSaveState("saved");
    setSaveNow(false);
    await loadVersions(chapter.id);
  }

  async function load() {
    const response = await fetch(`/api/projects/${projectId}`, { cache: "no-store" });
    if (response.status === 401) { router.replace("/login"); return; }
    const data = await response.json();
    if (!response.ok) throw new Error(data.message || "作品加载失败");
    setProject(data);
    setChapters(data.chapters);
    if (data.chapters.length) await selectChapter(data.chapters[0] as Chapter, true);
  }

  useEffect(() => {
    load().catch((err) => setError(err instanceof Error ? err.message : "加载失败"));
    // Initial load is scoped to the project route.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [projectId]);

  useEffect(() => {
    if (!selected || !dirty || saving || saveState === "error" || saveState === "conflict") return;
    const chapterId = selected.id;
    const revision = editRevision.current;
    const timer = window.setTimeout(async () => {
      if (activeChapterId.current !== chapterId) return;
      setSaving(true);
      setSaveState("saving");
      setError("");
      try {
        const response = await fetch(`/api/projects/${projectId}/chapters/${chapterId}`, {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ expectedVersion: selected.version, title, content }),
        });
        const data = await response.json();
        if (response.status === 409) {
          setSaveState("conflict");
          setError("检测到版本冲突：章节已在其他窗口更新。请重新加载服务器版本后继续。");
          return;
        }
        if (!response.ok) throw new Error(data.message || "自动保存失败");
        if (activeChapterId.current !== chapterId) return;
        const updated = data as Chapter;
        setSelected(updated);
        setChapters((current) => current.map((item) => item.id === updated.id ? updated : item));
        if (editRevision.current === revision) {
          setDirty(false);
          setSaveState("saved");
        } else {
          setDirty(true);
          setSaveState("dirty");
        }
        void loadVersions(chapterId);
      } catch (err) {
        setSaveState("error");
        setError(err instanceof Error ? err.message : "自动保存失败");
      } finally {
        setSaving(false);
        setSaveNow(false);
      }
    }, saveNow ? 0 : SAVE_DELAY_MS);
    return () => window.clearTimeout(timer);
  }, [selected, title, content, dirty, saving, saveState, saveNow, projectId]);

  async function createChapter() {
    if (dirty || saving || busy) return;
    setBusy(true);
    setError("");
    try {
      const response = await fetch(`/api/projects/${projectId}/chapters`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ title: `第 ${chapters.length + 1} 章` }),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.message || "创建章节失败");
      setChapters((current) => [...current, data]);
      await selectChapter(data as Chapter, true);
    } catch (err) {
      setError(err instanceof Error ? err.message : "创建失败");
    } finally {
      setBusy(false);
    }
  }

  async function moveChapter(chapter: Chapter, direction: "UP" | "DOWN") {
    setBusy(true);
    setError("");
    try {
      const response = await fetch(`/api/projects/${encodeURIComponent(projectId)}/chapters/${encodeURIComponent(chapter.id)}/reorder`, {
        method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ direction }),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.message || "调整章节顺序失败");
      if (data.moved) {
        const refreshed = await fetch(`/api/projects/${encodeURIComponent(projectId)}/chapters`, { cache: "no-store" });
        const chaptersData = await refreshed.json();
        if (!refreshed.ok) throw new Error(chaptersData.message || "刷新章节目录失败");
        setChapters(chaptersData as Chapter[]);
        setSelected((current) => current?.id === chapter.id ? { ...current, sortOrder: data.sortOrder } : current);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "调整章节顺序失败");
    } finally {
      setBusy(false);
    }
  }

  function changeTitle(value: string) {
    setTitle(value);
    editRevision.current += 1;
    setDirty(true);
    setSaveState("dirty");
  }

  async function restoreVersion(version: ChapterVersion) {
    if (!selected || dirty || saving || busy) return;
    if (!window.confirm(`确定将章节恢复到 v${version.version}「${version.title}」吗？当前内容会自动保存为一个新历史版本。`)) return;
    setBusy(true);
    setError("");
    try {
      const response = await fetch(
        `/api/projects/${projectId}/chapters/${selected.id}/versions/${version.version}/restore`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ expectedVersion: selected.version }),
        },
      );
      const data = await response.json();
      if (response.status === 409) {
        setSaveState("conflict");
        setError("章节已在其他窗口更新，请重新加载后再恢复历史版本。");
        return;
      }
      if (!response.ok) throw new Error(data.message || "恢复历史版本失败");
      const restored = data as Chapter;
      setSelected(restored);
      setTitle(restored.title);
      setContent(restored.content);
      editor?.commands.setContent(toEditorHtml(restored.content || ""), { emitUpdate: false });
      setPlainText(editor?.getText() ?? toPlainText(restored.content));
      editRevision.current = 0;
      setDirty(false);
      setSaveState("saved");
      await loadVersions(restored.id);
      setChapters((current) => current.map((item) => item.id === restored.id ? restored : item));
    } catch (err) {
      setError(err instanceof Error ? err.message : "恢复失败");
    } finally {
      setBusy(false);
    }
  }

  async function reloadCurrentChapter() {
    if (!selected) return;
    await selectChapter(selected, true).catch((err) => setError(err instanceof Error ? err.message : "重新加载失败"));
  }

  const navigationLocked = dirty || saving || busy || saveState === "error" || saveState === "conflict";
  const saveLabel = saveState === "saving" ? "正在保存…" :
    saveState === "dirty" ? "有未保存修改" :
    saveState === "error" ? "保存失败" :
    saveState === "conflict" ? "版本冲突" : "已自动保存";

  return <div className="editor-shell">
    <header className="editor-topbar">
      <Link href="/" className="brand"><span className="brand-mark">N</span> Novel Studio</Link>
      <div className="breadcrumb">{project?.title || "正在加载作品"}</div>
      <Link href="/" className="quiet" onClick={(event) => {
        if (dirty || saving || saveState === "error" || saveState === "conflict") {
          event.preventDefault();
          setError("请先完成保存或解决版本冲突，再离开编辑器。");
        }
      }}>返回作品列表</Link>
    </header>
    <div className="editor-layout">
      <aside className="chapter-sidebar">
        <div className="section-head">
          <h2>章节目录</h2>
          <button className="icon-button" onClick={createChapter} disabled={navigationLocked} aria-label="新建章节">＋</button>
        </div>
        {chapters.map((chapter, index) => <div className="chapter-nav-row" key={chapter.id}>
          <button
            className={`chapter-nav ${selected?.id === chapter.id ? "selected" : ""}`}
            onClick={() => selectChapter(chapter).catch((err) => setError(err instanceof Error ? err.message : "章节加载失败"))}
            disabled={navigationLocked}
          >
            <span>{chapter.title}</span><small>{chapter.wordCount} 字</small>
          </button>
          <div className="chapter-order-actions">
            <button type="button" className="chapter-order-button" aria-label={`将${chapter.title}上移`} title="上移章节" disabled={navigationLocked || index === 0} onClick={() => void moveChapter(chapter, "UP")}>↑</button>
            <button type="button" className="chapter-order-button" aria-label={`将${chapter.title}下移`} title="下移章节" disabled={navigationLocked || index === chapters.length - 1} onClick={() => void moveChapter(chapter, "DOWN")}>↓</button>
          </div>
        </div>)}
        {!chapters.length && <p className="quiet">还没有章节，点击 + 开始写作。</p>}
      </aside>
      <main className="editor-main">
        <div className="eyebrow">{project?.genre || "Novel project"}</div>
        {selected ? <>
          <div className="writing-form">
            <input className="chapter-title-input" value={title} onChange={(event) => changeTitle(event.target.value)} maxLength={160} aria-label="章节标题" disabled={busy} />
            <div className="editor-meta">
              <span>版本 v{selected.version} · {Array.from(plainText.replace(/\s/g, "")).length} 字</span>
              <span className={`save-indicator ${saveState}`}>{saveLabel}</span>
            </div>
            <div className="chapter-toolbar" role="toolbar" aria-label="文本格式">
              <button type="button" disabled={!editor || busy} aria-pressed={editor?.isActive("bold") ?? false} onClick={() => editor?.chain().focus().toggleBold().run()}>B</button>
              <button type="button" disabled={!editor || busy} aria-pressed={editor?.isActive("italic") ?? false} onClick={() => editor?.chain().focus().toggleItalic().run()}><i>I</i></button>
              <button type="button" disabled={!editor || busy} aria-pressed={editor?.isActive("heading", { level: 2 }) ?? false} onClick={() => editor?.chain().focus().toggleHeading({ level: 2 }).run()}>H2</button>
              <button type="button" disabled={!editor || busy} aria-pressed={editor?.isActive("bulletList") ?? false} onClick={() => editor?.chain().focus().toggleBulletList().run()}>• 列表</button>
              <button type="button" disabled={!editor || busy} aria-pressed={editor?.isActive("orderedList") ?? false} onClick={() => editor?.chain().focus().toggleOrderedList().run()}>1. 列表</button>
              <button type="button" disabled={!editor || busy} onClick={() => editor?.chain().focus().undo().run()}>撤销</button>
              <button type="button" disabled={!editor || busy} onClick={() => editor?.chain().focus().redo().run()}>重做</button>
            </div>
            <EditorContent editor={editor} />
            {error && <p className="form-error" role="alert">{error}</p>}
            <div className="editor-actions">
              <span className="quiet">内容会在停止输入后自动保存，并保留历史版本</span>
              {saveState === "conflict" ? <button className="secondary-button" onClick={reloadCurrentChapter} disabled={busy}>重新加载</button> :
                saveState === "error" ? <button className="primary-button compact" onClick={() => { setSaveState("dirty"); setSaveNow(true); }}>重试保存</button> :
                <button className="primary-button compact" onClick={() => setSaveNow(true)} disabled={!dirty || saving}>{saving ? "保存中…" : "立即保存"}</button>}
            </div>
          </div>
          <AiWritingTools projectId={projectId} chapterId={selected.id} context={plainText} />
          <section className="version-panel">
            <h3>历史版本</h3>
            {versions.length ? versions.map((version) => <div className="version-row" key={version.id}>
              <div><span>v{version.version} · {version.title}</span><small>{new Date(version.createdAt).toLocaleString("zh-CN")}</small></div>
              <button className="secondary-button" disabled={navigationLocked} onClick={() => restoreVersion(version)}>恢复此版本</button>
            </div>) : <p className="quiet">保存修改后会在这里记录旧版本。</p>}
          </section>
        </> : <div className="empty-state">
          <strong>开始写作</strong><p>创建第一章，或从左侧选择已有章节。</p>
          <button className="small-button" onClick={createChapter} disabled={busy}>新建章节</button>
        </div>}
        <StoryBiblePanel projectId={projectId} />
        <StoryTimelinePanel projectId={projectId} />
      </main>
    </div>
  </div>;
}
