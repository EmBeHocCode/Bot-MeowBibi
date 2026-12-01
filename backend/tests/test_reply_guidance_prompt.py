"""Exercise the real prompt assembly with synthetic sessions and mocked providers."""
import pytest
from datetime import datetime, timezone
from sqlalchemy import text, update

import database
from models import Agent, ChatMessage, ChatSession
from tests.qa_fakes import fake_qa_index, make_http_request


@pytest.mark.asyncio
@pytest.mark.parametrize("followup", [False, True])
async def test_followup_guidance_reaches_prompt_without_rewriting_history(
    default_agent_id, fake_qa_index, followup
):
    from api.v1.endpoints import prepare_chat_request
    from api.v1.schemas import ChatRequest

    previous = "Bạn mở mục Bảo mật để đổi mật khẩu nhé."
    async with database.AsyncSessionLocal() as db:
        await db.execute(update(Agent).where(Agent.id == default_agent_id).values(
            kb_id=None, enable_context=True, system_prompt="Synthetic customer support"
        ))
        session = ChatSession(agent_id=default_agent_id, session_id="b4-synthetic",
                              visitor_id="b4-visitor", locale="vi-VN")
        db.add(session)
        await db.flush()
        if followup:
            db.add(ChatMessage(session_id=session.id, role="assistant", content=previous))
        await db.commit()
        result = await prepare_chat_request(ChatRequest(
            agent_id=default_agent_id, session_id="b4-synthetic", visitor_id="b4-visitor",
            message="Mình không thấy mục đó trên điện thoại.", locale="vi-VN", params={}
        ), make_http_request(), db)

    messages = result["messages"]
    system = messages[0]["content"]
    assert ("without repeating a greeting" in system) is followup
    assert (previous in [message["content"] for message in messages]) is followup
    assert messages[-1]["content"] == "Mình không thấy mục đó trên điện thoại."
    if followup:
        assert "confirmed tool result" in system
        assert "language of the user's current question" in system


@pytest.mark.asyncio
@pytest.mark.parametrize("pairs", [2, 6])
@pytest.mark.parametrize("has_history_index", [True, False])
async def test_equal_timestamp_history_keeps_turn_order_and_last_ten(
    default_agent_id, fake_qa_index, pairs, has_history_index
):
    from api.v1.endpoints import prepare_chat_request
    from api.v1.schemas import ChatRequest

    stamp = datetime(2026, 12, 1, 0, 0, tzinfo=timezone.utc)
    history = [{"role": role, "content": f"{role}-{turn}"}
               for turn in range(pairs) for role in ("user", "assistant")]
    async with database.AsyncSessionLocal() as db:
        if not has_history_index:
            # Legacy fixtures may lack this optional performance index. Ordering
            # must be explicit, not an accidental side effect of an index scan.
            await db.execute(text("DROP INDEX IF EXISTS ix_chat_messages_session_created"))
        await db.execute(update(Agent).where(Agent.id == default_agent_id).values(
            kb_id=None, enable_context=True
        ))
        session = ChatSession(agent_id=default_agent_id, session_id="b4-order",
                              visitor_id="b4-order-visitor", locale="vi-VN")
        db.add(session)
        await db.flush()
        db.add_all([ChatMessage(session_id=session.id, created_at=stamp, **message)
                    for message in history])
        await db.commit()
        result = await prepare_chat_request(ChatRequest(
            agent_id=default_agent_id, session_id="b4-order", visitor_id="b4-order-visitor",
            message="Continue this conversation.", locale="en-US", params={}
        ), make_http_request(), db)

    assert result["messages"][1:-1] == history[-10:]
    assert result["messages"][-1] == {"role": "user", "content": "Continue this conversation."}
