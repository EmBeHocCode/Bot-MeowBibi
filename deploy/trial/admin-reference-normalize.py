"""Normalize reviewed Vynx reference identifiers; never add facts or permission."""
import argparse
import json
from pathlib import Path
import sys

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT / "backend"))
from services.vynx_admin_contracts import strict_json
from services.vynx_admin_knowledge import AdminKnowledgeBundle, MAX_BYTES, PERMISSIONS, bundle_bytes, content_digest


def normalize(source: bytes) -> tuple[AdminKnowledgeBundle, list[dict]]:
    if len(source) > MAX_BYTES:
        raise ValueError("REFERENCE_TOO_LARGE")
    raw = strict_json(source)
    accepted, quarantined = [], []
    for record in raw["records"]:
        required = {p for p in record["requiredPermissions"]}
        required.update(p for step in record["procedures"] for p in step["requiredPermissions"])
        if not required <= PERMISSIONS:
            quarantined.append({"id": record["id"], "reason": "UNKNOWN_PERMISSION_REQUIRES_SOURCE_REVIEW"})
            continue
        record["id"] = record["id"].replace(".", "-")
        for procedure in record["procedures"]:
            procedure["id"] = procedure["id"].replace(".", "-")
        accepted.append(record)
    raw["records"] = accepted
    # Pydantic detects normalization collisions/extra fields/unsafe source paths.
    return AdminKnowledgeBundle.model_validate(raw), quarantined


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--input", type=Path, required=True)
    parser.add_argument("--output", type=Path, required=True)
    args = parser.parse_args()
    try:
        if args.input.is_symlink() or not args.input.is_file() or args.input.stat().st_size > MAX_BYTES:
            raise ValueError("Invalid input")
        bundle, quarantined = normalize(args.input.read_bytes())
        args.output.parent.mkdir(parents=True, exist_ok=True)
        with args.output.open("xb") as handle:
            handle.write(bundle_bytes(bundle))
        print(json.dumps({"records": len(bundle.records), "skills": sum(1 + len(r.procedures) for r in bundle.records),
            "contentDigest": content_digest(bundle), "audience": bundle.audience,
            "quarantined": quarantined, "executionEnabled": False, "runtimeActivated": False}))
    except Exception:
        print(json.dumps({"ok": False, "code": "ADMIN_REFERENCE_NORMALIZATION_REJECTED"}))
        raise SystemExit(1)
