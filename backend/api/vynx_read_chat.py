"""Existing PHP staging chat envelope; never a public/admin-token authority grant."""
import asyncio
from contextlib import asynccontextmanager
import hmac
import logging

from fastapi import APIRouter, Request
from fastapi.responses import JSONResponse
import httpx

from services.vynx_admin_contracts import AdminReadRequest, strict_json
from services.vynx_admin_read import AdminReadConfig, PhpReadClient, ReadRejected, run_admin_read

router = APIRouter()
_slots = asyncio.Semaphore(2)
logger = logging.getLogger(__name__)


@asynccontextmanager
async def configured_selector(config: AdminReadConfig):
    from database import AsyncSessionLocal
    from models import Agent
    from core.encryption import decrypt_api_key
    from services.llm_service import get_llm_service, OpenAIProvider

    # Load only configured agent credentials, after PHP verified finance access.
    # No user-selected agent, DB writes, KB retrieval or saved chat history.
    async with AsyncSessionLocal() as db:
        agent = await db.get(Agent, config.agent_id)
        if (agent is None or agent.workspace_id != config.workspace_id
                or not agent.is_active or agent.deleted_at is not None
                or agent.provider_type != "google" or not agent.api_key or not agent.model):
            raise ReadRejected("CONFIG_UNAVAILABLE")
        key = decrypt_api_key(agent.api_key)
        if not key:
            raise ReadRejected("CONFIG_UNAVAILABLE")
        provider = get_llm_service(
            api_key=key, api_base=agent.api_base, model=agent.model, provider_type=agent.provider_type,
        )
    if not isinstance(provider, OpenAIProvider):
        raise ReadRejected("CONFIG_UNAVAILABLE")
    try:
        yield provider
    finally:
        await provider.client.close()


def failure(status: int, code: str):
    return JSONResponse({"success": False, "error": code}, status_code=status,
                        headers={"Cache-Control": "no-store, private", "X-Content-Type-Options": "nosniff"})


@router.post("/api/internal/vynx-read-chat", include_in_schema=False)
async def vynx_read_chat(request: Request):
    return await handle_read_chat(request, AdminReadConfig.from_environment(), slots=_slots,
                                  gateway_factory=PhpReadClient, selector_factory=configured_selector)


async def handle_read_chat(request: Request, config: AdminReadConfig, *, slots,
                           gateway_factory, selector_factory):
    """Shared bounded transport; each route supplies its own server-only policy."""
    try:
        config.validate()
    except ReadRejected as error:
        return failure(404 if error.code == "TOOLS_DISABLED" else 503, error.code)
    # X-Forwarded-Proto is not an authority source; TLS must reach the ASGI scope.
    # TLS termination requires a deployment-reviewed trusted-proxy configuration.
    if request.url.scheme != "https" or len(request.headers.getlist("authorization")) != 1:
        return failure(403, "REQUEST_REJECTED")
    supplied = request.headers.get("authorization", "").encode("utf-8")
    if not hmac.compare_digest(supplied, f"Bearer {config.chat_key}".encode("ascii")):
        return failure(403, "REQUEST_REJECTED")
    if slots.locked():
        return failure(429, "LIMIT_EXCEEDED")
    async with slots:
        try:
            async with asyncio.timeout(5):
                if request.headers.get("content-type", "").split(";")[0].lower() != "application/json":
                    return failure(400, "REQUEST_REJECTED")
                body = bytearray()
                async for chunk in request.stream():
                    body.extend(chunk)
                    if len(body) > 49152:
                        return failure(413, "REQUEST_REJECTED")
                # Explicit validation prevents FastAPI/Pydantic from echoing raw
                # tickets/history in a 422 response. Unknown fields are rejected.
                payload = AdminReadRequest.model_validate(strict_json(body.decode("utf-8")))
        except (ValueError, TypeError, RecursionError):
            return failure(400, "REQUEST_REJECTED")
        except TimeoutError:
            return failure(408, "TIMEOUT")
        try:
            async with asyncio.timeout(payload.budget_ms / 1000):
                async with httpx.AsyncClient(
                    timeout=2, follow_redirects=False, trust_env=False,
                    limits=httpx.Limits(max_connections=2, max_keepalive_connections=0),
                ) as client:
                    result = await run_admin_read(
                        payload, gateway_factory(config, client), lambda: selector_factory(config),
                    )
            logger.info("vynx_admin_read request_id=%s outcome=%s", payload.gateway.request_id, result["data"]["mode"])
            return JSONResponse(result, headers={"Cache-Control": "no-store, private", "X-Content-Type-Options": "nosniff"})
        except ReadRejected as error:
            logger.info("vynx_admin_read request_id=%s outcome=%s", payload.gateway.request_id, error.code)
            return failure(403 if error.code == "FORBIDDEN" else 503, error.code)
        except TimeoutError:
            logger.info("vynx_admin_read request_id=%s outcome=TIMEOUT", payload.gateway.request_id)
            return failure(504, "TIMEOUT")
        except Exception:
            # Never include SDK, SQL, URLs, validation inputs or raw gateway errors.
            return failure(503, "READ_UNAVAILABLE")
