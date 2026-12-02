"""Temporary fixture-only CLI tests; no runtime files or network access."""
import importlib.util
import json
from pathlib import Path
import tempfile
import unittest
from datetime import datetime, timedelta, timezone
import hashlib

HERE = Path(__file__).resolve().parent
spec = importlib.util.spec_from_file_location("admin_reference_refresh", HERE / "admin-reference-refresh.py")
module = importlib.util.module_from_spec(spec)
spec.loader.exec_module(module)

NOW = datetime(2026, 12, 2, 14, tzinfo=timezone.utc)


class SourceRefreshTests(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory(prefix="admin-knowledge-fixture-")
        self.root = Path(self.temp.name)
        self.source = self.root / "source"
        self.source.mkdir()
        self.store = self.root / "private"
        self.store.mkdir(mode=0o700)
        file = self.source / "backend/services/admin_permissions.php"
        file.parent.mkdir(parents=True)
        file.write_text("<?php // synthetic fixture, no app code\n", encoding="utf-8")
        self.file = file
        self.data = {
            "schemaVersion": 1, "audience": "admin", "origin": "https://vynxcloud.me", "publisherRevision": "a" * 40,
            "observedAt": (NOW - timedelta(hours=1)).isoformat(), "expiresAt": (NOW + timedelta(hours=1)).isoformat(),
            "records": [{"id": "users", "title": "Tài khoản", "summary": "Xem danh sách tài khoản theo quyền.",
                "viewPath": "/cpanel/users/list", "requiredPermissions": ["users.view"], "procedures": [],
                "sourceFiles": [{"path": "backend/services/admin_permissions.php", "sha256": hashlib.sha256(file.read_bytes()).hexdigest()}],
                "sourceStatus": "source_verified", "dataScope": "guidance_only", "autoRefresh": False}],
        }
        self.bundle = self.root / "bundle.json"
        self.save()

    def save(self):
        self.bundle.write_text(json.dumps(self.data, ensure_ascii=False), encoding="utf-8")

    def tearDown(self):
        self.temp.cleanup()

    def test_source_verification_cannot_silently_approve_initial_bundle(self):
        result = module.refresh(self.bundle, self.source, self.store, now=NOW)
        self.assertEqual(result["status"], "pending_review")
        self.assertEqual(result["sourceFilesVerified"], 1)
        self.assertEqual(result["networkCalls"], 0)
        self.assertFalse((self.store / "active.json").exists())

    def test_source_change_or_missing_file_does_not_extend_lifetime(self):
        self.file.write_text("<?php // changed", encoding="utf-8")
        with self.assertRaisesRegex(ValueError, "SOURCE_CHANGED"):
            module.refresh(self.bundle, self.source, self.store, now=NOW)
        self.assertEqual(list(self.store.iterdir()), [])
        self.file.unlink()
        with self.assertRaisesRegex(ValueError, "SOURCE_BOUNDARY"):
            module.refresh(self.bundle, self.source, self.store, now=NOW)

    def test_operator_approval_then_identical_refresh(self):
        bundle = module.AdminKnowledgeBundle.model_validate(self.data)
        result = module.refresh(self.bundle, self.source, self.store,
            approved_digest=module.content_digest(bundle), now=NOW)
        self.assertEqual(result["status"], "active")
        result = module.refresh(self.bundle, self.source, self.store, now=NOW + timedelta(hours=1))
        self.assertEqual(result["status"], "active")
        self.assertEqual(result["providerCalls"], 0)

    def test_changed_reference_requires_review_even_when_source_unchanged(self):
        digest = module.content_digest(module.AdminKnowledgeBundle.model_validate(self.data))
        module.refresh(self.bundle, self.source, self.store, approved_digest=digest, now=NOW)
        active = (self.store / "active.json").read_bytes()
        self.data["records"][0]["summary"] = "Một mô tả mới chưa được rà soát."
        self.save()
        result = module.refresh(self.bundle, self.source, self.store, now=NOW + timedelta(hours=1))
        self.assertEqual(result["status"], "pending_review")
        self.assertEqual((self.store / "active.json").read_bytes(), active)

    def test_unsafe_bundle_cannot_read_outside_source(self):
        self.data["records"][0]["sourceFiles"][0]["path"] = "../private/key.json"
        self.save()
        with self.assertRaises(ValueError):
            module.refresh(self.bundle, self.source, self.store, now=NOW)
        self.assertEqual(list(self.store.iterdir()), [])

    def test_unapproved_digest_does_not_activate(self):
        with self.assertRaises(ValueError):
            module.refresh(self.bundle, self.source, self.store, approved_digest="0" * 64, now=NOW)
        self.assertFalse((self.store / "active.json").exists())


if __name__ == "__main__":
    unittest.main()
