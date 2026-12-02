"""Default-off production endpoint, separate from support and synthetic staging."""
import asyncio

from fastapi import APIRouter, Request

from api.vynx_read_chat import configured_selector, handle_read_chat
from services.vynx_production_read import ProductionPhpReadClient, ProductionReadConfig

router = APIRouter()
_slots = asyncio.Semaphore(2)


@router.post("/api/internal/vynx-production-read-chat", include_in_schema=False)
async def production_read_chat(request: Request):
    return await handle_read_chat(request, ProductionReadConfig.from_environment(), slots=_slots,
                                  gateway_factory=ProductionPhpReadClient, selector_factory=configured_selector)
