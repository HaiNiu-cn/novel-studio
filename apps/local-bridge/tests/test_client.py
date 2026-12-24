import pytest

from novel_bridge.client import _validate_api_url, _validate_local_model_url
from novel_bridge.prompts import build_messages


def test_local_model_urls_are_loopback_only():
    assert _validate_local_model_url("http://127.0.0.1:11434") == "http://127.0.0.1:11434"
    assert _validate_local_model_url("http://[::1]:8000/v1") == "http://[::1]:8000/v1"
    for url in (
        "http://localhost:11434",
        "http://192.168.1.5:11434",
        "https://127.0.0.1:11434",
        "http://example.com:11434",
    ):
        with pytest.raises(ValueError):
            _validate_local_model_url(url)


def test_remote_api_requires_https():
    assert _validate_api_url("https://novel.example.com/") == "https://novel.example.com"
    assert _validate_api_url("http://127.0.0.1:4000") == "http://127.0.0.1:4000"
    with pytest.raises(RuntimeError):
        _validate_api_url("http://novel.example.com")


def test_prompt_builder_preserves_task_type_and_context():
    messages = build_messages("CONSISTENCY_CHECK", "检查人物伤势", "第七章：左臂骨折")
    assert messages[0]["role"] == "system"
    assert "continuity" in messages[0]["content"].lower()
    assert "左臂骨折" in messages[1]["content"]
    assert "检查人物伤势" in messages[1]["content"]
