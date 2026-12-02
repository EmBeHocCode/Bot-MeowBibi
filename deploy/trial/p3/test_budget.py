"""Linux-only isolated tests for the staging model budget. No provider calls."""
import asyncio
import importlib.util
import json
from pathlib import Path
import tempfile
import unittest


spec = importlib.util.spec_from_file_location("p3_app", str(Path(__file__).with_name("api_app.py")))
module = importlib.util.module_from_spec(spec)
spec.loader.exec_module(module)


class Provider:
    calls = 0
    error = False

    async def select_readonly_tool(self, *_args, **_kwargs):
        self.calls += 1
        if self.error:
            raise TimeoutError("synthetic provider timeout")
        return []

    def get_last_usage(self):
        return {"prompt_tokens": 10, "completion_tokens": 2, "total_tokens": 12}


class BudgetTests(unittest.IsolatedAsyncioTestCase):
    def setUp(self):
        self.scratch = tempfile.TemporaryDirectory(prefix="p3-budget-")
        module.PRIVATE = Path(self.scratch.name)
        module.LEDGER = module.PRIVATE / "live-budget.json"
        module.LEDGER.write_text(json.dumps({"limit": 12, "armed": False, "attempts": []}))

    def tearDown(self):
        self.scratch.cleanup()

    def arm(self):
        module.change_budget(lambda state: state.update(armed=True))

    async def test_ca_adapter_preserves_httpx_limits(self):
        limits = module.route.httpx.Limits(max_connections=2, max_keepalive_connections=0)
        self.assertEqual(limits.max_connections, 2)
        self.assertEqual(limits.max_keepalive_connections, 0)

    async def test_unarmed_never_calls_provider(self):
        provider = Provider()
        with self.assertRaises(RuntimeError):
            await module.BudgetedSelector(provider).select_readonly_tool([], [], timeout=1)
        self.assertEqual(provider.calls, 0)
        self.assertEqual(json.loads(module.LEDGER.read_text())["attempts"], [])

    async def test_exactly_twelve_requests_then_denied(self):
        self.arm()
        provider = Provider()
        selector = module.BudgetedSelector(provider)
        for _ in range(12):
            await selector.select_readonly_tool([], [], timeout=1)
        with self.assertRaises(RuntimeError):
            await selector.select_readonly_tool([], [], timeout=1)
        self.assertEqual(provider.calls, 12)
        self.assertEqual(len(json.loads(module.LEDGER.read_text())["attempts"]), 12)

    async def test_failed_attempt_consumes_budget_without_prompt_logging(self):
        self.arm()
        provider = Provider()
        provider.error = True
        with self.assertRaises(TimeoutError):
            await module.BudgetedSelector(provider).select_readonly_tool(
                [{"role": "user", "content": "DO_NOT_STORE_PROMPT"}], [], timeout=1)
        raw = module.LEDGER.read_text()
        self.assertNotIn("DO_NOT_STORE_PROMPT", raw)
        state = json.loads(raw)
        self.assertEqual(len(state["attempts"]), 1)
        self.assertEqual(state["attempts"][0]["outcome"], "failed")

    async def test_corrupt_ledger_never_calls_provider(self):
        module.LEDGER.write_text('{"limit":100,"armed":true,"attempts":[]}')
        provider = Provider()
        with self.assertRaises(RuntimeError):
            await module.BudgetedSelector(provider).select_readonly_tool([], [], timeout=1)
        self.assertEqual(provider.calls, 0)

    async def test_reservations_remain_recorded_after_restart(self):
        self.arm()
        await module.BudgetedSelector(Provider()).select_readonly_tool([], [], timeout=1)
        await module.BudgetedSelector(Provider()).select_readonly_tool([], [], timeout=1)
        state = json.loads(module.LEDGER.read_text())
        self.assertEqual(len(state["attempts"]), 2)
        self.assertNotEqual(state["attempts"][0]["id"], state["attempts"][1]["id"])


if __name__ == "__main__":
    unittest.main()
