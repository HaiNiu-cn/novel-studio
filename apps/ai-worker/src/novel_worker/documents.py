from __future__ import annotations

import hmac
import io
import os
import zipfile
from html import escape
from html.parser import HTMLParser
from typing import Any, ClassVar

from docx import Document
from fastapi import APIRouter, File, Header, HTTPException, UploadFile
from fastapi.responses import StreamingResponse
from pydantic import BaseModel, Field

router = APIRouter(prefix="/documents", tags=["documents"])
MAX_DOCX_BYTES = 10 * 1024 * 1024


def require_worker_secret(provided: str | None) -> None:
    expected = os.getenv("AI_WORKER_SHARED_SECRET", "")
    if not expected or not provided or not hmac.compare_digest(expected, provided):
        raise HTTPException(status_code=401, detail="Unauthorized")


class ExportChapter(BaseModel):
    title: str = Field(min_length=1, max_length=160)
    content: str = ""
    sortOrder: int = 0


class ExportRequest(BaseModel):
    title: str = Field(min_length=1, max_length=120)
    description: str | None = None
    genre: str | None = None
    chapters: list[ExportChapter] = Field(default_factory=list, max_length=2000)


def _paragraph_text(paragraph) -> str:
    return paragraph.text.strip()


def _paragraph_html(paragraph) -> str:
    parts: list[str] = []
    for run in paragraph.runs:
        value = escape(run.text).replace("\n", "<br>")
        if not value:
            continue
        if run.bold:
            value = f"<strong>{value}</strong>"
        if run.italic:
            value = f"<em>{value}</em>"
        if run.underline:
            value = f"<u>{value}</u>"
        if run.font.strike:
            value = f"<s>{value}</s>"
        parts.append(value)
    return "".join(parts).strip()


def _paragraph_tag(paragraph) -> str:
    style = (paragraph.style.name or "").lower() if paragraph.style else ""
    if style.startswith("heading 2") or style in {"标题 2"}:
        return "h2"
    if style.startswith("heading 3") or style in {"标题 3"}:
        return "h3"
    if style.startswith("list bullet") or style.startswith("list number"):
        return "li"
    if style.startswith("quote") or style in {"引用"}:
        return "blockquote"
    return "p"


class _EditorHtmlText(HTMLParser):
    BLOCK_TAGS: ClassVar[set[str]] = {"p", "div", "h1", "h2", "h3", "h4", "li", "blockquote"}

    def __init__(self):
        super().__init__(convert_charrefs=True)
        self.parts: list[str] = []
        self.skip_depth = 0

    def handle_starttag(self, tag: str, attrs):
        if tag in {"script", "style"}:
            self.skip_depth += 1
            return
        if self.skip_depth:
            return
        if tag in self.BLOCK_TAGS and self.parts and not self.parts[-1].endswith("\n"):
            self.parts.append("\n")

    def handle_endtag(self, tag: str):
        if tag in {"script", "style"} and self.skip_depth:
            self.skip_depth -= 1
            return
        if self.skip_depth:
            return
        if tag in self.BLOCK_TAGS:
            self.parts.append("\n")

    def handle_data(self, data: str):
        if not self.skip_depth:
            self.parts.append(data)

    def text(self) -> str:
        return "".join(self.parts).replace("\xa0", " ").strip()


def editor_content_to_text(value: str) -> str:
    parser = _EditorHtmlText()
    parser.feed(value)
    parser.close()
    return parser.text()



class _EditorHtmlDocumentParser(HTMLParser):
    BLOCKS: ClassVar[dict[str, str]] = {
        "p": "paragraph", "div": "paragraph", "h1": "heading", "h2": "heading",
        "h3": "heading", "h4": "heading", "blockquote": "quote", "li": "bullet",
        "br": "break",
    }

    def __init__(self):
        super().__init__(convert_charrefs=True)
        self.blocks: list[dict[str, Any]] = []
        self.current: dict[str, Any] = {"kind": "paragraph", "runs": []}
        self.marks = {"bold": False, "italic": False, "underline": False, "strike": False}
        self.skip_depth = 0
        self.list_stack: list[str] = []

    def _flush(self):
        if self.current["runs"]:
            self.blocks.append(self.current)
        self.current = {"kind": "paragraph", "runs": []}

    def handle_starttag(self, tag: str, attrs):
        if tag in {"script", "style"}:
            self.skip_depth += 1
            return
        if self.skip_depth:
            return
        if tag in {"strong", "b"}:
            self.marks["bold"] = True
        elif tag in {"em", "i"}:
            self.marks["italic"] = True
        elif tag == "u":
            self.marks["underline"] = True
        elif tag in {"s", "del", "strike"}:
            self.marks["strike"] = True
        elif tag in {"ul", "ol"}:
            self.list_stack.append(tag)
        elif tag in self.BLOCKS:
            kind = self.BLOCKS[tag]
            if kind == "break":
                self.handle_data("\\n")
            else:
                self._flush()
                if tag == "li" and self.list_stack:
                    kind = "bullet" if self.list_stack[-1] == "ul" else "number"
                self.current["kind"] = kind

    def handle_endtag(self, tag: str):
        if tag in {"script", "style"} and self.skip_depth:
            self.skip_depth -= 1
            return
        if self.skip_depth:
            return
        if tag in {"strong", "b"}:
            self.marks["bold"] = False
        elif tag in {"em", "i"}:
            self.marks["italic"] = False
        elif tag == "u":
            self.marks["underline"] = False
        elif tag in {"s", "del", "strike"}:
            self.marks["strike"] = False
        elif tag in {"ul", "ol"} and self.list_stack:
            self.list_stack.pop()
        elif tag in {"p", "div", "h1", "h2", "h3", "h4", "li", "blockquote"}:
            self._flush()

    def handle_data(self, data: str):
        if not self.skip_depth and data:
            self.current["runs"].append({"text": data, **self.marks})

    def close(self):
        super().close()
        self._flush()


@router.post("/docx/import")
async def import_docx(file: UploadFile = File(...), x_worker_secret: str | None = Header(default=None)):  # noqa: B008
    require_worker_secret(x_worker_secret)
    if not file.filename or not file.filename.lower().endswith(".docx"):
        raise HTTPException(status_code=415, detail="仅支持 .docx 文件")
    payload = await file.read(MAX_DOCX_BYTES + 1)
    if len(payload) > MAX_DOCX_BYTES:
        raise HTTPException(status_code=413, detail="DOCX 文件不能超过 10 MB")
    try:
        with zipfile.ZipFile(io.BytesIO(payload)) as archive:
            entries = archive.infolist()
            if len(entries) > 2000 or sum(entry.file_size for entry in entries) > 50 * 1024 * 1024:
                raise HTTPException(status_code=413, detail="DOCX 解压后内容超过安全限制")
        document = Document(io.BytesIO(payload))
    except HTTPException:
        raise
    except Exception as exc:
        raise HTTPException(status_code=400, detail="DOCX 文件无法解析") from exc

    title = "导入的 Word 文档"
    chapters: list[dict[str, Any]] = []
    current_title: str | None = None
    current_lines: list[str] = []
    for paragraph in document.paragraphs:
        value = _paragraph_text(paragraph)
        if not value:
            continue
        style = (paragraph.style.name or "").lower() if paragraph.style else ""
        is_heading = style.startswith("heading 1") or style in {"标题 1", "title"}
        if is_heading:
            if current_title is not None:
                chapters.append({"title": current_title, "content": "\\n".join(current_lines), "sortOrder": len(chapters)})
            elif not chapters and current_title is None and style == "title":
                title = value
                continue
            current_title = value
            current_lines = []
        else:
            if current_title is None:
                current_title = "第一章"
            tag = _paragraph_tag(paragraph)
            current_lines.append(f"<{tag}>{_paragraph_html(paragraph) or escape(value)}</{tag}>")
    if current_title is not None:
        chapters.append({"title": current_title, "content": "\\n".join(current_lines), "sortOrder": len(chapters)})
    if not chapters:
        fallback = [f"<p>{_paragraph_html(p) or escape(_paragraph_text(p))}</p>" for p in document.paragraphs if _paragraph_text(p)]
        chapters = [{"title": "第一章", "content": "\\n".join(fallback), "sortOrder": 0}]
    return {"title": title, "chapters": chapters}


@router.post("/docx/export")
async def export_docx(payload: ExportRequest, x_worker_secret: str | None = Header(default=None)):
    require_worker_secret(x_worker_secret)
    document = Document()
    document.add_heading(payload.title, 0)
    if payload.genre:
        document.add_paragraph(f"题材：{payload.genre}")
    if payload.description:
        document.add_paragraph(payload.description)
    for chapter in sorted(payload.chapters, key=lambda item: item.sortOrder):
        document.add_heading(chapter.title, level=1)
        parser = _EditorHtmlDocumentParser()
        parser.feed(chapter.content)
        parser.close()
        for block in parser.blocks:
            paragraph = document.add_paragraph()
            if block["kind"] == "heading":
                paragraph.style = "Heading 2"
            elif block["kind"] == "quote":
                paragraph.style = "Quote"
            elif block["kind"] == "bullet":
                paragraph.style = "List Bullet"
            elif block["kind"] == "number":
                paragraph.style = "List Number"
            for run_data in block["runs"]:
                run = paragraph.add_run(run_data["text"])
                run.bold = run_data["bold"]
                run.italic = run_data["italic"]
                run.underline = run_data["underline"]
                run.font.strike = run_data["strike"]
        if not parser.blocks:
            for block in editor_content_to_text(chapter.content).replace("\\r\\n", "\\n").split("\\n"):
                if block.strip():
                    document.add_paragraph(block.strip())
    output = io.BytesIO()
    document.save(output)
    output.seek(0)
    filename = "novel-studio-export.docx"
    return StreamingResponse(
        output,
        media_type="application/vnd.openxmlformats-officedocument.wordprocessingml.document",
        headers={"Content-Disposition": f'attachment; filename="{filename}"', "Cache-Control": "no-store"},
    )
