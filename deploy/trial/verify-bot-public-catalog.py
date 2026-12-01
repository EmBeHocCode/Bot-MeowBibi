"""Cross-language contract check: stdin MUST be the synthetic PHP fixture."""
from copy import deepcopy
from datetime import datetime, timedelta, timezone
import importlib.util
import json
from pathlib import Path
import sys
from tempfile import TemporaryDirectory


def main():
    source = Path(__file__).resolve().parents[2] / "backend/services/vynx_catalog.py"
    # Import the pure schema directly, not services/__init__ or application config.
    spec = importlib.util.spec_from_file_location("isolated_catalog_contract", source)
    module = importlib.util.module_from_spec(spec)
    sys.modules[spec.name] = module
    spec.loader.exec_module(module)
    raw = sys.stdin.buffer.read(module.MAX_BYTES + 1)
    assert len(raw) <= module.MAX_BYTES
    fixture = json.loads(raw.decode("utf-8"))
    assert fixture["purpose"] == "fixture"
    assert fixture["agent_id"] == "agt_000000000001" and fixture["workspace_id"] == 1
    assert len(fixture["plans"]) == 2
    assert all(plan["name"].startswith("Fixture ") for plan in fixture["plans"])
    assert "SYNTHETIC_PRIVATE" not in raw.decode("utf-8")
    module.PublicCatalog.model_validate(fixture)
    checks = 1
    with TemporaryDirectory(prefix="php-basjoo-catalog-fixture-") as directory:
        filename = Path(directory) / module.CATALOG_FILENAME

        def load(data, agent="agt_000000000001", workspace=1, now=None):
            filename.write_text(json.dumps(data, ensure_ascii=False), encoding="utf-8")
            return module.load_customer_catalog(str(filename), agent, workspace, now)

        assert not load(fixture).available
        checks += 1
        # Test the production envelope ONLY inside this synthetic temporary directory.
        document = deepcopy(fixture)
        document["purpose"] = "public_reference"
        catalog = load(document)
        assert catalog.available and catalog.is_current()
        assert catalog.snapshot.plans[0].price_vnd == 110000
        assert catalog.snapshot.plans[1].price_vnd == 25001
        assert catalog.snapshot.plans[0].capacity.ram_gb == 2
        assert catalog.snapshot.plans[1].capacity.disk_mb == 2048
        assert catalog.snapshot.plans[1].capacity.bandwidth_mb is None
        assert "TOTAL reference price" in catalog.prompt_block()
        assert "SYNTHETIC_PRIVATE" not in catalog.prompt_block()
        checks += 1
        assert not load(document, agent="agt_000000000002").available
        assert not load(document, workspace=2).available
        checks += 2
        assert not load(document, now=datetime.now(timezone.utc) + timedelta(seconds=301)).available
        checks += 1
        for key, value in [("audience", "admin"), ("currency", "USD"), ("user_id", 3),
                           ("password", "synthetic"), ("source", "visitor"), ("schema_version", True)]:
            bad = deepcopy(document)
            bad[key] = value
            assert not load(bad).available
            checks += 1
        for key, value in [("price_vnd", 0), ("price_vnd", True), ("provider_mode", "unknown"),
                           ("view_url", "https://vynxcloud.me/cpanel"), ("billing_months", "1"),
                           ("private_field", "synthetic"), ("name", "Hidden\u202elabel")]:
            bad = deepcopy(document)
            bad["plans"][0][key] = value
            assert not load(bad).available
            checks += 1
    print(f"PASS: {checks} PHP-to-Basjoo contract checks; synthetic data only, no application bootstrap.")


if __name__ == "__main__":
    main()
