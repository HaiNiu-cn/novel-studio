from __future__ import annotations

import hmac
import io
import os
import zipfile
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


@router.post("/docx/import")
async def import_docx(file: UploadFile = File(...),  # noqa: B008 x_worker_secret: str | None = Header(default=None)):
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
                chapters.append({"title": current_title, "content": "\n\n".join(current_lines), "sortOrder": len(chapters)})
            elif not chapters and current_title is None and style == "title":
                title = value
                continue
            current_title = value
            current_lines = []
        else:
            if current_title is None:
                current_title = "第一章"
            current_lines.append(value)
    if current_title is not None:
        chapters.append({"title": current_title, "content": "\n\n".join(current_lines), "sortOrder": len(chapters)})
    if not chapters:
        chapters = [{"title": "第一章", "content": "\n\n".join(_paragraph_text(p) for p in document.paragraphs if _paragraph_text(p)), "sortOrder": 0}]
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
        for block in editor_content_to_text(chapter.content).replace("\r\n", "\n").split("\n"):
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
