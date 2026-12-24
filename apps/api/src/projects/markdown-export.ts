export type ExportableProject = {
  title: string;
  description: string | null;
  genre: string | null;
  createdAt: Date;
  chapters: Array<{ title: string; content: string; wordCount: number; sortOrder: number }>;
  outlineNodes?: ExportableOutlineNode[];
  storyEntities?: ExportableStoryEntity[];
  timelineEvents?: ExportableTimelineEvent[];
  storyMemories?: ExportableStoryMemory[];
};

function decodeEntities(value: string): string {
  return value.replace(/&(?:amp|lt|gt|quot|apos|nbsp|#39|#160|#x[\da-f]+|#\d+);/gi, (entity) => {
    const named: Record<string, string> = {
      "&amp;": "&", "&lt;": "<", "&gt;": ">", "&quot;": '"',
      "&apos;": "'", "&#39;": "'", "&nbsp;": " ", "&#160;": " ",
    };
    const lower = entity.toLowerCase();
    if (named[lower] !== undefined) return named[lower];
    const hex = lower.match(/^&#x([\da-f]+);$/);
    const decimal = lower.match(/^&#(\d+);$/);
    const codePoint = hex ? Number.parseInt(hex[1], 16) : decimal ? Number.parseInt(decimal[1], 10) : NaN;
    try { return Number.isInteger(codePoint) && codePoint >= 0 && codePoint <= 0x10ffff ? String.fromCodePoint(codePoint) : entity; }
    catch { return entity; }
  });
}

function safeMarkdownUrl(raw: string): string | null {
  const url = decodeEntities(raw.trim());
  if (!url || /[\u0000-\u0020<>]/.test(url)) return null;
  if (/^(https?:|mailto:)/i.test(url)) return encodeURI(url).replace(/\(/g, "%28").replace(/\)/g, "%29");
  if (/^(\/|\.{1,2}\/|#)/.test(url) && !url.startsWith("//")) {
    return encodeURI(url).replace(/\(/g, "%28").replace(/\)/g, "%29");
  }
  return null;
}

export function htmlToMarkdown(input: string): string {
  if (!input) return "";
  let value = input
    .replace(/<(script|style)\b[^>]*>[\s\S]*?<\/\1\s*>/gi, "")
    .replace(/<a\b[^>]*\bhref\s*=\s*(["'])(.*?)\1[^>]*>([\s\S]*?)<\/a\s*>/gi, (_tag, _quote: string, href: string, label: string) => {
      const text = label.replace(/<[^>]*>/g, "").trim();
      const url = safeMarkdownUrl(href);
      return url && text ? "[" + text + "](<" + url + ">)" : text;
    })
    .replace(/<img\b[^>]*>/gi, (tag) => {
      const src = tag.match(/\bsrc\s*=\s*(["'])(.*?)\1/i)?.[2];
      if (!src) return "";
      const url = safeMarkdownUrl(src);
      const alt = tag.match(/\balt\s*=\s*(["'])(.*?)\1/i)?.[2] ?? "";
      return url ? "![" + alt.replace(/\]/g, "\\]") + "](<" + url + ">)" : "";
    })
    .replace(/<(script|style)\\b[^>]*>[\\s\\S]*?<\\/\\1\\s*>/gi, "")
    .replace(/<a\\b[^>]*\\bhref\\s*=\\s*(["'])(.*?)\\1[^>]*>([\\s\\S]*?)<\\/a\\s*>/gi, (_tag, _quote: string, href: string, label: string) => {
      const text = label.replace(/<[^>]*>/g, "").trim();
      const url = safeMarkdownUrl(href);
      return url && text ? "[" + text + "](<" + url + ">)" : text;
    })
    .replace(/<img\\b[^>]*>/gi, (tag) => {
      const src = tag.match(/\\bsrc\\s*=\\s*(["'])(.*?)\\1/i)?.[2];
      if (!src) return "";
      const url = safeMarkdownUrl(src);
      const alt = tag.match(/\\balt\\s*=\\s*(["'])(.*?)\\1/i)?.[2] ?? "";
      return url ? "![" + alt.replace(/\\]/g, "\\\\]") + "](<" + url + ">)" : "";
    })
    .replace(/<(script|style)\b[^>]*>[\s\S]*?<\/\1\s*>/gi, "")
    .replace(/<br\s*\/?\s*>/gi, "\n")
    .replace(/<h([1-6])\b[^>]*>/gi, (_tag, level: string) => `\n${"#".repeat(Number(level))} `)
    .replace(/<\/h[1-6]\s*>/gi, "\n\n")
    .replace(/<(p|div)\b[^>]*>/gi, "")
    .replace(/<\/(p|div)\s*>/gi, "\n\n")
    .replace(/<li\b[^>]*>/gi, "- ")
    .replace(/<\/li\s*>/gi, "\n")
    .replace(/<blockquote\b[^>]*>/gi, "\n> ")
    .replace(/<\/blockquote\s*>/gi, "\n\n")
    .replace(/<(strong|b)\b[^>]*>/gi, "**")
    .replace(/<\/(strong|b)\s*>/gi, "**")
    .replace(/<(em|i)\b[^>]*>/gi, "*")
    .replace(/<\/(em|i)\s*>/gi, "*")
    .replace(/<code\b[^>]*>/gi, "`")
    .replace(/<\/code\s*>/gi, "`")
    .replace(/<pre\b[^>]*>/gi, "\n\n```\n")
    .replace(/<\/pre\s*>/gi, "\n```\n\n")
    .replace(/<[^>]*>/g, "");
  value = decodeEntities(value)
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/\r\n?/g, "\n")
    .replace(/[ \t]+\n/g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
  return value;
}

export type ExportableOutlineNode = { id: string; parentId: string | null; title: string; summary: string; sortOrder: number };
export type ExportableStoryEntity = { type: string; name: string; description: string; details: string; sortOrder: number; states?: Array<{ label: string; description: string; sortOrder: number }> };
export type ExportableTimelineEvent = { storyDate: string; title: string; summary: string; sortOrder: number };
export type ExportableStoryMemory = { type: string; status: string; title: string; content: string; sortOrder: number };

function escapeMarkdownText(value: string): string {
  return value.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")
    .replace(/`/g, "\\`").replace(/\*/g, "\\*").replace(/_/g, "\\_")
    .replace(/\[/g, "\\[").replace(/\]/g, "\\]").replace(/\r?\n/g, " ").trim();
}

function renderOutline(nodes: ExportableOutlineNode[]): string[] {
  const children = new Map<string | null, ExportableOutlineNode[]>();
  for (const node of nodes) {
    const siblings = children.get(node.parentId) ?? [];
    siblings.push(node);
    children.set(node.parentId, siblings);
  }
  for (const siblings of children.values()) siblings.sort((a, b) => a.sortOrder - b.sortOrder);
  const visited = new Set<string>();
  const lines: string[] = [];
  const visit = (parentId: string | null, depth: number) => {
    for (const node of children.get(parentId) ?? []) {
      if (visited.has(node.id)) continue;
      visited.add(node.id);
      const summary = node.summary.trim() ? ": " + escapeMarkdownText(node.summary) : "";
      lines.push("  ".repeat(Math.min(depth, 12)) + "- **" + escapeMarkdownText(node.title) + "**" + summary);
      visit(node.id, depth + 1);
    }
  };
  visit(null, 0);
  // Preserve any orphaned or malformed legacy nodes instead of silently dropping them.
  for (const node of nodes) {
    if (!visited.has(node.id)) {
      visited.add(node.id);
      lines.push("- **" + escapeMarkdownText(node.title) + "**" + (node.summary.trim() ? ": " + escapeMarkdownText(node.summary) : ""));
    }
  }
  return lines;
}

export function renderProjectMarkdown(project: ExportableProject): string {
  const outlineNodes = project.outlineNodes ?? [];
  const storyEntities = project.storyEntities ?? [];
  const timelineEvents = project.timelineEvents ?? [];
  const storyMemories = project.storyMemories ?? [];
  const lines = [
    "# " + escapeMarkdownText(project.title.trim() || "未命名作品"),
    "",
    project.genre ? "**题材：** " + escapeMarkdownText(project.genre) : "",
    project.description?.trim() ? escapeMarkdownText(project.description.trim()) : "",
    "",
  ];
  if (outlineNodes.length) {
    lines.push("---", "", "## 故事大纲", "", ...renderOutline(outlineNodes), "");
  }
  if (storyEntities.length) {
    const labels: Record<string, string> = { CHARACTER: "人物", LOCATION: "地点", FACTION: "势力", ITEM: "物品", CONCEPT: "概念", EVENT: "事件" };
    lines.push("---", "", "## 人物与世界观设定", "");
    const types = [...new Set(storyEntities.map((entity) => entity.type))].sort();
    for (const type of types) {
      lines.push("### " + (labels[type] ?? type), "");
      const entries = storyEntities.filter((entity) => entity.type === type).sort((a, b) => a.sortOrder - b.sortOrder);
      for (const entity of entries) {
        lines.push("- **" + escapeMarkdownText(entity.name) + "**" + (entity.description.trim() ? " — " + escapeMarkdownText(entity.description) : ""));
        if (entity.details.trim()) {
          lines.push(...entity.details.split(/\r?\n/).map((line) => "  > " + escapeMarkdownText(line)));
        }
        for (const state of [...(entity.states ?? [])].sort((a, b) => a.sortOrder - b.sortOrder)) {
          lines.push("  - **状态：" + escapeMarkdownText(state.label) + "**" + (state.description.trim() ? " — " + escapeMarkdownText(state.description) : ""));
        }
      }
      lines.push("");
    }
  }
  if (timelineEvents.length) {
    lines.push("---", "", "## 故事时间线", "");
    for (const event of [...timelineEvents].sort((a, b) => a.sortOrder - b.sortOrder)) {
      const date = event.storyDate.trim() ? escapeMarkdownText(event.storyDate) + " · " : "";
      lines.push("- **" + date + escapeMarkdownText(event.title) + "**");
      if (event.summary.trim()) lines.push("  - " + escapeMarkdownText(event.summary));
    }
    lines.push("");
  }
  if (storyMemories.length) {
    lines.push("---", "", "## 故事记忆与伏笔", "");
    for (const memory of [...storyMemories].sort((a, b) => a.type.localeCompare(b.type) || a.sortOrder - b.sortOrder)) {
      const typeLabel = memory.type === "FORESHADOWING" ? "伏笔" : "故事记忆";
      const statusLabel = memory.status === "RESOLVED" ? "已解决" : "进行中";
      lines.push("- **[" + typeLabel + " · " + statusLabel + "] " + escapeMarkdownText(memory.title) + "**");
      if (memory.content.trim()) lines.push(...memory.content.split(/\r?\n/).map((line) => "  > " + escapeMarkdownText(line)));
    }
    lines.push("");
  }
  lines.push("---", "", "## 章节目录", "",
    ...project.chapters.map((chapter, index) => (index + 1) + ". [" + escapeMarkdownText(chapter.title) + "](#chapter-" + (index + 1) + ")"),
    "", "---", "");
  for (const [index, chapter] of project.chapters.entries()) {
    lines.push(`<a id="chapter-${index + 1}"></a>`, "## " + escapeMarkdownText(chapter.title), "", htmlToMarkdown(chapter.content), "", `<!-- 字数：${chapter.wordCount} -->`, "", "---", "");
  }
  return `<!-- Novel Studio Markdown Export | ${project.createdAt.toISOString()} -->\n\n${lines.filter((line) => line !== undefined).join("\n").replace(/\n{4,}/g, "\n\n\n").trim()}\n`;
}