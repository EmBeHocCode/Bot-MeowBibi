"""Actual PHP session/Console/gateway, Python ASGI and mocked model in scratch.

Opt in via run-support-offline.py --vynx-fixture-root ... --php-binary ... .
PHP receives only a synthetic environment, -n, no curl and an allowlisted copy.
"""
import asyncio
import json
import os
from pathlib import Path
import subprocess
import tempfile

from fastapi import FastAPI
import httpx
import pytest

from api import vynx_read_chat as api
from services.vynx_admin_contracts import AdminReadRequest
from services.vynx_admin_read import PhpReadClient, ReadRejected, run_admin_read
from tests.admin_read_fakes import FakeSelector, config, request_payload


class PhpFixture:
    def __init__(self, directory, root, binary):
        self.directory = directory
        self.command = [str(binary), "-n"]
        if (binary.parent / "ext").is_dir():
            self.command += ["-d", "extension_dir=" + str(binary.parent / "ext")]
        self.command += ["-d", "extension=pdo_sqlite", "-d", "extension=mbstring",
                         str(root / "tests/fixtures/meow-read/harness.php")]
        self.environment = {"MEOW_FOUNDATION_OFFLINE": "1", "SystemRoot": os.environ.get("SystemRoot", ""),
                            "ProgramData": directory, "TEMP": directory, "TMP": directory}
        self.children = []
        self.calls = []

    def call(self, body):
        result = subprocess.run(self.command, input=json.dumps(body), capture_output=True, text=True,
                                encoding="utf-8", cwd=self.directory, env=self.environment, timeout=6)
        if result.returncode != 0 or result.stderr:
            raise AssertionError("Isolated PHP CLI fixture failed (raw output suppressed)")
        return json.loads(result.stdout)

    def start_chat(self, body):
        process = subprocess.Popen(self.command, stdin=subprocess.PIPE, stdout=subprocess.PIPE, stderr=subprocess.PIPE,
                                   text=True, encoding="utf-8", cwd=self.directory, env=self.environment)
        self.children.append(process)
        process.stdin.write(json.dumps({"operation": "chat", "actor": 303, "channel": "admin", **body}) + "\n")
        process.stdin.flush()
        return process

    def response(self, request):
        operation = request.url.path.rsplit("/", 1)[-1]
        self.calls.append(operation)
        result = self.call({"operation": operation, "body": json.loads(request.content)})
        return httpx.Response(result["status"], json=result["body"])

    def finish(self, process, status, body):
        output, errors = process.communicate(json.dumps({"status": status, "body": json.dumps(body)}) + "\n", timeout=6)
        assert process.returncode == 0 and not errors, "Isolated PHP delivery failed (raw output suppressed)"
        return json.loads(output)

    def close(self):
        for child in self.children:
            if child.poll() is None:
                child.terminate()
                child.wait(timeout=5)
            for stream in (child.stdin, child.stdout, child.stderr):
                if stream:
                    stream.close()


@pytest.fixture
def php():
    root, binary = os.getenv("VYNX_PHP_FIXTURE_ROOT"), os.getenv("VYNX_PHP_BINARY")
    if not root or not binary:
        pytest.skip("Optional PHP interop requires explicit source-only runner arguments")
    with tempfile.TemporaryDirectory(prefix="meow-foundation-python-admin-") as directory:
        os.chmod(directory, 0o700)
        fixture = PhpFixture(directory, Path(root), Path(binary))
        try:
            assert fixture.call({"operation": "init"}) == {"ready": True}
            yield fixture
        finally:
            fixture.close()


def issue(php, actor=303, channel="admin"):
    request = request_payload()
    result = php.call({"operation": "issue", "actor": actor, "channel": channel,
                       "request_id": request.gateway.request_id, "conversation_id": request.gateway.conversation_id})
    return request, result


@pytest.mark.asyncio
async def test_real_php_consume_sales_schema_and_replay(php):
    php.call({"operation": "seed_sales"})
    request, issued = issue(php)
    request = request.model_copy(update={"gateway": request.gateway.model_validate(issued["body"])})
    selector = FakeSelector()
    async with httpx.AsyncClient(transport=httpx.MockTransport(php.response)) as client:
        gateway = PhpReadClient(config(), client)
        result = await run_admin_read(request, gateway, selector.factory)
        assert result["data"]["mode"] == "verified_read"
        assert "150.000 đ, 1 giao dịch" in result["data"]["reply"]
        assert "DEMO: 1" in result["data"]["reply"] and "chưa xác minh: 1" in result["data"]["reply"]
        with pytest.raises(ReadRejected, match="FORBIDDEN"):
            await run_admin_read(request, gateway, selector.factory)
    assert len(selector.requests) == 1 and php.calls == ["consume", "read", "consume"]


@pytest.mark.parametrize("change", ["revoke", "downgrade", "archive_room", "expire"])
@pytest.mark.asyncio
async def test_real_php_revocation_after_model_never_delivers_finance(php, change):
    request, issued = issue(php)
    request = request.model_copy(update={"gateway": request.gateway.model_validate(issued["body"])})
    selector = FakeSelector(on_select=lambda: php.call({"operation": change, "user": 303}))
    async with httpx.AsyncClient(transport=httpx.MockTransport(php.response)) as client:
        with pytest.raises(ReadRejected, match="FORBIDDEN"):
            await run_admin_read(request, PhpReadClient(config(), client), selector.factory)


@pytest.mark.asyncio
async def test_real_php_query_failure_never_becomes_zero(php):
    request, issued = issue(php)
    request = request.model_copy(update={"gateway": request.gateway.model_validate(issued["body"])})
    php.call({"operation": "flag", "name": "query_error"})
    async with httpx.AsyncClient(transport=httpx.MockTransport(php.response)) as client:
        result = await run_admin_read(request, PhpReadClient(config(), client), FakeSelector().factory)
    assert result["data"]["mode"] == "unavailable"
    assert "0" not in result["data"]["reply"]


@pytest.mark.parametrize("actor,channel", [("guest", "support"), (101, "support"), (303, "support")])
@pytest.mark.asyncio
async def test_real_php_support_even_admin_cannot_call_finance(php, actor, channel):
    request, issued = issue(php, actor, channel)
    assert issued["status"] == 200
    request = request.model_copy(update={"gateway": request.gateway.model_validate(issued["body"])})
    selector = FakeSelector()
    async with httpx.AsyncClient(transport=httpx.MockTransport(php.response)) as client:
        with pytest.raises(ReadRejected, match="FORBIDDEN"):
            await run_admin_read(request, PhpReadClient(config(), client), selector.factory)
    assert not selector.requests and php.calls == ["consume"]


def test_real_php_member_cannot_issue_admin_ticket(php):
    _, issued = issue(php, actor=101)
    assert issued["status"] == 403


@pytest.mark.parametrize("revoke_before_delivery", [False, True])
@pytest.mark.asyncio
async def test_existing_console_send_python_asgi_php_commit_roundtrip(php, monkeypatch, revoke_before_delivery):
    php.call({"operation": "seed_sales"})
    process = php.start_chat({"message": "Doanh số VPS tháng 11/2026?", "history": [
        {"role": "user", "content": "Mình cần xem báo cáo VPS."},
        {"role": "assistant", "content": "Anh/chị muốn xem tháng nào?"},
    ]})
    line = await asyncio.wait_for(asyncio.to_thread(process.stdout.readline), timeout=8)
    turn = json.loads(line)
    assert turn["kind"] == "chat_request"
    selector = FakeSelector()
    cfg = config(chat_key="fixture-chat-key-not-a-real-secret-123456", read_key="fixture-read-key-not-a-real-secret-123456")
    monkeypatch.setattr(api.AdminReadConfig, "from_environment", lambda: cfg)
    monkeypatch.setattr(api, "configured_selector", lambda _cfg: selector.factory())
    app = FastAPI()
    app.include_router(api.router)
    async with httpx.AsyncClient(transport=httpx.MockTransport(php.response)) as callback:
        monkeypatch.setattr(api, "PhpReadClient", lambda _cfg, _client: PhpReadClient(cfg, callback))
        async with httpx.AsyncClient(transport=httpx.ASGITransport(app=app), base_url="https://meow.fixture.invalid") as client:
            response = await client.post("/api/internal/vynx-read-chat", json=turn["body"], headers={"Authorization": "Bearer " + turn["key"]})
    assert response.status_code == 200 and response.json()["data"]["mode"] == "verified_read"
    assert selector.requests[0].messages[1]["content"] == "Mình cần xem báo cáo VPS."
    if revoke_before_delivery:
        php.call({"operation": "revoke", "user": 303})
    delivered = php.finish(process, response.status_code, response.json())
    assert delivered["delivered"] is not revoke_before_delivery
    if revoke_before_delivery:
        assert delivered["reply"] is None and delivered["persisted_assistant"] == 0
    else:
        assert "150.000 đ, 1 giao dịch" in delivered["reply"]
