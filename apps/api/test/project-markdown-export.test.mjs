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

test("removes embedded script and style content from exported text", () => {
  assert.equal(htmlToMarkdown("<p>正文</p><script>alert(1)</script><style>.x{}</style>"), "正文");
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
