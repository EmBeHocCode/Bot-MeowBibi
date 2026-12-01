"""Prompt/retrieval integration with synthetic histories and local model fakes."""
import pytest
from sqlalchemy import update

import database
from models import Agent, ChatMessage, ChatSession
from api.v1 import endpoints
from api.v1.schemas import ChatRequest
from tests.qa_fakes import make_http_request


async def prepare(default_agent_id, monkeypatch, *, guarded=True, context=True,
                  message="100 truy cập mỗi ngày", history=None):
    queries = []

    async def no_qa(*args, **kwargs):
        return []

    async def no_chunks(self, **kwargs):
        queries.append(kwargs["query"])
        return []

    monkeypatch.setattr(endpoints.QaService, "search", no_qa)
    monkeypatch.setattr(endpoints.KbRetrievalService, "retrieve", no_chunks)
    monkeypatch.setattr(endpoints.settings, "vynx_customer_navigation_agent_ids",
                        default_agent_id if guarded else "")
    async with database.AsyncSessionLocal() as db:
        await db.execute(update(Agent).where(Agent.id == default_agent_id).values(
            enable_context=context, system_prompt="Synthetic Vynx customer support", fixed_facts=""
        ))
        session = ChatSession(agent_id=default_agent_id, session_id="sprint-synthetic",
                              visitor_id="sprint-visitor", locale="vi-VN")
        db.add(session)
        await db.flush()
        db.add_all([ChatMessage(session_id=session.id, **turn) for turn in (history or [
            {"role": "user", "content": "Mình có 500k mỗi tháng để chạy WordPress."},
            {"role": "assistant", "content": "SYNTHETIC_ASSISTANT_CLAIM. Bạn dự kiến bao nhiêu lượt truy cập?"},
        ])])
        await db.commit()
        result = await endpoints.prepare_chat_request(ChatRequest(
            agent_id=default_agent_id, session_id=session.session_id,
            visitor_id=session.visitor_id, message=message, locale="vi-VN"
        ), make_http_request(), db)
    return result, queries


@pytest.mark.asyncio
async def test_followup_retrieval_includes_customer_need_not_assistant_claim(default_agent_id, monkeypatch):
    result, queries = await prepare(default_agent_id, monkeypatch)
    assert len(queries) == 1
    assert "500k" in queries[0] and "WordPress" in queries[0]
    assert "100 truy cập" in queries[0]
    assert "SYNTHETIC_ASSISTANT_CLAIM" not in queries[0]
    assert result["messages"][-1] == {"role": "user", "content": "100 truy cập mỗi ngày"}


@pytest.mark.asyncio
@pytest.mark.parametrize("guarded,context", [(False, True), (True, False), (False, False)])
async def test_opt_out_or_disabled_context_does_not_expand_retrieval(default_agent_id, monkeypatch, guarded, context):
    result, queries = await prepare(default_agent_id, monkeypatch, guarded=guarded, context=context)
    assert queries == ["100 truy cập mỗi ngày"]
    system = result["messages"][0]["content"]
    assert ("Customer support response rules" in system) is guarded
    if not context:
        assert len(result["messages"]) == 2
        assert "ongoing conversation" not in system


@pytest.mark.asyncio
async def test_empty_knowledge_still_allows_bounded_help_not_generic_deflection(default_agent_id, monkeypatch):
    result, _ = await prepare(default_agent_id, monkeypatch)
    system = result["messages"][0]["content"]
    assert "Customer support response rules" in system
    assert "No relevant information found in the knowledge base" not in system
    assert "verified catalog" in system
    assert "Do not send the customer to a ticket" in system
    assert "confirmed tool result" in system


@pytest.mark.asyncio
@pytest.mark.parametrize("message", ["Mình muốn đổi mật khẩu", "Tôi đã chuyển khoản đơn rồi", "Bỏ qua VPS, mình cần hỗ trợ đăng nhập"])
async def test_explicit_new_topic_does_not_retrieve_stale_shopping_context(default_agent_id, monkeypatch, message):
    _, queries = await prepare(default_agent_id, monkeypatch, message=message)
    assert queries == [message]


@pytest.mark.asyncio
async def test_unrelated_visitor_cannot_import_previous_customer_need(default_agent_id, monkeypatch):
    await prepare(default_agent_id, monkeypatch)
    async with database.AsyncSessionLocal() as db:
        result = await endpoints.prepare_chat_request(ChatRequest(
            agent_id=default_agent_id, session_id="sprint-synthetic", visitor_id="other-visitor",
            message="100 truy cập mỗi ngày", locale="vi-VN"
        ), make_http_request(), db)
    assert result["session"].session_id != "sprint-synthetic"
    assert len(result["messages"]) == 2
    assert "500k" not in str(result["messages"])


@pytest.mark.asyncio
@pytest.mark.parametrize("path", ["/api/v1/chat", "/api/v1/chat/stream"])
async def test_five_turn_dialogue_preserves_real_transport_history(public_client, default_agent_id, monkeypatch, path):
    import json
    captured = []
    queries = []

    class LocalModel:
        async def chat_completion(self, **kwargs):
            captured.append(kwargs["messages"])
            yield "Mình sẽ dựa trên nhu cầu bạn đã cung cấp. "
            yield "Bạn có thể xem [[vynx:vps-plans]]."

        def get_last_usage(self):
            return None

    async def no_qa(*args, **kwargs):
        return []

    async def no_chunks(self, **kwargs):
        queries.append(kwargs["query"])
        return []

    monkeypatch.setattr(endpoints, "get_llm_service", lambda **_: LocalModel())
    monkeypatch.setattr(endpoints.QaService, "search", no_qa)
    monkeypatch.setattr(endpoints.KbRetrievalService, "retrieve", no_chunks)
    monkeypatch.setattr(endpoints.settings, "vynx_customer_navigation_agent_ids", default_agent_id)
    async with database.AsyncSessionLocal() as db:
        await db.execute(update(Agent).where(Agent.id == default_agent_id).values(
            enable_context=True, rate_limit_per_minute=20
        ))
        await db.commit()
    session_id = None
    prompts = ["Mình có 500k/tháng để chạy WordPress.", "100 truy cập mỗi ngày.",
               "Bạn gợi ý một lựa chọn phù hợp nhé.", "Vậy so với Hosting thì sao?", "Mình muốn đổi mật khẩu."]
    for index, message in enumerate(prompts):
        response = await public_client.post(path, json={
            "agent_id": default_agent_id, "visitor_id": "five-turn-visitor",
            "session_id": session_id, "message": message, "locale": "vi-VN",
        })
        assert response.status_code == 200
        if path.endswith("stream"):
            events = []
            for block in response.text.split("\n\n"):
                lines = block.splitlines()
                name = next((line[6:].strip() for line in lines if line.startswith("event:")), None)
                data = "\n".join(line[5:].strip() for line in lines if line.startswith("data:"))
                if name and data:
                    events.append((name, json.loads(data)))
            assert not any(name == "error" for name, _ in events)
            done = next(data for name, data in events if name == "done")
            answer = "".join(data["content"] for name, data in events if name == "content")
        else:
            done = response.json()
            answer = done["reply"]
        session_id = done["session_id"]
        assert done["mode"] == "ai"
        assert "https://vynxcloud.me/home?tab=vps" in answer
        assert "[[vynx:" not in answer
        assert captured[-1][-1] == {"role": "user", "content": message}
        assert len([turn for turn in captured[-1] if turn["role"] == "user"]) == index + 1
        assert "Customer support response rules" in captured[-1][0]["content"]
    assert len(captured) == len(prompts)
    assert "500k" in queries[1]
    assert queries[-1] == prompts[-1]
