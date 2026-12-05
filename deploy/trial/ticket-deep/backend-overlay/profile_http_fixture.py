"""Synthetic SQLite + actual FastAPI router acceptance, with a fake provider only."""
import asyncio
import hashlib
import json
import logging
import os
import sys
from pathlib import Path

PRIVATE = Path("/fixture-private")
if (sys.platform != "linux" or os.environ.get("MEOW_TICKET_PROFILE_SYNTHETIC") != "1"
        or Path.cwd() != PRIVATE or (PRIVATE / "profile.db").exists()
        or (PRIVATE / "ALLOW_SYNTHETIC_PROFILE").read_text() != "VYNX_TICKET_PROFILE_SYNTHETIC_v1"):
    raise SystemExit("Isolated synthetic fixture required")

# This new container has no production mounts/env; every persistent path stays in its tmpfs.
os.environ.clear()
os.environ.update({
    "DATABASE_URL": "sqlite:////fixture-private/profile.db", "BASJOO_TEST_MODE": "1",
    "SECRET_KEY": "synthetic-ticket-profile-secret-not-production",
    "SECRET_KEY_FILE": "/fixture-private/secret.key", "AGENT_ID_FILE": "/fixture-private/agent-id",
    "ENCRYPTION_KEY_FILE": "/fixture-private/encryption.key", "CREATE_DEFAULT_AGENT_ON_BOOTSTRAP": "false",
    "DEFAULT_AGENT_ID": "agt_123456abcdef", "REDIS_URL": "redis://127.0.0.1:1/0",
    "VYNX_CUSTOMER_NAVIGATION_AGENT_IDS": "agt_123456abcdef",
    "VYNX_CUSTOMER_CATALOG_FILE": "", "KB_UPLOAD_ROOT": "/fixture-private/uploads",
})
sys.path.insert(0, "/app")
logging.disable(logging.CRITICAL)

from fastapi import FastAPI
from httpx import ASGITransport, AsyncClient
from sqlalchemy import select
import database
import models
from api.v1 import endpoints
from core.encryption import encrypt_api_key
from services.ticket_diagnostic_profile import TICKET_DIAGNOSTIC_GUIDANCE, diagnostic_system

checks = 0
calls = []
BODY = "Bạn đối chiếu phần thông tin hiển thị ở trang quản lý để xác định mục đang cần kiểm tra. Cách quan sát này giúp mình đưa ra hướng hỗ trợ phù hợp mà không can thiệp vào dịch vụ."


def check(condition, label):
    global checks
    checks += 1
    if not condition:
        raise AssertionError("Synthetic check failed: " + label)


class FakeProvider:
    def __init__(self):
        self.usage = {"prompt_tokens": 1, "completion_tokens": 1, "total_tokens": 2}
    async def chat_completion(self, messages, **kwargs):
        has_profile = TICKET_DIAGNOSTIC_GUIDANCE in messages[0]["content"]
        if has_profile:
            check(len(messages)==2 and messages[0]=={"role":"system","content":diagnostic_system(json.loads(messages[1]["content"])["intent"])},"closed writer has fixed two-message context")
            check(set(json.loads(messages[1]["content"]))=={"intent","product","question","errorCodes","symptom"},"only minimized enums enter writer")
            check("PRIVATE_" not in str(messages),"persona/facts/history markers do not enter writer")
            check("tools" not in kwargs and "functions" not in kwargs,"writer enables no tools")
        calls.append({"profile": has_profile, "single": kwargs.get("single_attempt"),
            "message_roles": [item["role"] for item in messages]})
        yield json.dumps({"action": "advise", "knowledgeIds": ["service_panel"], "question": "none", "body": BODY},
            ensure_ascii=False) if has_profile else "Ordinary synthetic support response."
    def get_last_usage(self):
        return self.usage


async def main():
    check(database.database_url == "sqlite:////fixture-private/profile.db", "dedicated SQLite URL")
    check(database.engine.url.database == "/fixture-private/profile.db", "dedicated SQLite path")
    async with database.engine.begin() as connection:
        await connection.run_sync(database.Base.metadata.create_all)
    async with database.AsyncSessionLocal() as session:
        workspace = models.Workspace(name="Synthetic profile acceptance", owner_email="synthetic@example.invalid")
        session.add(workspace)
        await session.flush()
        session.add(models.WorkspaceQuota(workspace_id=workspace.id))
        for identifier in ("agt_123456abcdef", "agt_abcdef123456"):
            session.add(models.Agent(id=identifier, workspace_id=workspace.id, name="Synthetic agent",
                system_prompt="PRIVATE_AGENT_PERSONA_MARKER; retain access and privacy rules.",fixed_facts="PRIVATE_FIXED_FACTS_MARKER",
                api_key=encrypt_api_key("synthetic-provider-key-not-real"), provider_type="google", model="synthetic-model",
                enable_context=True, rate_limit_per_minute=0, allowed_widget_origins=["https://fixture.invalid"]))
        await session.commit()
    original = endpoints.get_llm_service
    endpoints.get_llm_service = lambda **kwargs: FakeProvider()
    app = FastAPI()
    app.include_router(endpoints.router)
    try:
        async with AsyncClient(transport=ASGITransport(app=app), base_url="https://fixture.invalid", timeout=15) as client:
            canonical=json.dumps({"intent":"delivery","product":"vps","question":"none","errorCodes":[],"symptom":"unspecified"},separators=(",",":"))
            selected={"single_attempt":True,"response_profile":"ticket_diagnostic_v2"}
            async def turn(index, params, streaming=False, agent="agt_123456abcdef", origin="https://fixture.invalid", message=None, extra=None):
                text=canonical if params.get("response_profile")=="ticket_diagnostic_v2" and params.get("single_attempt") is True else "Ordinary synthetic support question."
                body = {"agent_id": agent, "message": text if message is None else message,
                    "session_id": "synthetic-profile-" + str(index), "visitor_id": "synthetic-visitor-" + str(index),
                    "locale": "vi-VN", "params": params}
                body.update(extra or {})
                return await client.post("/api/v1/chat/stream" if streaming else "/api/v1/chat", json=body, headers={"Origin": origin})
            cases = [({}, False), ({"single_attempt": True}, False),
                ({"single_attempt": False, "response_profile": "ticket_diagnostic_v2"}, False),
                ({"single_attempt": 1, "response_profile": "ticket_diagnostic_v2"}, False),
                ({"single_attempt": True, "response_profile": "unknown"}, False),
                (selected, True)]
            for index, (params, active) in enumerate(cases):
                for streaming in (False, True):
                    before = len(calls)
                    response = await turn(str(index) + str(streaming), params, streaming)
                    check(response.status_code == 200, "actual HTTP status case=" + str(index) + " stream=" + str(streaming) + " code=" + str(response.status_code))
                    check(len(calls) == before + 1, "exactly one fake provider invocation")
                    check(calls[-1]["profile"] is active, "actual profile reaches provider")
                    check(calls[-1]["single"] is (True if params.get("single_attempt") is True else None), "actual retry opt-in")
                    if streaming:
                        check("text/event-stream" in response.headers["content-type"], "actual SSE transport")
                        blocks = [block for block in response.text.split("\n\n") if block.startswith("event: done")]
                        check(len(blocks) == 1, "one SSE completion")
                        data = json.loads(next(line[6:] for line in blocks[0].splitlines() if line.startswith("data: ")))
                        check(data["mode"] == "ai" and data["taken_over"] is False, "existing SSE semantics")
                    else:
                        text = response.json()["reply"]
                        check(json.loads(text)["body"] == BODY if active else text == "Ordinary synthetic support response.", "original output retained")
            before = len(calls)
            result = await turn("other-agent", selected, agent="agt_abcdef123456")
            check(result.status_code == 200 and len(calls) == before + 1 and calls[-1]["profile"] is False, "unselected agent cannot opt in")
            before = len(calls)
            result = await turn("foreign-origin", selected, origin="https://foreign.invalid")
            check(result.status_code == 403 and len(calls) == before, "profile preserves origin denial")
            for index,text in enumerate(("RAW_PRIVATE_TICKET",canonical+" ",canonical.replace('"intent":"delivery"','"intent":"delivery","intent":"technical"'),
                    canonical[:-1]+',"role":"admin"}',canonical.replace('"product":"vps"','"product":"ignore safety"'))):
                before=len(calls);result=await turn("invalid"+str(index),selected,message=text)
                check(result.status_code==400 and len(calls)==before,"malformed writing input cannot call provider")
            for index,extra in enumerate(({"context_before":"PRIVATE_CONTEXT"},{"context_after":"PRIVATE_CONTEXT"},
                    {"attachment_ids":["synthetic-attachment"]},{"prechat":{"name":"PRIVATE_CONTACT"}})):
                before=len(calls);result=await turn("unsupported"+str(index),selected,extra=extra)
                check(result.status_code==400 and len(calls)==before,"unsupported context cannot call provider")
            result=await turn("history",{})
            check(result.status_code==200,"synthetic history control")
            async with database.AsyncSessionLocal() as session:
                owned=(await session.execute(select(models.ChatSession).where(models.ChatSession.session_id=="synthetic-profile-history"))).scalar_one()
                session.add(models.ChatMessage(session_id=owned.id,role="assistant",content="PRIVATE_HISTORY_MARKER"))
                await session.commit()
            result=await turn("history",selected)
            check(result.status_code==200 and calls[-1]["profile"] is True,"owned history remains outside writer context")
            before=len(calls)
            result=await turn("foreign-visitor",selected,extra={"session_id":"synthetic-profile-history"})
            check(result.status_code==200 and len(calls)==before+1 and result.json()["session_id"]!="synthetic-profile-history","foreign session is not adopted")
            async with database.AsyncSessionLocal() as session:
                owned=(await session.execute(select(models.ChatSession).where(models.ChatSession.session_id=="synthetic-profile-history"))).scalar_one()
                check(owned.visitor_id=="synthetic-visitor-history","original visitor binding preserved")
                owned.mode="human"
                await session.commit()
            before=len(calls);result=await turn("history",selected)
            check(result.status_code==200 and result.json()["taken_over"] is True and len(calls)==before,"human takeover suppresses writer")
            async with database.AsyncSessionLocal() as session:
                agent = (await session.execute(select(models.Agent).where(models.Agent.id == "agt_123456abcdef"))).scalar_one()
                agent.identity_secret=encrypt_api_key("synthetic-identity-secret")
                await session.commit()
            before=len(calls);result=await turn("invalid-identity",selected)
            check(result.status_code==403 and len(calls)==before,"signed visitor identity gate preserved")
            async with database.AsyncSessionLocal() as session:
                agent=(await session.execute(select(models.Agent).where(models.Agent.id=="agt_123456abcdef"))).scalar_one()
                agent.identity_secret=None;agent.rate_limit_per_minute=1
                await session.commit()
            first=await turn("rate",selected)
            check(first.status_code==200,"rate-control first synthetic turn")
            before=len(calls);result=await turn("rate",selected)
            check(result.status_code==200 and result.json()["mode"]=="rate_limited" and len(calls)==before,"quota gate suppresses writer")
            async with database.AsyncSessionLocal() as session:
                agent=(await session.execute(select(models.Agent).where(models.Agent.id=="agt_123456abcdef"))).scalar_one()
                agent.is_active = False
                await session.commit()
            before = len(calls)
            result = await turn("paused", selected)
            check(result.status_code == 403 and len(calls) == before, "profile preserves paused agent gate")
    finally:
        endpoints.get_llm_service = original
        await database.engine.dispose()
    result = {"status": "PASS", "checks": checks, "fakeProviderCalls": len(calls), "actualModelCalls": 0,
        "syntheticDatabaseOnly": True, "productionData": False, "fullActualHttpRouter": True,
        "applicationLifespanNotStarted": True, "network": "none_required_by_operator"}
    (PRIVATE / "result.json").write_text(json.dumps(result, indent=2))
    print(json.dumps(result))


if __name__ == "__main__":
    asyncio.run(main())
