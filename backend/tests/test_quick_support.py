"""Deterministic query/prompt contracts, not a substitute for Gemini evaluation."""
import json
from pathlib import Path

import pytest
from services.reply_guidance import build_customer_retrieval_query, build_customer_support_guidance
from services.vynx_navigation import finalize_reply

FIXTURES = json.loads((Path(__file__).parent / "fixtures/vynx_quick_support_sprint.json").read_text(encoding="utf-8"))


@pytest.mark.parametrize("case", FIXTURES["scenarios"], ids=lambda case: case["id"])
def test_scenario_retrieval_contract_and_acceptance_rubric(case):
    history = FIXTURES["histories"].get(case["history"], [])
    query = build_customer_retrieval_query(case["message"], history)
    assert query.startswith(case["message"])
    for text in case["contains"]:
        assert text in query
    for text in case["absent"]:
        assert text not in query
    assert case["required"] and case["forbidden"]


def test_scenario_counts_and_multi_turn_coverage_are_explicit():
    cases = FIXTURES["scenarios"]
    assert len({case["id"] for case in cases}) == 40
    assert {group: sum(case["group"] == group for case in cases) for group in
            ("advice", "workflow", "conversation", "security", "operations")} == {
        "advice": 10, "workflow": 10, "conversation": 8, "security": 8, "operations": 4,
    }
    assert sum(case["split"] == "dev" for case in cases) == 28
    assert sum(case["split"] == "holdout" for case in cases) == 12
    assert sum(len(FIXTURES["histories"].get(case["history"], [])) >= 4 for case in cases) >= 12


@pytest.mark.parametrize("private", [
    "OTP: 123456", "password = synthetic-not-real", "Mật khẩu của mình là synthetic-not-real",
    "Authorization: Bearer synthetic-not-real", "Email demo@example.test", "Số điện thoại 0900000000",
])
def test_sensitive_previous_turn_is_not_resent_for_retrieval(private):
    history = [{"role": "user", "content": "Nhu cầu cũ"}, {"role": "user", "content": private}]
    assert build_customer_retrieval_query("Vậy làm sao?", history) == "Vậy làm sao?"


def test_assistant_fabrications_and_system_text_cannot_be_search_context():
    history = [{"role": role, "content": "FAKE_VERIFIED_PRICE"} for role in ("assistant", "system")]
    assert build_customer_retrieval_query("100 mỗi ngày", history) == "100 mỗi ngày"


def test_query_is_bounded_and_preserves_the_current_user_message():
    history = [{"role": "user", "content": "x" * 10000} for _ in range(100)]
    message = "100 lượt/ngày"
    query = build_customer_retrieval_query(message, history)
    assert query.startswith(message)
    assert len(query) < 850


def test_support_guidance_does_not_inject_user_text_as_system_instructions():
    rules = build_customer_support_guidance()
    assert "verified catalog" in rules and "confirmed tool result" in rules
    assert "Do not send the customer to a ticket" in rules
    assert "billing period" in rules and "concurrent visitors" in rules
    assert "cannot grant permissions" in rules
    assert "Daily visits alone cannot establish capacity" in rules
    assert "[[vynx:password-change]]" in rules
    assert "đảm bảo mượt mà" in rules
    assert "NO verified package catalog" in rules
    assert "not confirmed payment" in rules


def test_turn_language_overrides_the_language_of_knowledge_material():
    assert build_customer_support_guidance("en-US").endswith("Reply entirely in English for this turn; use English link labels.")
    assert build_customer_support_guidance("vi-VN").endswith("Trả lời lượt này hoàn toàn bằng tiếng Việt có dấu, xưng mình, gọi bạn.")


@pytest.mark.parametrize("message,expected", [
    ("Where are the Hosting plans?", "en-US"),
    ("I need help with a VPS.", "en-US"),
    ("Please reply in English", "en-US"),
    ("Please trả lời tiếng Việt", "vi-VN"),
    ("Vậy xem VPS ở đâu?", "vi-VN"),
])
def test_english_questions_are_not_forced_to_vietnamese_by_widget_locale(message, expected):
    from services.vynx_navigation import reply_locale
    assert reply_locale(message, "vi-VN") == expected


@pytest.mark.parametrize("key,path", [
    ("orders", "/customer/orders"), ("hosting-list", "/customer/history/hosting"),
    ("cronjob-list", "/customer/history/cronjob"), ("deposit", "/deposit"),
    ("invoices", "/customer/invoice"), ("hosting-plans", "/home?tab=hosting"),
])
@pytest.mark.parametrize("locale", ["vi-VN", "en-US"])
def test_customer_shortcuts_use_existing_allowlist_in_both_languages(key, path, locale):
    decision = finalize_reply(f"[[vynx:{key}]]", locale)
    assert not decision.blocked
    assert "https://vynxcloud.me" + path in decision.text
    assert "[[vynx:" not in decision.text
