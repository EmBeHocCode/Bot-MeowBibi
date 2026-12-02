"""Source-reference acceptance, synthetic principals only; no web/DB/model calls."""
import argparse
from datetime import timedelta
import json
from pathlib import Path
import sys

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT / "backend"))
from services.vynx_admin_knowledge import (
    AdminKnowledgeBundle, PERMISSIONS, ReferenceError, VerifiedAdminAccess, instant,
    render_admin_guidance, retrieve_admin_guidance, visible_skills,
)
from services.vynx_admin_contracts import strict_json


def check_bundle(file):
    if file.is_symlink() or not file.is_file() or file.stat().st_size > 1024 * 1024:
        raise ValueError("REFERENCE_REJECTED")
    bundle = AdminKnowledgeBundle.model_validate(strict_json(file.read_bytes()))
    now = instant(bundle.observedAt) + timedelta(seconds=1)
    all_permissions = frozenset(PERMISSIONS)
    actor = VerifiedAdminAccess(9001, all_permissions, now + timedelta(seconds=30))
    full = visible_skills(bundle, actor, now=now)
    cases = []
    for record in bundle.records:
        result = retrieve_admin_guidance(bundle, actor, record.title, now=now, limit=8)
        assert any(skill.id == record.id for skill in result), "REFERENCE_TITLE_RETRIEVAL"
        cases.append({"record": record.id, "case": "authorized_title", "passed": True})
        for permission in record.requiredPermissions:
            denied = VerifiedAdminAccess(9001, all_permissions - {permission}, now + timedelta(seconds=30))
            try:
                visible = visible_skills(bundle, denied, now=now)
            except ReferenceError:
                visible = []
            assert not any(s.id == record.id or s.id.startswith(record.id + ":") for s in visible), "REFERENCE_PERMISSION_LEAK"
        cases.append({"record": record.id, "case": "every_permission_required", "passed": True})
        skills = [skill for skill in full if skill.id == record.id or skill.id.startswith(record.id + ":")]
        assert all(s.execution == "guidance_only" and s.url == bundle.origin + record.viewPath for s in skills), "REFERENCE_SKILL_AUTHORITY"
        output = render_admin_guidance(skills)
        assert "Chat" not in output or "thực hiện" in output  # Presentation only, never an execution receipt.
        assert "chưa nghiệm thu" in output, "SOURCE_ONLY_MUST_NOT_CLAIM_RUNTIME_ACCEPTANCE"
        cases.append({"record": record.id, "case": "guidance_only_correct_destination", "passed": True})
    for audience in ["public", "customer", "guest"]:
        try:
            visible_skills(bundle, VerifiedAdminAccess(9001, all_permissions, now + timedelta(seconds=30), audience), now=now)
        except ReferenceError:
            pass
        else:
            raise ValueError("PUBLIC_REFERENCE_EXPOSURE")
        cases.append({"case": audience + "_denied", "passed": True})
    return {"passed": len(cases), "failed": 0, "records": len(bundle.records), "guidanceSkills": len(full),
        "scope": "source_reference_with_synthetic_principals_not_production_authorization",
        "modelCalls": 0, "databaseQueries": 0, "runtimeWrites": False, "cases": cases}


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--bundle", type=Path, required=True)
    parser.add_argument("--evidence", type=Path)
    args = parser.parse_args()
    try:
        report = check_bundle(args.bundle)
        if args.evidence:
            args.evidence.parent.mkdir(parents=True, exist_ok=True)
            with args.evidence.open("x", encoding="utf-8") as handle:
                json.dump(report, handle, ensure_ascii=False, indent=2)
        print(json.dumps({key: value for key, value in report.items() if key != "cases"}))
    except Exception as error:
        print(json.dumps({"ok": False, "type": type(error).__name__, "code": "ADMIN_REFERENCE_ACCEPTANCE_FAILED"}))
        raise SystemExit(1)
