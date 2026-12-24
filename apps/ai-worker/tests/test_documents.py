import io
import os

from docx import Document
from fastapi.testclient import TestClient

from novel_worker.main import app

SECRET = "test-worker-secret-with-enough-entropy"


def _docx_bytes() -> bytes:
    document = Document()
    document.add_heading("星海", level=0)
    document.add_heading("第一章 启程", level=1)
    document.add_paragraph("故事开始。")
    stream = io.BytesIO()
    document.save(stream)
    return stream.getvalue()


def test_docx_import_requires_worker_secret(monkeypatch):
    monkeypatch.setenv("AI_WORKER_SHARED_SECRET", SECRET)
    client = TestClient(app)
    response = client.post("/documents/docx/import", files={"file": ("story.docx", _docx_bytes())}
    assert response.status_code == 401


def test_docx_import_extracts_title_and_chapters(monkeypatch):
    monkeypatch.setenv("AI_WORKER_SHARED_SECRET", SECRET)
    client = TestClient(app)
    response = client.post(
            "/documents/docx/import",
            headers={"x-worker-secret": SECRET},
            files={"file": ("story.docx", _docx_bytes(), "application/vnd.openxmlformats-officedocument.wordprocessingml.document")},
        )
    assert response.status_code == 200
    assert response.json()["chapters"][0]["title"] == "第一章 启程"
    assert "故事开始" in response.json()["chapters"][0]["content"]


def test_docx_import_rejects_non_docx(monkeypatch):
    monkeypatch.setenv("AI_WORKER_SHARED_SECRET", SECRET)
    client = TestClient(app)
    response = client.post(
            "/documents/docx/import",
            headers={"x-worker-secret": SECRET},
            files={"file": ("story.txt", b"not a document")},
        )
    assert response.status_code == 415


def test_docx_export_returns_word_document(monkeypatch):
    monkeypatch.setenv("AI_WORKER_SHARED_SECRET", SECRET)
    client = TestClient(app)
    response = client.post(
            "/documents/docx/export",
            headers={"x-worker-secret": SECRET},
            json={"title": "星海", "chapters": [{"title": "第一章", "content": "正文", "sortOrder": 0}]},
        )
    assert response.status_code == 200
    assert response.content[:2] == b"PK"
    parsed = Document(io.BytesIO(response.content))
    assert any(paragraph.text == "第一章" for paragraph in parsed.paragraphs)


def test_docx_export_converts_editor_html_to_text(monkeypatch):
    monkeypatch.setenv("AI_WORKER_SHARED_SECRET", SECRET)
    client = TestClient(app)
    response = client.post(
        "/documents/docx/export",
        headers={"x-worker-secret": SECRET},
        json={"title": "星海", "chapters": [{"title": "第一章", "content": "<p>加粗文本</p><p>第二段</p>", "sortOrder": 0}]},
    )
    parsed = Document(io.BytesIO(response.content))
    text = "\\n".join(paragraph.text for paragraph in parsed.paragraphs)
    assert "加粗文本" in text
    assert "第二段" in text
    assert "<p>" not in text
