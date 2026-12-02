"""Strict subset of the existing PHP read gateway contract; no runtime imports."""
import calendar
import json
from datetime import datetime, timezone
from typing import Annotated, Literal

from pydantic import BaseModel, ConfigDict, Field, field_validator, model_validator

MAX_AMOUNT = 9_000_000_000_000_000
Number = Annotated[int, Field(ge=0, le=MAX_AMOUNT)]
LocalId = Annotated[int, Field(gt=0, le=9_007_199_254_740_991)]
HexToken = Annotated[str, Field(pattern=r"^[a-f0-9]{64}$")]
Uuid = Annotated[str, Field(pattern=r"(?i)^[a-f0-9]{8}-[a-f0-9]{4}-[1-8][a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$")]
Month = Annotated[str, Field(pattern=r"^20[0-9]{2}-(0[1-9]|1[0-2])$")]


def strict_json(raw: str | bytes):
    def pairs(items):
        result = {}
        for key, value in items:
            if key in result:
                raise ValueError("Duplicate JSON key")
            result[key] = value
        return result

    def invalid_constant(_value):
        raise ValueError("Invalid JSON number")

    return json.loads(raw, object_pairs_hook=pairs, parse_constant=invalid_constant)


class Contract(BaseModel):
    model_config = ConfigDict(extra="forbid", strict=True, frozen=True, hide_input_in_errors=True)


class GatewayTicket(Contract):
    ticket: HexToken = Field(repr=False)
    request_id: Uuid
    conversation_id: Uuid


class HistoryMessage(Contract):
    role: Literal["user", "assistant"]
    content: str = Field(min_length=1, max_length=4000)


class AdminChat(Contract):
    message: str = Field(min_length=1, max_length=4000)
    history: list[HistoryMessage] = Field(default_factory=list, max_length=24)

    @model_validator(mode="after")
    def history_size(self):
        encoded = json.dumps([m.model_dump() for m in self.history], ensure_ascii=False).encode("utf-8")
        if not self.message.strip() or len(encoded) > 24000:
            raise ValueError("Invalid chat size")
        return self


class AdminReadRequest(Contract):
    gateway: GatewayTicket
    chat: AdminChat
    budget_ms: int = Field(ge=1000, le=45000)


class TrustedActor(Contract):
    issuer: Literal["vynx-php-gateway"]
    audience: Literal["guest", "customer", "admin"]
    subject: LocalId | None
    permissions: list[Literal["catalog.public.read", "vps.own.read", "finance.view"]] = Field(max_length=3)
    tool_allowlist: list[Literal["list_public_plans", "list_my_vps", "get_my_vps_status", "get_monthly_sales"]] = Field(max_length=4)
    request_id: Uuid
    conversation_id: Uuid
    issued_at: int = Field(ge=0)
    expires_at: int = Field(gt=0)

    @model_validator(mode="after")
    def valid_grant(self):
        if ((self.audience == "guest") != (self.subject is None)
                or not 0 < self.expires_at - self.issued_at <= 60000
                or len(set(self.permissions)) != len(self.permissions)
                or len(set(self.tool_allowlist)) != len(self.tool_allowlist)):
            raise ValueError("Invalid grant")
        return self


class ConsumedTicket(Contract):
    actor: TrustedActor
    delegation: HexToken = Field(repr=False)


class MonthlySalesInput(Contract):
    month: Month


class Aggregate(Contract):
    count: Number
    amount: Number


class SalesTypes(Contract):
    buy: Aggregate
    renew: Aggregate
    upgrade: Aggregate
    demo: Aggregate
    unverified: Aggregate


class Period(Contract):
    month: Month
    label: str
    start: str
    end: str
    days: int = Field(ge=28, le=31)


class MonthlySalesReport(Contract):
    available: Literal[True]
    period: Period
    count: Number
    amount: Number
    types: SalesTypes
    daily: dict[str, Aggregate] = Field(max_length=31)
    complete: bool
    scope: Literal["verified_live_vps"]

    @field_validator("available", mode="before")
    @classmethod
    def literal_success(cls, value):
        if value is not True:
            raise ValueError("Invalid report availability")
        return value

    @model_validator(mode="after")
    def consistent(self):
        year, month = map(int, self.period.month.split("-"))
        days = calendar.monthrange(year, month)[1]
        next_month = f"{year + (month == 12):04d}-{month % 12 + 1:02d}"
        live = [self.types.buy, self.types.renew, self.types.upgrade]
        if (self.period.label != f"{month:02d}/{year}"
                or self.period.start != f"{self.period.month}-01 00:00:00"
                or self.period.end != f"{next_month}-01 00:00:00"
                or self.period.days != days
                or set(self.daily) != {f"{self.period.month}-{day:02d}" for day in range(1, days + 1)}
                or sum(row.count for row in live) != self.count
                or sum(row.amount for row in live) != self.amount
                or sum(row.count for row in self.daily.values()) != self.count
                or sum(row.amount for row in self.daily.values()) != self.amount
                or any(row.count == 0 and row.amount != 0 for row in [
                    *live, self.types.demo, self.types.unverified, *self.daily.values(),
                ])
                or self.complete != (self.types.unverified.count == 0)):
            raise ValueError("Inconsistent monthly report")
        return self


class FinanceSnapshot(Contract):
    available: bool
    observed_at: str | None
    stale: bool
    provider_mode: Literal["live", "demo", "mixed", "unknown"]
    scope: Literal["finance"]
    subject: LocalId
    request_id: Uuid
    conversation_id: Uuid
    data: MonthlySalesReport | None
    error_code: Literal["FORBIDDEN", "BACKEND_UNAVAILABLE"] | None = None

    @model_validator(mode="after")
    def valid_snapshot(self):
        if self.available:
            if self.data is None or self.error_code is not None or self.stale or self.provider_mode != "live":
                raise ValueError("Invalid finance snapshot")
            if not self.observed_at or not self.observed_at.endswith(("Z", "+00:00")):
                raise ValueError("Invalid observation")
            stamp = datetime.fromisoformat(self.observed_at.replace("Z", "+00:00"))
            age = (datetime.now(timezone.utc) - stamp).total_seconds()
            if not 0 <= age <= 60:
                raise ValueError("Stale observation")
        elif self.data is not None or self.error_code is None or self.observed_at is not None or not self.stale:
            raise ValueError("Invalid unavailable snapshot")
        return self
