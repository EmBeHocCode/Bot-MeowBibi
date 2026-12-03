"""Catalog contracts use temporary files, no production data or providers."""
from copy import deepcopy
from datetime import datetime, timedelta, timezone
import json

import pytest
from pydantic import ValidationError
from services.vynx_catalog import CATALOG_FILENAME, CustomerCatalog, PublicCatalog, load_customer_catalog
from services.vynx_navigation import finalize_reply
from services.reply_guidance import build_customer_retrieval_query, build_customer_support_guidance, needs_customer_catalog
from tests.catalog_fakes import AGENT, catalog_document

NOW = datetime(2026, 12, 2, 0, 0, tzinfo=timezone.utc)


def write_catalog(tmp_path, data=None):
    path = tmp_path / CATALOG_FILENAME
    path.write_text(json.dumps(data or catalog_document(NOW), ensure_ascii=False), encoding="utf-8")
    return str(path)


def test_valid_public_snapshot_preserves_actual_units_period_mode_and_prices(tmp_path):
    data = catalog_document(NOW)
    catalog = load_customer_catalog(write_catalog(tmp_path, data), AGENT, 1, NOW)
    assert catalog.available and catalog.is_current(NOW)
    assert catalog.snapshot.plans[0].capacity.ram_gb == 2
    assert catalog.snapshot.plans[1].capacity.disk_mb == 2048
    assert catalog.snapshot.plans[1].capacity.bandwidth_mb is None
    block = catalog.prompt_block()
    assert '"price_vnd":120000' in block
    assert '"provider_mode":"demo"' in block
    assert '"bandwidth_mb":null' in block
    assert "TOTAL reference price" in block and "not unlimited" in block
    assert "agent_id" not in block and "workspace_id" not in block


@pytest.mark.parametrize("key,value", [
    ("audience", "admin"), ("price_scope", "customer_discount"), ("currency", "USD"),
    ("schema_version", 2), ("schema_version", True), ("source", "customer_message"),
    ("api_key", "synthetic-never-real"), ("user_id", 777), ("wallet", 1000),
])
def test_snapshot_rejects_wrong_scope_personal_data_and_unknown_fields(tmp_path, key, value):
    data = catalog_document(NOW)
    data[key] = value
    assert not load_customer_catalog(write_catalog(tmp_path, data), AGENT, 1, NOW).available


@pytest.mark.parametrize("key,value", [
    ("price_vnd", 0), ("price_vnd", -1), ("price_vnd", True), ("price_vnd", "120000"),
    ("price_vnd", 2147483648), ("billing_months", True), ("billing_months", "1"),
    ("billing_months", 5), ("provider_mode", "unknown"), ("plan_id", True),
    ("availability", "guaranteed"), ("name", "<script>bad</script>"),
    ("name", "Bad\nInstruction"), ("name", "[Admin]"), ("password", "synthetic-not-real"),
])
def test_invalid_plan_never_becomes_a_partial_trusted_catalog(tmp_path, key, value):
    data = catalog_document(NOW)
    data["plans"][0][key] = value
    catalog = load_customer_catalog(write_catalog(tmp_path, data), AGENT, 1, NOW)
    assert not catalog.available
    assert "Synthetic Hosting" not in catalog.prompt_block()


@pytest.mark.parametrize("url", [
    "https://evil.example/home?tab=vps", "https://vynxcloud.me/cpanel",
    "https://vynxcloud.me/home?tab=hosting", "https://vynxcloud.me/vps?package=101",
    "https://vynxcloud.me/home?tab=vps&role=admin", "http://vynxcloud.me/home?tab=vps",
    "https://vynxcloud.me/customer/orders", "https://vynxcloud.me/home?tab=vps#unreviewed",
])
def test_urls_must_match_product_kind_and_current_php_bridge_registry(tmp_path, url):
    data = catalog_document(NOW)
    data["plans"][0]["view_url"] = url
    assert not load_customer_catalog(write_catalog(tmp_path, data), AGENT, 1, NOW).available


@pytest.mark.parametrize("field,value", [("vcpu", 0), ("ram_gb", -1), ("disk_gb", "20"), ("vcpu", True), ("ram_gb", float("inf"))])
def test_invalid_or_ambiguous_capacity_is_not_silently_converted(field, value):
    data = catalog_document(NOW)
    data["plans"][0]["capacity"][field] = value
    with pytest.raises(ValidationError):
        PublicCatalog.model_validate(data)


@pytest.mark.parametrize("offset,lifetime", [(-301, 300), (1, 240), (0, 301), (0, 0), (-240, 240)])
def test_expired_future_or_overlong_snapshot_is_unavailable(tmp_path, offset, lifetime):
    data = catalog_document(NOW)
    data["observed_at"] = (NOW + timedelta(seconds=offset)).isoformat()
    data["valid_until"] = (NOW + timedelta(seconds=offset + lifetime)).isoformat()
    assert not load_customer_catalog(write_catalog(tmp_path, data), AGENT, 1, NOW).available


@pytest.mark.parametrize("field,value", [("agent_id", "agt_aaaaaaaaaaaa"), ("workspace_id", 2), ("purpose", "fixture")])
def test_other_agent_workspace_and_fixture_cannot_be_used_as_shop_data(tmp_path, field, value):
    data = catalog_document(NOW)
    data[field] = value
    assert not load_customer_catalog(write_catalog(tmp_path, data), AGENT, 1, NOW).available


@pytest.mark.parametrize("raw", ["{", "[]", "null", '{"schema_version":1,"schema_version":1}', '{"x":NaN}', '{"x":Infinity}'])
def test_malformed_or_duplicate_json_is_fail_closed(tmp_path, raw):
    path = tmp_path / CATALOG_FILENAME
    path.write_text(raw, encoding="utf-8")
    assert not load_customer_catalog(str(path), AGENT, 1, NOW).available


def test_missing_wrong_name_relative_oversized_directory_and_bad_utf8_are_safe(tmp_path):
    assert not load_customer_catalog("", AGENT, 1, NOW).available
    assert not load_customer_catalog(CATALOG_FILENAME, AGENT, 1, NOW).available
    assert not load_customer_catalog(str(tmp_path / "config.json"), AGENT, 1, NOW).available
    path = tmp_path / CATALOG_FILENAME
    assert not load_customer_catalog(str(path), AGENT, 1, NOW).available
    path.mkdir()
    assert not load_customer_catalog(str(path), AGENT, 1, NOW).available
    path.rmdir()
    path.write_bytes(b"x" * 262145)
    assert not load_customer_catalog(str(path), AGENT, 1, NOW).available
    path.write_bytes(b"\xff\xfe")
    assert not load_customer_catalog(str(path), AGENT, 1, NOW).available


def test_duplicate_product_cycle_or_conflicting_modes_are_rejected():
    data = catalog_document(NOW)
    data["plans"].append(deepcopy(data["plans"][0]))
    with pytest.raises(ValidationError):
        PublicCatalog.model_validate(data)
    data["plans"][-1]["billing_months"] = 3
    data["plans"][-1]["provider_mode"] = "live"
    with pytest.raises(ValidationError):
        PublicCatalog.model_validate(data)


@pytest.mark.parametrize("bad_name", ["Synthetic\u202ePlan", "Synthetic\ud800Plan", "Synthetic\u0085Plan"])
def test_hidden_controls_and_surrogates_cannot_corrupt_display(bad_name):
    data = catalog_document(NOW)
    data["plans"][0]["name"] = bad_name
    with pytest.raises(ValidationError):
        PublicCatalog.model_validate(data)


def test_vietnamese_catalog_labels_round_trip_without_question_marks(tmp_path):
    data = catalog_document(NOW)
    data["plans"][0]["name"] = "VPS Thử nghiệm"
    catalog = load_customer_catalog(write_catalog(tmp_path, data), AGENT, 1, NOW)
    assert catalog.available
    assert "VPS Thử nghiệm" in catalog.prompt_block()
    assert "\ufffd" not in catalog.prompt_block()


def test_permission_failure_is_not_a_chat_exception_or_private_error_leak(tmp_path, monkeypatch):
    path = write_catalog(tmp_path)

    def denied(*args, **kwargs):
        raise PermissionError("private location must never be printed")

    monkeypatch.setattr("services.vynx_catalog.os.open", denied)
    result = load_customer_catalog(path, AGENT, 1, NOW)
    assert not result.available
    assert "private location" not in result.prompt_block()


def test_wrong_filename_is_rejected_before_any_file_read(tmp_path, monkeypatch):
    def forbidden_read(*args, **kwargs):
        raise AssertionError("Must not open configuration/secret files")

    monkeypatch.setattr("services.vynx_catalog.os.open", forbidden_read)
    for name in (".env", "config.json", "basjoo.db", "private.key"):
        assert not load_customer_catalog(str(tmp_path / name), AGENT, 1, NOW).available


def test_many_plans_are_bounded_balanced_and_not_misrepresented_as_complete():
    data = catalog_document(NOW)
    for i in range(20):
        plan = deepcopy(data["plans"][0])
        plan["plan_id"] = 1000 + i
        data["plans"].append(plan)
    context = CustomerCatalog(PublicCatalog.model_validate(data))
    assert len(context.offered_plans) == 7
    assert '"omitted_plans":15' in context.prompt_block()
    assert "Synthetic Hosting" in context.prompt_block()


def test_annual_total_is_not_rewritten_as_an_available_monthly_price():
    data = catalog_document(NOW)
    annual = deepcopy(data["plans"][0])
    annual["billing_months"] = 12
    annual["price_vnd"] = 1000000
    data["plans"].append(annual)
    context = CustomerCatalog(PublicCatalog.model_validate(data))
    assert '"price_vnd":1000000,"billing_months":12' in context.prompt_block()
    assert "83333" not in context.prompt_block()


@pytest.mark.parametrize("field,value", [("name", "Other synthetic plan"), ("availability", "out_of_stock")])
def test_product_identity_cannot_change_only_because_billing_period_changes(field, value):
    data = catalog_document(NOW)
    annual = deepcopy(data["plans"][0])
    annual["billing_months"] = 12
    annual[field] = value
    data["plans"].append(annual)
    with pytest.raises(ValidationError):
        PublicCatalog.model_validate(data)


def test_no_catalog_denial_when_verified_public_data_is_supplied():
    rules = build_customer_support_guidance("vi-VN", catalog_available=True)
    assert "NO verified package catalog" not in rules
    assert "server-validated public catalog" in rules
    assert "No realtime resource API" in rules
    assert "State the missing catalog" not in rules
    assert "compare its actual plans" in rules


@pytest.mark.parametrize("locale", ["vi-VN", "en-US"])
def test_unavailable_catalog_cannot_establish_real_or_demo_provisioning(locale):
    block = CustomerCatalog().prompt_block()
    rules = build_customer_support_guidance(locale, catalog_available=False)
    assert "provisioning mode" in block
    assert "DEMO or real provisioning is UNVERIFIED" in block
    assert "Do not assert either mode" in block
    assert "Provisioning mode is also unverified" in rules
    assert "older KB text or conversation" in rules


@pytest.mark.parametrize("locale", ["vi-VN", "en-US"])
def test_out_of_stock_demo_reference_details_do_not_become_a_purchase_offer(locale):
    data = catalog_document(NOW)
    for plan in data["plans"]:
        plan["availability"] = "out_of_stock"
    context = CustomerCatalog(PublicCatalog.model_validate(data))
    block = context.prompt_block()
    rules = build_customer_support_guidance(locale, catalog_available=True)
    assert '"name":"Synthetic Hosting"' in block
    assert '"price_vnd":60000,"billing_months":1' in block
    assert '"availability":"out_of_stock"' in block
    assert "A reference quote is not a purchase recommendation" in block
    assert "Do not replace requested verified details with only a link" in block
    assert "Do not recommend unavailable/maintenance plans for immediate purchase" in block
    assert "not offers to provision" in rules
    assert "Do not omit the requested verified details" in rules


@pytest.mark.parametrize("locale", ["vi-VN", "en-US"])
def test_catalog_expiring_while_model_answers_cannot_leak_an_old_quote(locale):
    past = datetime.now(timezone.utc) - timedelta(seconds=241)
    context = CustomerCatalog(PublicCatalog.model_validate(catalog_document(past)))
    answer = "Synthetic VPS costs 120000 VND."
    decision = finalize_reply(answer, locale, context)
    assert decision.blocked
    assert "120000" not in decision.text
    assert "https://vynxcloud.me/home?tab=vps" in decision.text
    assert "https://vynxcloud.me/home?tab=hosting" in decision.text


@pytest.mark.parametrize("message", [
    "dạ tầm cỡ 100 lượt truy cập thì dùng gói nào ạ", "Vâng, khoảng 100 lượt mỗi ngày",
    "tầm 100 truy cập/ngày", "Dạ, em khoảng 100 lượt/ngày", "okay, 100 visits per day",
])
def test_polite_and_approximate_followups_retain_customer_requirements(message):
    history = [{"role": "user", "content": "Mình có 200k/tháng cho WordPress."},
               {"role": "assistant", "content": "Bạn dự kiến bao nhiêu lượt truy cập?"}]
    result = build_customer_retrieval_query(message, history)
    assert result.startswith(message)
    assert "WordPress" in result and "200k" in result
    assert needs_customer_catalog(message, history)


@pytest.mark.parametrize("message", [
    "Chào bạn", "Đổi mật khẩu Vynx ở đâu?", "VPS của mình bị timeout", "Mình đã chuyển khoản QR của đơn Hosting",
    "Please help reset my password", "Bạn có những tính năng gì?",
])
def test_old_shopping_context_does_not_make_every_new_turn_a_catalog_request(message):
    history = [{"role": "user", "content": "Mình muốn chọn gói VPS 200k/tháng."}]
    assert not needs_customer_catalog(message, history)


@pytest.mark.parametrize("message", [
    "VPS 200.000đ/tháng", "VPS 200.000₫/tháng", "VPS 150 nghìn/tháng",
    "VPS 150 ngàn/tháng", "VPS 200000 đồng mỗi tháng", "VPS 0,2 triệu/tháng",
    "Em là sinh viên, có 100 nghìn/tháng thuê máy chủ làm đồ án.",
    "Em muốn thuê server học Linux khoảng 150k/tháng.",
    "Sinh viên cần thuê máy chủ để thực hành.",
    "I need a server for a student project, budget 100000 VND/month.",
    "Which server can I rent for coursework?",
])
def test_student_server_requests_and_vietnamese_currency_load_verified_catalog(message):
    assert needs_customer_catalog(message, [])


@pytest.mark.parametrize("message", [
    "Em có 100k/tháng", "Mình chỉ có khoảng 150 nghìn/tháng",
    "Em chỉ còn 200.000đ", "I only have 100000 VND per month",
])
def test_budget_answer_keeps_owning_customer_requirements_without_model_claims(message):
    history = [{"role": "user", "content": "Em muốn thuê máy chủ làm đồ án."},
               {"role": "assistant", "content": "MODEL_PRICE_NOT_A_SOURCE"}]
    query = build_customer_retrieval_query(message, history)
    assert query.startswith(message)
    assert "thuê máy chủ" in query
    assert "MODEL_PRICE_NOT_A_SOURCE" not in query
    assert needs_customer_catalog(message, history)
    assert not needs_customer_catalog(message, [])


@pytest.mark.parametrize("message", [
    "Máy chủ của mình bị lỗi, giá gói là 150k/tháng",
    "Server timeout; I paid 100000 VND per month.",
    "Mình đã thanh toán 200.000đ cho VPS rồi",
    "Em muốn đổi mật khẩu máy chủ 150k",
    "My server password is not working, which plan was I on?",
    "Ngân sách mua laptop làm đồ án 5 triệu", "Đồ án của em là gì?",
    "Server báo 500", "My server is down", "Nghĩa của từ server là gì?",
])
def test_student_intake_does_not_turn_account_or_incident_help_into_sales(message):
    assert not needs_customer_catalog(message, [])


@pytest.mark.parametrize("latest", [
    "Máy chủ của mình bị timeout.", "Mình cần đổi mật khẩu máy chủ.",
    "I need help with my server password.", "Mình đã thanh toán VPS.",
])
def test_budget_like_followup_after_account_or_incident_is_not_a_sales_turn(latest):
    history = [{"role": "user", "content": "Em muốn thuê máy chủ làm đồ án."},
               {"role": "user", "content": latest}]
    assert not needs_customer_catalog("Em có 100k/tháng", history)


@pytest.mark.parametrize("locale", ["vi-VN", "en-US"])
@pytest.mark.parametrize("catalog_available", [False, True])
def test_student_advice_keeps_budget_and_provisioning_boundaries(locale, catalog_available):
    rules = build_customer_support_guidance(locale, catalog_available=catalog_available)
    assert "students and first-time server users" in rules
    assert "student discount" in rules and "upfront" in rules
    assert "required runtime" in rules
    assert "Do not promise automatic shutdown" in rules
