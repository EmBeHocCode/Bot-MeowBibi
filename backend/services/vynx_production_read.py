"""Production opt-in policy; it cannot enable or repurpose the staging endpoint."""
from dataclasses import dataclass
import hmac
import os
import re
from typing import Literal

from pydantic import Field

from services.vynx_admin_contracts import (
    Contract, ConsumedTicket, GatewayTicket, HexToken, MonthlySalesInput, Uuid,
)
from services.vynx_admin_read import AdminReadConfig, PhpReadClient, ReadRejected


@dataclass(frozen=True)
class ProductionReadConfig(AdminReadConfig):
    @classmethod
    def from_environment(cls):
        workspace = os.getenv("VYNX_PRODUCTION_READ_WORKSPACE_ID", "")
        return cls(
            enabled=os.getenv("VYNX_PRODUCTION_READ_ENABLED") == "1",
            environment=os.getenv("APP_ENV", ""),
            chat_key=os.getenv("MEOW_PRODUCTION_CHAT_KEY", ""),
            read_key=os.getenv("MEOW_PRODUCTION_READ_KEY", ""),
            origin=os.getenv("VYNX_PRODUCTION_READ_ORIGIN", ""),
            agent_id=os.getenv("VYNX_PRODUCTION_READ_AGENT_ID", ""),
            workspace_id=int(workspace) if re.fullmatch(r"[1-9][0-9]{0,9}", workspace) else 0,
        )

    def validate(self):
        if not self.enabled or self.environment != "production":
            raise ReadRejected("TOOLS_DISABLED")
        self._validate_connection()
        for name in ("MEOW_STAGING_CHAT_KEY", "MEOW_READ_S2S_KEY"):
            other = os.getenv(name, "")
            if other and any(hmac.compare_digest(other.encode(), key.encode())
                             for key in (self.chat_key, self.read_key)):
                raise ReadRejected("CONFIG_UNAVAILABLE")


class ProductionReadCall(Contract):
    delegation: HexToken = Field(repr=False)
    request_id: Uuid
    conversation_id: Uuid
    tool: Literal["get_monthly_sales"]
    input: MonthlySalesInput


class ProductionPhpReadClient(PhpReadClient):
    callback_path = "/api/meow-production-read"

    async def post(self, operation: str, body: dict):
        # Reject foreign tools before sending anything to PHP. The production
        # PHP dispatcher independently enforces the same boundary before SQL.
        try:
            if operation == "consume":
                GatewayTicket.model_validate(body)
            elif operation == "read":
                ProductionReadCall.model_validate(body)
            else:
                raise ReadRejected("FORBIDDEN")
        except (ValueError, TypeError):
            raise ReadRejected("FORBIDDEN") from None
        result = await super().post(operation, body)
        if operation == "consume":
            try:
                actor = ConsumedTicket.model_validate(result).actor
                if (actor.audience != "admin" or actor.subject is None
                        or actor.permissions != ["finance.view"]
                        or actor.tool_allowlist != ["get_monthly_sales"]):
                    raise ReadRejected("FORBIDDEN")
            except (ValueError, TypeError):
                raise ReadRejected("FORBIDDEN") from None
        return result
