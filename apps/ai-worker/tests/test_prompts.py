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

def test_consistency_review_prompt_requires_evidence_and_distinguishes_uncertainty():
    messages = build_messages(
        "CONSISTENCY_CHECK",
        "Review this chapter for contradictions.",
        "Chapter 1: the protagonist has blue eyes.",
    )
    assert "continuity editor" in messages[0]["content"]
    assert "exact quoted evidence" in messages[0]["content"]
    assert "Distinguish confirmed contradictions from speculation" in messages[0]["content"]
    assert "Do not rewrite the manuscript" in messages[0]["content"]
