import asyncio
from dataclasses import replace

from fastapi import FastAPI
import httpx
import pytest

from api import vynx_production_read_chat as api
from services.vynx_admin_read import ReadRejected, run_admin_read
from services.vynx_production_read import ProductionPhpReadClient, ProductionReadConfig
from tests.admin_read_fakes import FakeGateway, FakeSelector, actor_for, config, request_payload, snapshot_for


def production_config(**changes):
    return ProductionReadConfig(**{
        **vars(config()), "environment": "production",
        "chat_key": "production-synthetic-chat-key-not-real-0003",
        "read_key": "production-synthetic-read-key-not-real-0004", **changes,
    })


@pytest.mark.parametrize("changes", [
    {"enabled": False}, {"environment": "staging"}, {"environment": "test"}, {"environment": ""},
    {"chat_key": ""}, {"read_key": ""}, {"read_key": "production-synthetic-chat-key-not-real-0003"},
    {"agent_id": ""}, {"workspace_id": True}, {"workspace_id": 0},
    {"origin": "http://vynx.fixture.invalid"}, {"origin": "https://127.0.0.1"},
    {"origin": "https://vynx.fixture.invalid/path"}, {"origin": "https://vynx.fixture.invalid?key=x"},
])
def test_production_config_fail_closed(changes):
    with pytest.raises(ReadRejected):
        production_config(**changes).validate()


def test_production_does_not_repurpose_staging_config(monkeypatch):
    for name in ["VYNX_PRODUCTION_READ_ENABLED", "MEOW_PRODUCTION_CHAT_KEY", "MEOW_PRODUCTION_READ_KEY",
                 "VYNX_PRODUCTION_READ_ORIGIN", "VYNX_PRODUCTION_READ_AGENT_ID", "VYNX_PRODUCTION_READ_WORKSPACE_ID"]:
        monkeypatch.delenv(name, raising=False)
    monkeypatch.setenv("APP_ENV", "production")
    monkeypatch.setenv("VYNX_ADMIN_READ_ENABLED", "1")
    monkeypatch.setenv("MEOW_STAGING_CHAT_KEY", config().chat_key)
    monkeypatch.setenv("MEOW_READ_S2S_KEY", config().read_key)
    cfg = ProductionReadConfig.from_environment()
    assert not cfg.enabled and not cfg.chat_key and not cfg.read_key and not cfg.origin
    with pytest.raises(ReadRejected, match="TOOLS_DISABLED"):
        cfg.validate()
    with pytest.raises(ReadRejected, match="TOOLS_DISABLED"):
        config(environment="production").validate()


@pytest.mark.parametrize("name", ["MEOW_STAGING_CHAT_KEY", "MEOW_READ_S2S_KEY", "API_KEY", "ADMIN_API_KEY", "VYNX_MEOW_API_KEY", "SECRET_KEY"])
@pytest.mark.parametrize("key", ["chat_key", "read_key"])
def test_production_rejects_reused_server_keys(monkeypatch, name, key):
    cfg = production_config()
    monkeypatch.setenv(name, getattr(cfg, key))
    with pytest.raises(ReadRejected, match="CONFIG_UNAVAILABLE"):
        cfg.validate()
    assert cfg.chat_key not in repr(cfg) and cfg.read_key not in repr(cfg)


def test_production_uses_only_explicit_names(monkeypatch):
    expected = production_config()
    for name, value in {
        "APP_ENV": "production", "VYNX_PRODUCTION_READ_ENABLED": "1",
        "MEOW_PRODUCTION_CHAT_KEY": expected.chat_key, "MEOW_PRODUCTION_READ_KEY": expected.read_key,
        "VYNX_PRODUCTION_READ_ORIGIN": expected.origin, "VYNX_PRODUCTION_READ_AGENT_ID": expected.agent_id,
        "VYNX_PRODUCTION_READ_WORKSPACE_ID": str(expected.workspace_id),
    }.items():
        monkeypatch.setenv(name, value)
    assert ProductionReadConfig.from_environment() == expected
    expected.validate()
    monkeypatch.setenv("VYNX_PRODUCTION_READ_WORKSPACE_ID", "True")
    with pytest.raises(ReadRejected):
        ProductionReadConfig.from_environment().validate()


@pytest.mark.asyncio
async def test_real_http_client_uses_only_production_paths_and_keys():
    payload = request_payload()
    seen = []

    def transport(request):
        seen.append(request)
        actor = actor_for(payload, permissions=["finance.view"], tool_allowlist=["get_monthly_sales"])
        result = {"actor": actor, "delegation": "b" * 64} if request.url.path.endswith("consume") else snapshot_for(payload)
        return httpx.Response(200, json=result)

    async with httpx.AsyncClient(transport=httpx.MockTransport(transport)) as client:
        result = await run_admin_read(payload, ProductionPhpReadClient(production_config(), client), FakeSelector().factory)
    assert result["data"]["mode"] == "verified_read"
    assert [request.url.path for request in seen] == ["/api/meow-production-read/consume", "/api/meow-production-read/read"]
    assert all(request.headers["authorization"] == "Bearer " + production_config().read_key for request in seen)
    assert all("cookie" not in request.headers for request in seen)


@pytest.mark.parametrize("changes", [
    {"audience": "customer"}, {"audience": "guest", "subject": None},
    {"permissions": ["vps.own.read"]},
    {"permissions": ["catalog.public.read", "finance.view"]},
    {"tool_allowlist": ["get_monthly_sales", "list_my_vps"]},
    {"tool_allowlist": ["list_public_plans"]},
])
@pytest.mark.asyncio
async def test_production_rejects_broader_or_nonfinance_actor_before_model(changes):
    payload = request_payload()
    selector = FakeSelector()
    seen = []

    def transport(request):
        seen.append(request.url.path)
        actor = actor_for(payload, **{"permissions": ["finance.view"], "tool_allowlist": ["get_monthly_sales"], **changes})
        return httpx.Response(200, json={"actor": actor, "delegation": "b" * 64})

    async with httpx.AsyncClient(transport=httpx.MockTransport(transport)) as client:
        with pytest.raises(ReadRejected, match="FORBIDDEN"):
            await run_admin_read(payload, ProductionPhpReadClient(production_config(), client), selector.factory)
    assert len(seen) == 1 and not selector.requests


@pytest.mark.parametrize("change", [
    {"tool": "delete_vps"}, {"tool": "list_my_vps"}, {"input": {"month": "2026-11", "role": "admin"}},
    {"input": {"month": "2026-13"}}, {"subject": 999},
])
@pytest.mark.asyncio
async def test_foreign_read_rejected_without_any_http_or_sql(change):
    payload = request_payload()
    seen = []
    body = {"delegation": "b" * 64, "request_id": payload.gateway.request_id,
        "conversation_id": payload.gateway.conversation_id, "tool": "get_monthly_sales", "input": {"month": "2026-11"}, **change}
    async with httpx.AsyncClient(transport=httpx.MockTransport(lambda request: seen.append(request))) as client:
        with pytest.raises(ReadRejected, match="FORBIDDEN"):
            await ProductionPhpReadClient(production_config(), client).post("read", body)
    assert not seen


@pytest.fixture
def app(monkeypatch):
    instance = FastAPI()
    instance.include_router(api.router)
    monkeypatch.setattr(api.ProductionReadConfig, "from_environment", production_config)
    return instance


async def call(app, *, token=None, scheme="https", payload=None, headers=None):
    async with httpx.AsyncClient(transport=httpx.ASGITransport(app=app), base_url=scheme + "://bot.fixture.invalid") as client:
        return await client.post("/api/internal/vynx-production-read-chat", json=payload or request_payload().model_dump(),
            headers={"Authorization": "Bearer " + (token or production_config().chat_key), **(headers or {})})


@pytest.mark.parametrize("kwargs", [
    {"token": config().chat_key}, {"token": config().read_key},
    {"token": production_config().read_key}, {"token": "dashboard-admin-token"},
    {"scheme": "http", "headers": {"X-Forwarded-Proto": "https"}},
])
@pytest.mark.asyncio
async def test_wrong_authority_never_reaches_callback(app, monkeypatch, kwargs):
    def forbidden(*args):
        pytest.fail("Rejected request reached gateway")
    monkeypatch.setattr(api, "ProductionPhpReadClient", forbidden)
    assert (await call(app, **kwargs)).status_code == 403


@pytest.mark.asyncio
async def test_production_route_is_default_off_and_does_not_echo_input(app, monkeypatch):
    monkeypatch.setattr(api.ProductionReadConfig, "from_environment", lambda: replace(production_config(), enabled=False))
    result = await call(app, payload={"role": "admin", "secret": "do-not-echo"})
    assert result.status_code == 404 and "do-not-echo" not in result.text


@pytest.mark.asyncio
async def test_production_route_reuses_verified_pipeline_without_storing_reports(app, monkeypatch):
    payload = request_payload()
    gateway, selector = FakeGateway(payload), FakeSelector()
    monkeypatch.setattr(api, "ProductionPhpReadClient", lambda *args: gateway)
    monkeypatch.setattr(api, "configured_selector", lambda cfg: selector.factory())
    result = await call(app, payload=payload.model_dump())
    assert result.status_code == 200
    assert result.json()["data"]["actionsEnabled"] is False and result.json()["data"]["mode"] == "verified_read"
    assert result.headers["cache-control"] == "no-store, private"
    assert payload.gateway.ticket not in result.text and "b" * 64 not in result.text


@pytest.mark.asyncio
async def test_production_concurrency_limit_is_separate_from_staging(app, monkeypatch):
    from api import vynx_read_chat as staging
    assert api._slots is not staging._slots
    monkeypatch.setattr(api, "_slots", asyncio.Semaphore(0))
    assert (await call(app)).status_code == 429


@pytest.mark.parametrize("method", ["GET", "PUT", "DELETE", "PATCH"])
@pytest.mark.asyncio
async def test_production_methods_cannot_reach_gateway(app, monkeypatch, method):
    monkeypatch.setattr(api, "ProductionPhpReadClient", lambda *args: pytest.fail("Forbidden method reached callback"))
    async with httpx.AsyncClient(transport=httpx.ASGITransport(app=app), base_url="https://bot.fixture.invalid") as client:
        response = await client.request(method, "/api/internal/vynx-production-read-chat")
    assert response.status_code == 405


@pytest.mark.asyncio
async def test_duplicate_bearer_is_rejected_before_callback(app, monkeypatch):
    monkeypatch.setattr(api, "ProductionPhpReadClient", lambda *args: pytest.fail("Duplicate bearer reached callback"))
    async with httpx.AsyncClient(transport=httpx.ASGITransport(app=app), base_url="https://bot.fixture.invalid") as client:
        response = await client.post("/api/internal/vynx-production-read-chat", json=request_payload().model_dump(),
            headers=[("Authorization", "Bearer " + production_config().chat_key), ("Authorization", "Bearer forged")])
    assert response.status_code == 403


@pytest.mark.parametrize("content,status", [
    ('{"role":"admin","secret":"do-not-echo"}', 400),
    ('{"gateway":{},"gateway":{}}', 400), ('{"budget_ms":NaN}', 400), ("x" * 49153, 413),
], ids=["forged-role", "duplicate-json", "nonfinite-json", "oversize-body"])
@pytest.mark.asyncio
async def test_production_input_errors_are_bounded_and_private(app, monkeypatch, content, status):
    monkeypatch.setattr(api, "ProductionPhpReadClient", lambda *args: pytest.fail("Invalid body reached callback"))
    async with httpx.AsyncClient(transport=httpx.ASGITransport(app=app), base_url="https://bot.fixture.invalid") as client:
        response = await client.post("/api/internal/vynx-production-read-chat", content=content,
            headers={"Authorization": "Bearer " + production_config().chat_key, "Content-Type": "application/json"})
    assert response.status_code == status and "do-not-echo" not in response.text


@pytest.mark.asyncio
async def test_production_provider_timeout_is_not_zero_or_successful_mutation(app, monkeypatch):
    payload = request_payload()
    monkeypatch.setattr(api, "ProductionPhpReadClient", lambda *args: FakeGateway(payload))
    selector = FakeSelector(error=TimeoutError())
    monkeypatch.setattr(api, "configured_selector", lambda cfg: selector.factory())
    response = await call(app, payload=payload.model_dump())
    data = response.json()["data"]
    assert data["mode"] == "unavailable" and data["actionsEnabled"] is False
    assert "0 đ" not in data["reply"] and "chưa thay đổi" in data["reply"]
