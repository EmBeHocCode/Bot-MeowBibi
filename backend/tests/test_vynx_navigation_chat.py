"""Real API/temporary DB, with an entirely local mocked model stream."""
import asyncio
import json

import pytest
import pytest_asyncio
from sqlalchemy import select

import database
from api.v1 import endpoints
from core.encryption import encrypt_api_key
from models import Agent, ChatMessage
from services.vynx_navigation import finalize_reply


class SyntheticModel:
    def __init__(self, chunks, delay=0, failure=False):
        self.chunks = chunks
        self.delay = delay
        self.failure = failure
        self.calls = 0
        self.closed = False
        self.started = asyncio.Event()

    async def chat_completion(self, **_kwargs):
        self.calls += 1
        self.started.set()
        try:
            for index, chunk in enumerate(self.chunks):
                if index:
                    await asyncio.sleep(self.delay)
                yield chunk
            if self.failure:
                raise RuntimeError('synthetic provider failure')
        finally:
            self.closed = True

    def get_last_usage(self):
        return None


@pytest_asyncio.fixture
async def guarded_agent(default_agent_id, monkeypatch):
    monkeypatch.setattr(endpoints.settings, 'vynx_customer_navigation_agent_ids', default_agent_id)
    async with database.AsyncSessionLocal() as db:
        agent = await db.get(Agent, default_agent_id)
        agent.kb_id = None
        agent.api_key = encrypt_api_key('synthetic-key-not-real')
        agent.fallback_mode = 'off'
        await db.commit()
    return default_agent_id


def sse_events(text):
    result = []
    for block in text.split('\n\n'):
        name = next((line[6:].strip() for line in block.splitlines() if line.startswith('event:')), None)
        data = '\n'.join(line[5:].strip() for line in block.splitlines() if line.startswith('data:'))
        if name and data:
            result.append((name, json.loads(data)))
    return result


async def response_text(client, agent, model, monkeypatch, endpoint, message='Đọc chính sách ở đâu?', locale='vi-VN'):
    monkeypatch.setattr(endpoints, 'get_llm_service', lambda **_: model)
    result = await client.post(endpoint, json={'agent_id': agent, 'message': message, 'locale': locale})
    assert result.status_code == 200
    if endpoint.endswith('/stream'):
        events = sse_events(result.text)
        assert not [event for event in events if event[0] == 'error']
        return ''.join(payload['content'] for name, payload in events if name == 'content'), result
    return result.json()['reply'], result


@pytest.mark.asyncio
@pytest.mark.parametrize('endpoint', ['/api/v1/chat', '/api/v1/chat/stream'])
async def test_wrong_generated_link_never_reaches_browser_or_saved_history(
    public_client, guarded_agent, monkeypatch, endpoint
):
    model = SyntheticModel(['Read [Policy](https://vynxcloud.me/policies/', 'payment-payment-refund).'])
    text, wire = await response_text(public_client, guarded_agent, model, monkeypatch, endpoint)
    assert text == finalize_reply('[[vynx:unknown]]', 'vi-VN').text
    assert 'payment-payment-refund' not in wire.text
    async with database.AsyncSessionLocal() as db:
        saved = (await db.execute(select(ChatMessage).where(ChatMessage.role == 'assistant'))).scalars().all()
        assert len(saved) == 1
        assert saved[0].content == text
        assert saved[0].mode == 'scripted'
        assert saved[0].matched_by is None
    assert model.calls == 1
    assert model.closed


@pytest.mark.asyncio
@pytest.mark.parametrize('endpoint', ['/api/v1/chat', '/api/v1/chat/stream'])
async def test_split_shortcut_is_rendered_once_in_the_explicit_question_language(
    public_client, guarded_agent, monkeypatch, endpoint
):
    model = SyntheticModel(['Read [[vynx:pay', 'ment-refund]].'])
    text, _ = await response_text(public_client, guarded_agent, model, monkeypatch, endpoint,
                                  message='Please answer in English.', locale='vi-VN')
    assert text == 'Read [Payment and refund policy](https://vynxcloud.me/policies/payment-refund).'
    assert model.calls == 1


@pytest.mark.asyncio
async def test_valid_text_is_not_truncated_or_replaced(public_client, guarded_agent, monkeypatch):
    expected = 'Bạn xem [Gói VPS](https://vynxcloud.me/home?tab=vps). Mình chưa có giá đã duyệt để chốt gói.'
    model = SyntheticModel([expected[:20], expected[20:]])
    text, result = await response_text(public_client, guarded_agent, model, monkeypatch, '/api/v1/chat/stream')
    assert text == expected
    assert len([name for name, _ in sse_events(result.text) if name == 'content']) == 1


@pytest.mark.asyncio
async def test_opt_out_keeps_normal_incremental_streaming(public_client, guarded_agent, monkeypatch):
    monkeypatch.setattr(endpoints.settings, 'vynx_customer_navigation_agent_ids', '')
    model = SyntheticModel(['Hello ', 'there'])
    text, result = await response_text(public_client, guarded_agent, model, monkeypatch, '/api/v1/chat/stream')
    assert text == 'Hello there'
    assert [payload['content'] for name, payload in sse_events(result.text) if name == 'content'] == ['Hello ', 'there']


@pytest.mark.asyncio
async def test_guarded_timeout_discards_partial_reply_and_closes_provider(public_client, guarded_agent, monkeypatch):
    monkeypatch.setattr(endpoints, 'STREAM_FIRST_TOKEN_TIMEOUT_SECONDS', .01)
    monkeypatch.setattr(endpoints, 'STREAM_MAX_DURATION_SECONDS', .07)
    model = SyntheticModel(['Read [bad](https://evil.example/)', 'later'], delay=.3)
    text, wire = await response_text(public_client, guarded_agent, model, monkeypatch, '/api/v1/chat/stream')
    assert 'evil.example' not in wire.text
    assert text.strip()
    assert model.calls == 1
    assert model.closed
    assert ': keepalive' in wire.text


@pytest.mark.asyncio
async def test_provider_failure_discards_partial_reply_without_retry(public_client, guarded_agent, monkeypatch):
    model = SyntheticModel(['Read [bad](https://evil.example/)'], failure=True)
    text, wire = await response_text(public_client, guarded_agent, model, monkeypatch, '/api/v1/chat/stream')
    assert 'evil.example' not in wire.text
    assert 'synthetic provider failure' not in wire.text
    assert text.strip()
    assert model.calls == 1
    assert model.closed


@pytest.mark.asyncio
async def test_slow_valid_answer_keeps_watchdog_and_complete_utf8(public_client, guarded_agent, monkeypatch):
    monkeypatch.setattr(endpoints, 'STREAM_FIRST_TOKEN_TIMEOUT_SECONDS', .01)
    model = SyntheticModel(['Bạn mở ', '[[vynx:password-change]] nhé.'], delay=.05)
    text, wire = await response_text(public_client, guarded_agent, model, monkeypatch, '/api/v1/chat/stream')
    assert text == 'Bạn mở [Đổi mật khẩu](https://vynxcloud.me/customer/security#account-password) nhé.'
    assert ': keepalive' in wire.text
    names = [name for name, _ in sse_events(wire.text)]
    assert names[names.index('thinking_done') + 1] == 'content'
    assert model.closed


@pytest.mark.asyncio
async def test_guarded_oversized_response_does_not_leak_or_retry(public_client, guarded_agent, monkeypatch):
    model = SyntheticModel(['X' * 60000, 'Y' * 6000])
    text, wire = await response_text(public_client, guarded_agent, model, monkeypatch, '/api/v1/chat/stream')
    assert 'X' * 100 not in wire.text
    assert len(text) < 500
    assert model.calls == 1
    assert model.closed


@pytest.mark.asyncio
async def test_client_disconnect_cancels_pending_provider_read(guarded_agent, monkeypatch):
    from api.v1.schemas import ChatRequest
    from tests.qa_fakes import make_http_request
    model = SyntheticModel(['partial', 'waiting'], delay=10)
    monkeypatch.setattr(endpoints, 'get_llm_service', lambda **_: model)
    monkeypatch.setattr(endpoints, 'STREAM_FIRST_TOKEN_TIMEOUT_SECONDS', 60)
    response = await endpoints.chat_stream(ChatRequest(agent_id=guarded_agent, message='Synthetic disconnect', locale='vi-VN'), make_http_request())
    iterator = response.body_iterator
    assert 'event: sources' in await anext(iterator)
    read = asyncio.create_task(anext(iterator))
    await model.started.wait()
    read.cancel()
    with pytest.raises(asyncio.CancelledError):
        await read
    await iterator.aclose()
    assert model.closed
    assert model.calls == 1
