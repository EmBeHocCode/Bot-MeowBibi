"""Synthetic gateway data only, never accounts or production records."""
import calendar
from contextlib import asynccontextmanager
from datetime import datetime, timezone
import time
from types import SimpleNamespace
from uuid import uuid4

from services.vynx_admin_contracts import AdminReadRequest
from services.vynx_admin_read import AdminReadConfig


def config(**overrides):
    return AdminReadConfig(**{
        "enabled": True, "environment": "test",
        "chat_key": "synthetic-admin-chat-key-not-real-0001",
        "read_key": "synthetic-admin-read-key-not-real-0002",
        "origin": "https://vynx.fixture.invalid", "agent_id": "agt_000000000001", "workspace_id": 1,
        **overrides,
    })


def request_payload(message="Doanh số VPS tháng 11/2026?", history=None):
    return AdminReadRequest.model_validate({
        "gateway": {"ticket": "a" * 64, "request_id": str(uuid4()), "conversation_id": str(uuid4())},
        "chat": {"message": message, "history": history or []}, "budget_ms": 45000,
    })


def actor_for(request, **overrides):
    now = int(time.time() * 1000)
    return {
        "issuer": "vynx-php-gateway", "audience": "admin", "subject": 303,
        "permissions": ["catalog.public.read", "vps.own.read", "finance.view"],
        "tool_allowlist": ["list_public_plans", "list_my_vps", "get_my_vps_status", "get_monthly_sales"],
        "request_id": request.gateway.request_id, "conversation_id": request.gateway.conversation_id,
        "issued_at": now - 100, "expires_at": now + 59000, **overrides,
    }


def report(month="2026-11", *, zero=False):
    year, number = map(int, month.split("-"))
    days = calendar.monthrange(year, number)[1]
    types = {name: {"count": 0, "amount": 0} for name in ["buy", "renew", "upgrade", "demo", "unverified"]}
    daily = {f"{month}-{day:02d}": {"count": 0, "amount": 0} for day in range(1, days + 1)}
    if not zero:
        types["buy"] = {"count": 2, "amount": 300000}
        types["demo"] = {"count": 5, "amount": 75000}
        types["unverified"] = {"count": 1, "amount": 80000}
        daily[f"{month}-01"] = {"count": 2, "amount": 300000}
    return {
        "available": True,
        "period": {"month": month, "label": f"{number:02d}/{year}", "start": f"{month}-01 00:00:00",
                   "end": f"{year + (number == 12)}-{number % 12 + 1:02d}-01 00:00:00", "days": days},
        "count": 0 if zero else 2, "amount": 0 if zero else 300000,
        "types": types, "daily": daily, "complete": zero, "scope": "verified_live_vps",
    }


def snapshot_for(request, **overrides):
    return {
        "available": True, "observed_at": datetime.now(timezone.utc).isoformat(timespec="seconds"),
        "stale": False, "provider_mode": "live", "scope": "finance", "subject": 303,
        "request_id": request.gateway.request_id, "conversation_id": request.gateway.conversation_id,
        "data": report(), **overrides,
    }


class FakeGateway:
    def __init__(self, request, *, actor=None, snapshot=None):
        self.actor = actor if actor is not None else actor_for(request)
        self.snapshot = snapshot if snapshot is not None else snapshot_for(request)
        self.calls = []

    async def post(self, operation, body):
        self.calls.append((operation, body))
        if operation == "consume":
            return {"actor": self.actor, "delegation": "b" * 64}
        return self.snapshot


class FakeSelector:
    def __init__(self, calls=None, error=None, on_select=None):
        self.calls = [{"name": "get_monthly_sales", "arguments": '{"month":"2026-11"}'}] if calls is None else calls
        self.error = error
        self.on_select = on_select
        self.requests = []

    async def select_readonly_tool(self, messages, tools, *, timeout):
        self.requests.append(SimpleNamespace(messages=messages, tools=tools, timeout=timeout))
        if self.on_select:
            self.on_select()
        if self.error:
            raise self.error
        return self.calls

    @asynccontextmanager
    async def factory(self):
        yield self
