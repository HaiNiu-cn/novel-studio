from novel_worker.prompts import build_messages


def test_prompt_contains_user_direction_and_context():
    messages = build_messages("CONTINUE", "Write the next scene", "Mira is a detective.")
    assert messages[0]["role"] == "system"
    assert "Write the next scene" in messages[1]["content"]
    assert "Mira is a detective." in messages[1]["content"]


def test_prompt_without_context_is_supported():
    messages = build_messages("POLISH", "Improve this paragraph", "")
    assert len(messages) == 2
    assert "Improve this paragraph" in messages[1]["content"]
