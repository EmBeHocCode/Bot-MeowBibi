"""Build a new immutable, default-model-OFF private worker package from pinned sources."""
import argparse
import hashlib
import json
import re
from pathlib import Path

BASE_PIN = "3a233af5c0cd4ba6e747da2f35bbc7d5be81ab2d62006ab82f05afd73d88542d"
ADAPTER_PIN = "730adef34e0e6a55a54782b4fa2ac0c1adf605e23452f97ad8d75ab5026971d5"


def sha(data):
    return hashlib.sha256(data).hexdigest()


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--tag", default="b1")
    parser.add_argument("--models-on", action="store_true", help="Build an opt-in manifest; does not activate a worker")
    args = parser.parse_args()
    if not re.fullmatch(r"[a-z0-9-]{1,24}", args.tag):
        raise SystemExit("Bounded new package tag required")
    own = Path(__file__).resolve().parent
    provenance = json.loads((own / "source-provenance.json").read_bytes())
    if provenance["baselineManifestSha256"] != BASE_PIN or provenance["adapterManifestSha256"] != ADAPTER_PIN:
        raise SystemExit("Frozen source provenance changed")
    for relative, digest in provenance["dependencyFiles"].items():
        if sha((own / relative).read_bytes()) != digest:
            raise SystemExit("Canonical dependency changed")
    core = ["worker.php", "cycle.php", "orchestrator.php", "policy.php", "provider.php", "transport.php",
            "minimizer.php", "knowledge.php", "context-contract.php"]
    files = {name: (own / name).read_bytes() for name in core}
    for name in ["baseline/identity.php", "baseline/policy.php", "scanner.php", "state.php", "metadata-parser.php"]:
        files[name] = (own / name).read_bytes()
    for name in ["ticket_auto.php", "ticket_business_context.php", "ticket_workflow_business.php", "ticket_console_reply.php"]:
        files["lib/" + name] = (own / "lib" / name).read_bytes()
    for name in ["admin_permissions.php", "notifications.php"]:
        files["lib/" + name] = (own / "lib" / name).read_bytes()
    production = provenance["productionFiles"]
    destination = own / "artifacts" / ("runtime-" + args.tag)
    destination.mkdir(parents=True, exist_ok=False)
    for relative, data in files.items():
        target = destination / relative
        target.parent.mkdir(parents=True, exist_ok=True)
        with target.open("xb") as output:
            output.write(data)
    manifest = {"schemaVersion": 1, "scope": "ticket_deep_all_new", "modelsEnabled": args.models_on,
                "privateFiles": {name: sha(data) for name, data in files.items()}, "productionFiles": production,
                "adapterManifestSha256": ADAPTER_PIN, "baselineManifestSha256": BASE_PIN}
    manifest_bytes = (json.dumps(manifest, ensure_ascii=False, indent=2) + "\n").encode("utf-8")
    (destination / "manifest.json").write_bytes(manifest_bytes)
    tests = {}
    for name in ["tests.php", "test-cycle.php", "test-transport.php", "test-reference.php"]:
        tests[name] = (own / name).read_bytes()
    adapter = own / "tests" / "fixtures" / "adapter"
    for path in adapter.rglob("*"):
        if path.is_file():
            tests["tests/adapter/" + path.relative_to(adapter).as_posix()] = path.read_bytes()
    for name in ["basjoo_trial.php", "basjoo_navigation.json"]:
        tests["tests/support/" + name] = (own / "tests" / "fixtures" / "support" / name).read_bytes()
    for relative, data in tests.items():
        target = destination / relative
        target.parent.mkdir(parents=True, exist_ok=True)
        with target.open("xb") as output:
            output.write(data)
    package = {"manifestSha256": sha(manifest_bytes), "modelsEnabled": args.models_on,
               "testFiles": {name: sha(data) for name, data in tests.items()},
               "liveAcceptance": "NOT_RUN", "productionPrerequisitesRequireFreshAttestation": True,
               "providerAttemptsUsed": 0}
    (destination / "package.json").write_text(json.dumps(package, indent=2) + "\n", encoding="utf-8")
    print(json.dumps({"status": "BUILT_MODELS_ON_NOT_ACTIVATED" if args.models_on else "BUILT_MODELS_OFF", "manifestSha256": sha(manifest_bytes),
                      "privateFiles": len(files), "productionPins": len(production), "path": str(destination)}))


if __name__ == "__main__":
    main()
