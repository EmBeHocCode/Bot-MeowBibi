"""Internal stdin-only provider-key transfer into the synthetic AI database."""
import asyncio
import json
import os
from pathlib import Path
import sys

sys.path.insert(0, "/app")


async def seed():
    if (os.getenv("APP_ENV") != "staging" or os.getenv("DATABASE_URL") != "sqlite:////app/data/p3-synthetic.db"
            or not Path("/p3-api-private/SYNTHETIC_ONLY").is_file()):
        raise RuntimeError()
    raw = sys.stdin.buffer.read(2049)
    if len(raw) > 2048:
        raise RuntimeError()
    payload = json.loads(raw)
    if set(payload) != {"api_key"} or not isinstance(payload["api_key"], str) or not 20 <= len(payload["api_key"]) <= 500:
        raise RuntimeError()
    from database import AsyncSessionLocal, engine
    from models import Agent
    from core.encryption import encrypt_api_key
    async with AsyncSessionLocal() as db:
        agent = await db.get(Agent, os.environ["VYNX_ADMIN_READ_AGENT_ID"])
        if agent is None or agent.workspace_id != 1 or agent.api_key:
            raise RuntimeError()
        agent.api_key = encrypt_api_key(payload["api_key"])
        await db.commit()
    await engine.dispose()


try:
    asyncio.run(seed())
    print('{"configured":true,"model_calls":0}')
except Exception:
    print('{"configured":false,"error":"P3_KEY_TRANSFER_FAILED"}')
    raise SystemExit(1)
