export type ExportableProject = {
  title: string;
  description: string | null;
  genre: string | null;
  createdAt: Date;
  chapters: Array<{ title: string; content: string; wordCount: number; sortOrder: number }>;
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

export function htmlToMarkdown(input: string): string {
  if (!input) return "";
  let value = input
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
    .replace(/\r\n?/g, "\n")
    .replace(/[ \t]+\n/g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
  return value;
}

export function renderProjectMarkdown(project: ExportableProject): string {
  const lines = [
    `# ${project.title.trim() || "未命名作品"}`,
    "",
    project.genre ? `**题材：** ${project.genre}` : "",
    project.description?.trim() ? project.description.trim() : "",
    "",
    "---",
    "",
    "## 章节目录",
    "",
    ...project.chapters.map((chapter, index) => `${index + 1}. [${chapter.title}](#chapter-${index + 1})`),
    "",
    "---",
    "",
  ];
  for (const [index, chapter] of project.chapters.entries()) {
    lines.push(`<a id="chapter-${index + 1}"></a>`, `## ${chapter.title}`, "", htmlToMarkdown(chapter.content), "", `<!-- 字数：${chapter.wordCount} -->`, "", "---", "");
  }
  return `<!-- Novel Studio Markdown Export | ${project.createdAt.toISOString()} -->\n\n${lines.filter((line) => line !== undefined).join("\n").replace(/\n{4,}/g, "\n\n\n").trim()}\n`;
}
