"""Standalone provider-budget tests; no app imports, credentials, database or network.

Run directly with Python's standard library. Endpoint tests execute the actual
projection/call AST nodes, not a complete HTTP endpoint or application bootstrap.
"""
import ast
import asyncio
import copy
import logging
import types
import unittest
from pathlib import Path
from unittest.mock import patch

BACKEND = Path(__file__).resolve().parents[1]


class FakeClient:
    def __init__(self, **kwargs):
        self.options = kwargs
        self.calls = []
        self.failures = []
        self.stream_error = False
        self.chat = types.SimpleNamespace(completions=self)

    async def create(self, **kwargs):
        self.calls.append(kwargs)
        await asyncio.sleep(0)
        if self.failures:
            raise self.failures.pop(0)
        if kwargs["stream"]:
            async def chunks():
                yield types.SimpleNamespace(choices=[types.SimpleNamespace(delta=types.SimpleNamespace(content="ok"))])
                if self.stream_error:
                    raise TimeoutError("synthetic stream timeout")
            return chunks()
        return types.SimpleNamespace(choices=[types.SimpleNamespace(message=types.SimpleNamespace(content="ok"))])


def endpoint_nodes():
    tree = ast.parse((BACKEND / "api/v1/endpoints.py").read_bytes())
    prepare = next(n for n in tree.body if isinstance(n, ast.AsyncFunctionDef) and n.name == "prepare_chat_request")
    final = next(n for n in reversed(prepare.body) if isinstance(n, ast.Return))
    value = dict(zip((key.value for key in final.value.keys), final.value.values))["single_attempt"]
    projection = ast.FunctionDef(name="project", args=ast.arguments(posonlyargs=[], args=[ast.arg(arg="params")],
        kwonlyargs=[], kw_defaults=[], defaults=[]), body=[ast.Return(value=copy.deepcopy(value))], decorator_list=[])
    calls = [node for node in ast.walk(tree) if isinstance(node, ast.Call)
        and isinstance(node.func, ast.Attribute) and node.func.attr == "chat_completion"
        and isinstance(node.func.value, ast.Name) and node.func.value.id == "llm"
        and any(keyword.arg is None for keyword in node.keywords)]
    if len(calls) != 2:
        raise AssertionError("Expected both existing chat transport call sites")
    namespace = {}
    for index, call in enumerate(calls):
        body = [ast.Assign(targets=[ast.Name(id="messages", ctx=ast.Store())], value=ast.List(elts=[], ctx=ast.Load())),
            ast.Assign(targets=[ast.Name(id="temperature", ctx=ast.Store())], value=ast.Constant(value=0.1)),
            ast.Assign(targets=[ast.Name(id="max_tokens", ctx=ast.Store())], value=ast.Constant(value=64)),
            ast.Return(value=copy.deepcopy(call))]
        function = ast.FunctionDef(name="invoke" + str(index), args=ast.arguments(posonlyargs=[],
            args=[ast.arg(arg="llm"), ast.arg(arg="chat_context")], kwonlyargs=[], kw_defaults=[], defaults=[]),
            body=body, decorator_list=[])
        module = ast.Module(body=[function] + ([projection] if index == 0 else []), type_ignores=[])
        exec(compile(ast.fix_missing_locations(module), "actual-endpoint-call-nodes", "exec"), namespace)
    return namespace


class SingleAttemptTests(unittest.IsolatedAsyncioTestCase):
    def setUp(self):
        config = types.ModuleType("config")
        config.settings = types.SimpleNamespace(llm_retry_attempts=3,
            llm_retry_base_delay_seconds=0, llm_retry_max_delay_seconds=0)
        sdk = types.ModuleType("openai")
        sdk.AsyncOpenAI = FakeClient
        self.modules = patch.dict("sys.modules", {"config": config, "openai": sdk})
        self.modules.start()
        self.addCleanup(self.modules.stop)
        self.llm = types.ModuleType("offline_source_derived_llm")
        exec(compile((BACKEND / "services/llm_service.py").read_bytes(), "actual-llm-service", "exec"), self.llm.__dict__)
        logger = logging.Logger("offline-provider-budget")
        logger.disabled = True
        self.logger = patch.object(self.llm, "logger", logger)
        self.logger.start()
        self.addCleanup(self.logger.stop)
        self.sleep = patch.object(self.llm.random, "uniform", return_value=0)
        self.sleep.start()
        self.addCleanup(self.sleep.stop)
        self.bridge = endpoint_nodes()

    async def consume(self, provider, **kwargs):
        return [part async for part in provider.chat_completion([], **kwargs)]

    async def test_default_and_true_only_budget_for_both_providers(self):
        for kind in (self.llm.OpenAIProvider, self.llm.OpenAINativeProvider):
            for stream in (True, False):
                for error in (TimeoutError("synthetic timeout"), self.llm.ProviderRateLimitedError("synthetic 429"),
                              self.llm.ProviderUnavailableError("synthetic connection")):
                    for flag, attempts in ((True, 1), (False, 3), ("true", 3), (1, 3), (None, 3)):
                        with self.subTest(provider=kind.__name__, stream=stream, flag=flag):
                            provider = kind(api_key="synthetic-not-a-key")
                            self.assertEqual(provider.client.options["max_retries"], 0)
                            provider.client.failures = [error] * 4
                            with self.assertRaises(self.llm.LLMError):
                                await self.consume(provider, stream=stream, single_attempt=flag)
                            self.assertEqual(len(provider.client.calls), attempts)
                            for payload in provider.client.calls:
                                self.assertNotIn("single_attempt", payload)
                                self.assertNotIn("tools", payload)
                            self.assertEqual(self.llm.settings.llm_retry_attempts, 3)

    async def test_invalid_direct_budget_has_zero_calls(self):
        for value in (False, True, 0, 2, -1, "1", 1.0, {}, []):
            calls = []
            async def operation():
                calls.append(1)
            with self.assertRaises(ValueError):
                await self.llm.retry_llm_operation("synthetic", operation, max_attempts=value)
            self.assertEqual(calls, [])

    async def test_disabled_budget_cannot_be_increased(self):
        for budget in (0, -1):
            self.llm.settings.llm_retry_attempts = budget
            for flag in (True, False):
                provider = self.llm.OpenAIProvider(api_key="synthetic-not-a-key")
                with self.assertRaises(self.llm.LLMError):
                    await self.consume(provider, single_attempt=flag)
                self.assertEqual(provider.client.calls, [])

    async def test_concurrent_turns_do_not_change_global_setting(self):
        async def turn(flag):
            provider = self.llm.OpenAIProvider(api_key="synthetic-not-a-key")
            provider.client.failures = [TimeoutError("synthetic timeout")] * 4
            with self.assertRaises(self.llm.LLMError):
                await self.consume(provider, single_attempt=flag)
            return len(provider.client.calls)
        self.assertEqual(await asyncio.gather(turn(True), turn(False), turn(True), turn(False)), [1, 3, 1, 3])
        self.assertEqual(self.llm.settings.llm_retry_attempts, 3)

    async def test_parse_and_midstream_errors_are_not_retried(self):
        for kind in (self.llm.OpenAIProvider, self.llm.OpenAINativeProvider):
            provider = kind(api_key="synthetic-not-a-key")
            provider.client.failures = [ValueError("synthetic parse failure")]
            with self.assertRaises(self.llm.LLMError):
                await self.consume(provider, single_attempt=True)
            self.assertEqual(len(provider.client.calls), 1)
            provider = kind(api_key="synthetic-not-a-key")
            provider.client.stream_error = True
            with self.assertRaises(self.llm.LLMError):
                await self.consume(provider, single_attempt=True)
            self.assertEqual(len(provider.client.calls), 1)

    async def test_actual_endpoint_projection_and_both_calls(self):
        for flag in (True, False, None, "true", 1, 0, [], {}):
            context = {"single_attempt": self.bridge["project"]({"single_attempt": flag})}
            self.assertIs(context["single_attempt"], flag is True)
            for index in range(2):
                provider = self.llm.OpenAIProvider(api_key="synthetic-not-a-key")
                provider.client.failures = [self.llm.ProviderRateLimitedError("synthetic 429")] * 4
                with self.assertRaises(self.llm.LLMError):
                    async for _ in self.bridge["invoke" + str(index)](provider, context):
                        pass
                self.assertEqual(len(provider.client.calls), 1 if flag is True else 3)
        self.assertFalse(self.bridge["project"]({}))

    def test_normal_calls_omit_new_keyword_for_legacy_provider(self):
        class Legacy:
            def chat_completion(self, messages, system_prompt, stream, temperature, max_tokens):
                return "unchanged"
        for index in range(2):
            self.assertEqual(self.bridge["invoke" + str(index)](Legacy(), {}), "unchanged")
            self.assertEqual(self.bridge["invoke" + str(index)](Legacy(), {"single_attempt": False}), "unchanged")

    async def test_success_keeps_original_stream_and_nonstream_text(self):
        for kind in (self.llm.OpenAIProvider, self.llm.OpenAINativeProvider):
            for stream in (True, False):
                provider = kind(api_key="synthetic-not-a-key")
                self.assertEqual(await self.consume(provider, stream=stream, single_attempt=True), ["ok"])
                self.assertEqual(len(provider.client.calls), 1)


if __name__ == "__main__":
    unittest.main(verbosity=2)
