from types import SimpleNamespace as S

import pytest

from services.llm_service import OpenAIProvider, ProviderUnavailableError
from services.vynx_admin_read import TOOL


def provider(response=None, error=None):
    calls = []

    async def create(**kwargs):
        calls.append(kwargs)
        if error:
            raise error
        return response
    # Actual new provider method, injected SDK boundary, no socket/key/environment.
    instance = OpenAIProvider.__new__(OpenAIProvider)
    instance.model = "synthetic-gemini"
    instance.last_usage = None
    instance.client = S(chat=S(completions=S(create=create)))
    return instance, calls


@pytest.mark.asyncio
async def test_function_call_one_attempt_no_stream_and_no_model_prose():
    result = S(choices=[S(finish_reason="tool_calls", message=S(
        content="I rebooted the VPS and revenue is 999999999.",
        tool_calls=[S(type="function", function=S(name="get_monthly_sales", arguments='{"month":"2026-11"}'))],
    ))], usage=S(prompt_tokens=10, completion_tokens=5, total_tokens=15))
    instance, calls = provider(result)
    answer = await instance.select_readonly_tool([{"role": "user", "content": "Sales?"}], [TOOL], timeout=1)
    assert answer == [{"name": "get_monthly_sales", "arguments": '{"month":"2026-11"}'}]
    assert len(calls) == 1 and calls[0]["stream"] is False
    assert calls[0]["max_tokens"] == 192 and calls[0]["tools"] == [TOOL]
    assert instance.get_last_usage()["total_tokens"] == 15


@pytest.mark.asyncio
async def test_prose_without_tool_not_exposed():
    instance, calls = provider(S(choices=[S(finish_reason="stop", message=S(content="Đã hoàn tiền.", tool_calls=None))]))
    assert await instance.select_readonly_tool([], [TOOL], timeout=1) == []
    assert len(calls) == 1


@pytest.mark.parametrize("finish,calls", [("length", []), ("content_filter", []), ("tool_calls", [S(type="function")] * 2)])
@pytest.mark.asyncio
async def test_incomplete_parallel_or_unsafe_response_rejected(finish, calls):
    instance, seen = provider(S(choices=[S(finish_reason=finish, message=S(tool_calls=calls))]))
    with pytest.raises(ProviderUnavailableError):
        await instance.select_readonly_tool([], [TOOL], timeout=1)
    assert len(seen) == 1


@pytest.mark.parametrize("error", [TimeoutError("private-timeout"), RuntimeError("private-secret-key")])
@pytest.mark.asyncio
async def test_no_automatic_retry_or_raw_error(error):
    instance, calls = provider(error=error)
    with pytest.raises((TimeoutError, ProviderUnavailableError)) as caught:
        await instance.select_readonly_tool([], [TOOL], timeout=1)
    assert len(calls) == 1
    if not isinstance(error, TimeoutError):
        assert "private-secret-key" not in str(caught.value)
