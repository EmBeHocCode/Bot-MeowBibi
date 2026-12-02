"""Daily source-verified reference refresh. No crawler, SQL, model or service calls.

Only operator-owned inputs/stores are allowed in an eventual timer. Running this
script does not install a timer or activate changed content without approval.
"""
import argparse
from datetime import datetime, timedelta, timezone
import hashlib
import json
from pathlib import Path
import sys

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT / "backend"))

from services.vynx_admin_contracts import strict_json
from services.vynx_admin_knowledge import AdminKnowledgeBundle, MAX_BYTES, content_digest
from services.vynx_admin_learning import (
    activate_reference, refresh_identical_approved_reference, revoke_active_reference,
    stage_reference_refresh,
)


def verify_source_observation(bundle, source_root):
    source_root = Path(source_root)
    if not source_root.is_dir() or any(p.is_symlink() for p in [source_root, *source_root.parents]):
        raise ValueError("SOURCE_ROOT_REJECTED")
    checked = {}
    for record in bundle.records:
        for source in record.sourceFiles:
            file = source_root / source.path
            if (not file.resolve().is_relative_to(source_root.resolve()) or not file.is_file()
                    or any(p.is_symlink() for p in [file, *file.parents]) or file.stat().st_size > 2 * MAX_BYTES):
                raise ValueError("SOURCE_BOUNDARY_REJECTED")
            digest = hashlib.sha256(file.read_bytes()).hexdigest()
            if digest != source.sha256:
                raise ValueError("SOURCE_CHANGED_REVIEW_REQUIRED")
            checked[source.path] = digest
    return checked


def refresh(bundle_file, source_root, store, *, approved_digest=None, now=None):
    file = Path(bundle_file)
    if file.is_symlink() or not file.is_file() or file.stat().st_size > MAX_BYTES:
        raise ValueError("INPUT_BUNDLE_REJECTED")
    bundle = AdminKnowledgeBundle.model_validate(strict_json(file.read_bytes()))
    # NEVER invent source freshness on a missing/mismatched source. Validate ALL
    # source hashes before updating observation timestamps or staging any version.
    sources = verify_source_observation(bundle, source_root)
    now = now or datetime.now(timezone.utc)
    observation = bundle.model_copy(update={"observedAt": now.isoformat(), "expiresAt": (now + timedelta(hours=30)).isoformat()})
    if approved_digest is None:
        result = refresh_identical_approved_reference(observation, store, now=now)
    else:
        result = stage_reference_refresh(observation, store, now=now)
        result = activate_reference(store, result["version"], approved_content_digest=approved_digest, now=now)
    return {**result, "sourceFilesVerified": len(sources), "networkCalls": 0,
        "databaseQueries": 0, "providerCalls": 0, "timerInstalled": False}


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--bundle", type=Path, required=True)
    parser.add_argument("--source-root", type=Path, required=True)
    parser.add_argument("--store", type=Path, required=True)
    parser.add_argument("--approve-content-digest")
    args = parser.parse_args()
    try:
        print(json.dumps(refresh(args.bundle, args.source_root, args.store,
            approved_digest=args.approve_content_digest), ensure_ascii=False))
    except Exception as error:
        safe = {"SOURCE_ROOT_REJECTED", "SOURCE_BOUNDARY_REJECTED", "SOURCE_CHANGED_REVIEW_REQUIRED", "INPUT_BUNDLE_REJECTED"}
        code = str(error) if str(error) in safe else "ADMIN_REFRESH_STOPPED"
        print(json.dumps({"ok": False, "code": code, "providerCalls": 0, "timerInstalled": False}))
        return 1
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
