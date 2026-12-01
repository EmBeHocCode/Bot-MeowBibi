"""Synthetic catalog data only. Never export or mount this as a shop catalog."""
from datetime import datetime, timedelta, timezone

AGENT = "agt_123456789abc"


def catalog_document(now=None, *, agent_id=AGENT, workspace_id=1):
    now = now or datetime.now(timezone.utc)
    return {
        "schema_version": 1, "source": "vynx_public_catalog_v1", "audience": "public",
        "purpose": "public_reference", "price_scope": "public_reference", "currency": "VND",
        "agent_id": agent_id, "workspace_id": workspace_id, "revision": "synthetic-only-not-shop-data",
        "observed_at": now.isoformat(), "valid_until": (now + timedelta(seconds=240)).isoformat(),
        "plans": [
            {"product_kind": "vps", "plan_id": 101, "name": "Synthetic VPS",
             "provider_mode": "demo", "price_vnd": 120000, "billing_months": 1,
             "availability": "unknown", "view_url": "https://vynxcloud.me/home?tab=vps",
             "capacity": {"vcpu": 1, "ram_gb": 2, "disk_gb": 20}},
            {"product_kind": "hosting", "plan_id": 201, "name": "Synthetic Hosting",
             "provider_mode": "demo", "price_vnd": 60000, "billing_months": 1,
             "availability": "available", "view_url": "https://vynxcloud.me/home?tab=hosting",
             "capacity": {"disk_mb": 2048, "bandwidth_mb": None}},
        ],
    }
