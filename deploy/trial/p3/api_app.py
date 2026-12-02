"""Staging-only ASGI composition; no production lifespan, scheduler or RAG."""
import asyncio
from contextlib import asynccontextmanager
from datetime import datetime, timezone
import fcntl
import json
import os
from pathlib import Path
import secrets
import ssl
import sys
from types import SimpleNamespace
import uuid

from fastapi import FastAPI

sys.path.insert(0, os.getenv("P3_APP_SOURCE", "/app"))
from api import vynx_read_chat as route

# The private staging CA is explicit because trust_env=False deliberately ignores
# SSL_CERT_FILE. Keep certificate verification on; never enable proxy-env trust.
original_http_client = route.httpx.AsyncClient


def staging_http_client(*args, **kwargs):
    kwargs["verify"] = ssl.create_default_context(cafile="/p3-trust/ca-bundle.pem")
    return original_http_client(*args, **kwargs)


staging_httpx = SimpleNamespace(**vars(route.httpx))
staging_httpx.AsyncClient = staging_http_client
route.httpx = staging_httpx
original_gateway = route.PhpReadClient


class StagingGateway(original_gateway):
    async def post(self, operation, body):
        try:
            result = await super().post(operation, body)
            print(json.dumps({"p3_phase": operation, "outcome": "received"}), flush=True)
            return result
        except Exception as error:
            code = error.code if isinstance(error, route.ReadRejected) else type(error).__name__
            print(json.dumps({"p3_phase": operation, "outcome": code}), flush=True)
            raise


route.PhpReadClient = StagingGateway

PRIVATE = Path("/p3-api-private")
LEDGER = PRIVATE / "live-budget.json"


def change_budget(operation):
    if PRIVATE.is_symlink() or LEDGER.is_symlink():
        raise RuntimeError("Invalid staging ledger")
    with (PRIVATE / "budget.lock").open("a+b") as lock:
        fcntl.flock(lock, fcntl.LOCK_EX)
        state = json.loads(LEDGER.read_text())
        if (set(state) != {"limit", "armed", "attempts"} or state["limit"] != 12
                or type(state["armed"]) is not bool or not isinstance(state["attempts"], list)
                or len(state["attempts"]) > 12):
            raise RuntimeError("Invalid staging ledger")
        result = operation(state)
        target = PRIVATE / (".budget-" + secrets.token_hex(8))
        try:
            with target.open("x", encoding="utf-8") as output:
                os.chmod(target, 0o600)
                json.dump(state, output)
                output.flush()
                os.fsync(output.fileno())
            target.replace(LEDGER)
        finally:
            if target.exists():
                target.unlink()
        return result


class BudgetedSelector:
    def __init__(self, selector):
        self.selector = selector

    async def select_readonly_tool(self, messages, tools, *, timeout):
        def reserve(state):
            if not state["armed"] or len(state["attempts"]) >= state["limit"]:
                raise RuntimeError("Staging model calls disabled or exhausted")
            attempt = {"id": uuid.uuid4().hex, "at": datetime.now(timezone.utc).isoformat(), "outcome": "reserved"}
            state["attempts"].append(attempt)
            return attempt["id"]
        call_id = change_budget(reserve)
        outcome = "failed"
        try:
            result = await self.selector.select_readonly_tool(messages, tools, timeout=timeout)
            outcome = "completed"
            return result
        finally:
            def finish(state):
                for attempt in state["attempts"]:
                    if attempt["id"] == call_id:
                        attempt["outcome"] = outcome
                        attempt["finished_at"] = datetime.now(timezone.utc).isoformat()
                        usage = self.selector.get_last_usage()
                        if usage and all(type(value) is int and value >= 0 for value in usage.values()):
                            attempt["usage"] = usage
                        return
                raise RuntimeError("Missing reserved attempt")
            change_budget(finish)


original_selector = route.configured_selector


@asynccontextmanager
async def staged_selector(config):
    async with original_selector(config) as provider:
        yield BudgetedSelector(provider)


route.configured_selector = staged_selector


@asynccontextmanager
async def lifespan(_app):
    if (os.getenv("APP_ENV") != "staging" or os.getenv("DATABASE_URL") != "sqlite:////app/data/p3-synthetic.db"
            or not (PRIVATE / "SYNTHETIC_ONLY").is_file()):
        raise RuntimeError("Staging isolation required")
    from database import Base, engine, AsyncSessionLocal
    from models import Agent, Workspace
    async with engine.begin() as connection:
        await connection.run_sync(Base.metadata.create_all)
    async with AsyncSessionLocal() as db:
        if await db.get(Workspace, 1) is None:
            db.add(Workspace(id=1, name="P3 Synthetic", owner_email="p3@example.invalid"))
            await db.flush()
        agent_id = os.environ["VYNX_ADMIN_READ_AGENT_ID"]
        if await db.get(Agent, agent_id) is None:
            db.add(Agent(id=agent_id, workspace_id=1, name="P3 Synthetic Read-Only",
                         provider_type="google", model="gemini-3.5-flash-lite", api_key="",
                         api_base="https://generativelanguage.googleapis.com/v1beta/openai",
                         is_active=True, enable_context=False, enable_auto_fetch=False))
        await db.commit()
    yield
    await engine.dispose()


app = FastAPI(lifespan=lifespan, docs_url=None, redoc_url=None, openapi_url=None)
app.include_router(route.router)


@app.middleware("http")
async def staging_trace(request, call_next):
    response = await call_next(request)
    if request.url.path == "/api/internal/vynx-read-chat":
        print(json.dumps({"p3_phase": "chat_http", "scheme": request.url.scheme, "status": response.status_code}), flush=True)
    return response


@app.get("/health")
async def health():
    return {"status": "ok", "environment": "p3-synthetic-staging", "actionsEnabled": False}
