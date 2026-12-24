import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { test } from "node:test";

const require = createRequire(import.meta.url);
const { htmlToMarkdown, renderProjectMarkdown } = require("../dist/projects/markdown-export.js");

test("converts editor HTML to readable Markdown and decodes entities", () => {
  assert.equal(
    htmlToMarkdown("<h2>标题</h2><p><strong>加粗</strong> &amp; <em>强调</em><br>下一行</p><ul><li>第一项</li><li>第二项</li></ul>"),
    "## 标题\n\n**加粗** & *强调*\n下一行\n\n- 第一项\n- 第二项",
  );
});

test("preserves safe links and images while stripping unsafe link protocols", () => {
  assert.equal(
    htmlToMarkdown('<p><a href="https://example.com/story?a=1&amp;b=2"><strong>参考资料</strong></a> <a href="javascript:alert(1)">不安全链接</a></p><img src="/uploads/cover.png" alt="封面">'),
    '[参考资料](<https://example.com/story?a=1&b=2>) 不安全链接\\n\\n![封面](</uploads/cover.png>)',
  );
});

test("removes embedded script and style content from exported text", () => {
  assert.equal(htmlToMarkdown("<p>正文</p><script>alert(1)</script><style>.x{}</style>"), "正文");
  assert.equal(htmlToMarkdown("<p>Literal &lt;script&gt; is text</p>"), "Literal &lt;script&gt; is text");
});

test("exports chapter order, metadata, and all chapter content", () => {
  const markdown = renderProjectMarkdown({
    title: "星海",
    description: "一段旅程",
    genre: "科幻",
    createdAt: new Date("2026-12-23T00:00:00.000Z"),
    chapters: [
      { title: "启程", content: "<p>第一章正文</p>", wordCount: 4, sortOrder: 1 },
      { title: "归航", content: "第二章正文", wordCount: 4, sortOrder: 2 },
    ],
  });
  assert.ok(markdown.indexOf("## 启程") < markdown.indexOf("## 归航"));
  assert.match(markdown, /第一章正文/);
  assert.match(markdown, /第二章正文/);
  assert.match(markdown, /题材：\*\* 科幻/);
});

test("exports nested story outline and typed story bible entries", () => {
  const markdown = renderProjectMarkdown({
    title: "星海",
    description: "设定集",
    genre: "科幻",
    createdAt: new Date("2026-12-24T00:00:00.000Z"),
    chapters: [{ title: "启程", content: "<p>正文</p>", wordCount: 2, sortOrder: 1 }],
    outlineNodes: [
      { id: "root", parentId: null, title: "第一幕", summary: "主角登场", sortOrder: 0 },
      { id: "child", parentId: "root", title: "意外来客", summary: "推动冲突", sortOrder: 0 },
      { id: "second", parentId: null, title: "第二幕", summary: "局势升级", sortOrder: 1 },
    ],
    storyEntities: [
      { type: "CHARACTER", name: "林澈", description: "主角", details: "来自北境\n擅长调查", sortOrder: 0, states: [{ label: "受伤", description: "左臂骨折", sortOrder: 0 }] },
      { type: "LOCATION", name: "雾港", description: "边境城市", details: "", sortOrder: 0 },
    ],
  });
  assert.ok(markdown.indexOf("## 故事大纲") < markdown.indexOf("## 人物与世界观设定"));
  assert.ok(markdown.indexOf("- **第一幕**") < markdown.indexOf("  - **意外来客**"));
  assert.ok(markdown.indexOf("  - **意外来客**") < markdown.indexOf("- **第二幕**"));
  assert.match(markdown, /### 人物/);
  assert.match(markdown, /林澈/);
  assert.match(markdown, /来自北境/);
  assert.match(markdown, /擅长调查/);
  assert.match(markdown, /状态：受伤/);
  assert.match(markdown, /左臂骨折/);
  assert.match(markdown, /### 地点/);
  assert.match(markdown, /雾港/);
  assert.ok(markdown.indexOf("## 人物与世界观设定") < markdown.indexOf("## 章节目录"));
});

test("escapes markup in exported project and story labels", () => {
  const markdown = renderProjectMarkdown({
    title: "<script>alert(1)</script>",
    description: null,
    genre: null,
    createdAt: new Date("2026-12-24T00:00:00.000Z"),
    chapters: [],
    storyEntities: [{ type: "CHARACTER", name: "<img src=x>", description: "", details: "", sortOrder: 0 }],
  });
  assert.match(markdown, /&lt;script&gt;/);
  assert.match(markdown, /&lt;img src=x&gt;/);
  assert.doesNotMatch(markdown, /<script>/);
});

test("exports story timeline events in their configured order", () => {
  const markdown = renderProjectMarkdown({
    title: "时间线作品", description: null, genre: null,
    createdAt: new Date("2026-12-24T00:00:00.000Z"),
    chapters: [],
    timelineEvents: [
      { storyDate: "第 2 年", title: "城门失守", summary: "战争开始", sortOrder: 2 },
      { storyDate: "第 1 年", title: "主角出生", summary: "故事起点", sortOrder: 1 },
    ],
  });
  assert.ok(markdown.indexOf("主角出生") < markdown.indexOf("城门失守"));
  assert.match(markdown, /## 故事时间线/);
  assert.match(markdown, /第 1 年/);
  assert.match(markdown, /战争开始/);
});

test("exports story memories and foreshadowing status", () => {
  const markdown = renderProjectMarkdown({
    title: "伏笔测试", description: null, genre: null, createdAt: new Date("2026-12-24T00:00:00.000Z"), chapters: [],
    storyMemories: [
      { type: "FORESHADOWING", status: "ACTIVE", title: "钟楼三声", content: "第三幕回收", sortOrder: 1 },
      { type: "MEMORY", status: "RESOLVED", title: "旧钥匙", content: "已经使用", sortOrder: 0 },
    ],
  });
  assert.match(markdown, /## 故事记忆与伏笔/);
  assert.match(markdown, /伏笔 · 进行中/);
  assert.match(markdown, /故事记忆 · 已解决/);
  assert.ok(markdown.indexOf("钟楼三声") < markdown.indexOf("旧钥匙"));
  assert.match(markdown, /第三幕回收/);
});
