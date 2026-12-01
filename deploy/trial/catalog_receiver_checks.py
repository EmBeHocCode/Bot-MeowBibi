"""Linux-only transport regression tests. All files/catalogs are synthetic."""
from copy import deepcopy
from datetime import datetime, timedelta, timezone
import json
import os
from pathlib import Path
import stat
import tempfile
import unittest

import catalog_receiver as receiver

SCHEMA = receiver.load_schema(Path(__file__).with_name("vynx_catalog.py"))
AGENT = "agt_000000000001"


def document():
    now = datetime.now(timezone.utc).replace(microsecond=0)
    return {"schema_version": 1, "source": "vynx_public_catalog_v1", "audience": "public",
            "purpose": "public_reference", "price_scope": "public_reference", "currency": "VND",
            "agent_id": AGENT, "workspace_id": 2, "revision": "fixture-v1",
            "observed_at": (now - timedelta(seconds=2)).isoformat(),
            "valid_until": (now + timedelta(seconds=200)).isoformat(),
            "plans": [{"product_kind": "vps", "plan_id": 1, "name": "Fixture VPS",
                       "provider_mode": "demo", "price_vnd": 100000, "billing_months": 1,
                       "availability": "unknown", "view_url": "https://vynxcloud.me/home?tab=vps",
                       "capacity": {"vcpu": 1, "ram_gb": 2, "disk_gb": 30}}]}


class ReceiverChecks(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory(prefix="catalog-transport-test-")
        self.directory = Path(self.temp.name)
        self.directory.chmod(0o750)
        self.target = self.directory / SCHEMA.CATALOG_FILENAME

    def tearDown(self):
        self.temp.cleanup()

    def accept(self, data):
        raw = data if isinstance(data, bytes) else json.dumps(data, ensure_ascii=False).encode()
        return receiver.receive(raw, self.directory, SCHEMA, AGENT, 2)

    def test_accepts_only_valid_public_snapshot_with_reader_group_mode(self):
        data = document()
        result = self.accept(data)
        self.assertTrue(result["accepted"])
        self.assertEqual(result["plans"], 1)
        self.assertEqual(json.loads(self.target.read_bytes()), data)
        self.assertEqual(stat.S_IMODE(self.target.stat().st_mode), 0o640)
        self.assertEqual(self.target.stat().st_gid, os.getegid())
        self.assertEqual(stat.S_IMODE((self.directory / ".catalog.lock").stat().st_mode), 0o600)
        self.assertTrue(SCHEMA.load_customer_catalog(str(self.target), AGENT, 2).available)
        self.assertNotIn("Fixture VPS", json.dumps(result))

    def test_invalid_envelope_never_overwrites_previous_snapshot(self):
        self.accept(document())
        before = self.target.read_bytes()
        for key, value in [("agent_id", "agt_000000000002"), ("workspace_id", 1),
                           ("workspace_id", True), ("purpose", "fixture"), ("audience", "admin"),
                           ("currency", "USD"), ("source", "visitor"), ("schema_version", True),
                           ("user_id", 7), ("api_key", "synthetic-private")]:
            with self.subTest(field=key, value=value):
                data = document()
                data[key] = value
                with self.assertRaises(ValueError):
                    self.accept(data)
                self.assertEqual(self.target.read_bytes(), before)

    def test_invalid_plan_fields_are_not_silently_filtered(self):
        for key, value in [("price_vnd", 0), ("price_vnd", True), ("price_vnd", "100000"),
                           ("provider_mode", "unknown"), ("name", "Hidden\u202ename"),
                           ("availability", "guaranteed"), ("view_url", "https://evil.invalid/"),
                           ("view_url", "https://vynxcloud.me/cpanel"), ("billing_months", "1"),
                           ("password", "synthetic-private")]:
            with self.subTest(field=key, value=value):
                data = document()
                data["plans"][0][key] = value
                with self.assertRaises(ValueError):
                    self.accept(data)
                self.assertFalse(self.target.exists())

    def test_stale_future_and_overlong_timestamps_rejected(self):
        self.accept(document())
        before = self.target.read_bytes()
        now = datetime.now(timezone.utc)
        for observed, until in [(now-timedelta(seconds=400), now-timedelta(seconds=100)),
                                (now+timedelta(seconds=1), now+timedelta(seconds=100)),
                                (now-timedelta(seconds=1), now+timedelta(seconds=301))]:
            data = document()
            data["observed_at"], data["valid_until"] = observed.isoformat(), until.isoformat()
            with self.assertRaises(ValueError):
                self.accept(data)
            self.assertEqual(self.target.read_bytes(), before)

    def test_bad_serialization_rejected_without_publishing(self):
        data = json.dumps(document()).encode()
        for raw in [b"", b"x" * (SCHEMA.MAX_BYTES+1), b"\xff", b"not json",
                    data.replace(b'"schema_version": 1', b'"schema_version": 1,"schema_version": 1'),
                    data.replace(b'100000', b'NaN'), data.replace(b'100000', b'Infinity')]:
            with self.assertRaises(ValueError):
                self.accept(raw)
            self.assertFalse(self.target.exists())

    def test_older_or_same_time_conflicting_snapshot_rejected(self):
        data = document()
        self.accept(data)
        before = self.target.read_bytes()
        older = deepcopy(data)
        older["observed_at"] = (datetime.fromisoformat(data["observed_at"]) - timedelta(seconds=1)).isoformat()
        changed = deepcopy(data)
        changed["revision"] = "changed-at-same-time"
        for bad in [older, changed]:
            with self.assertRaises(ValueError):
                self.accept(bad)
            self.assertEqual(self.target.read_bytes(), before)
        self.assertTrue(self.accept(data)["accepted"])

    def test_newer_snapshot_replaces_without_extending_source_expiry(self):
        data = document()
        self.accept(data)
        data["observed_at"] = (datetime.now(timezone.utc)-timedelta(seconds=1)).isoformat()
        data["revision"] = "fixture-v2"
        self.accept(data)
        self.assertEqual(json.loads(self.target.read_bytes())["valid_until"], data["valid_until"])
        self.assertEqual(stat.S_IMODE(self.target.stat().st_mode), 0o640)
        self.assertEqual(list(self.directory.glob(".incoming-*")), [])

    def test_unknown_bandwidth_and_demo_labels_preserved(self):
        data = document()
        data["plans"] = [{"product_kind": "hosting", "plan_id": 2, "name": "Gói thử nghiệm",
                          "provider_mode": "demo", "price_vnd": 25000, "billing_months": 1,
                          "availability": "unknown", "view_url": "https://vynxcloud.me/home?tab=hosting",
                          "capacity": {"disk_mb": 2048, "bandwidth_mb": None}}]
        self.accept(data)
        row = json.loads(self.target.read_bytes())["plans"][0]
        self.assertIsNone(row["capacity"]["bandwidth_mb"])
        self.assertEqual(row["provider_mode"], "demo")
        self.assertEqual(row["name"], "Gói thử nghiệm")

    def test_corrupt_previous_file_is_preserved_for_investigation(self):
        self.target.write_bytes(b"corrupt-previous")
        with self.assertRaises(ValueError):
            self.accept(document())
        self.assertEqual(self.target.read_bytes(), b"corrupt-previous")

    def test_symlink_and_special_files_rejected(self):
        outside = self.directory / "outside"
        outside.write_bytes(b"must-not-change")
        self.target.symlink_to(outside)
        with self.assertRaises(ValueError):
            self.accept(document())
        self.assertEqual(outside.read_bytes(), b"must-not-change")
        self.target.unlink()
        os.mkfifo(self.target)
        with self.assertRaises(ValueError):
            self.accept(document())

    def test_symlink_directory_and_lock_rejected(self):
        real = self.directory / "real"
        real.mkdir()
        link = self.directory / "linked"
        link.symlink_to(real, target_is_directory=True)
        with self.assertRaises(ValueError):
            receiver.receive(json.dumps(document()).encode(), link, SCHEMA, AGENT, 2)
        lock = self.directory / ".catalog.lock"
        lock.symlink_to(real)
        with self.assertRaises(OSError):
            self.accept(document())

    def test_concurrent_receive_is_rejected_not_interleaved(self):
        with receiver.exclusive(self.directory):
            with self.assertRaises(BlockingIOError):
                self.accept(document())
        self.assertFalse(self.target.exists())

    def test_misconfigured_directory_permissions_rejected_without_changing_snapshot(self):
        self.accept(document())
        before = self.target.read_bytes()
        for mode in (0o700, 0o755, 0o770, 0o777, 0o2750):
            with self.subTest(mode=oct(mode)):
                self.directory.chmod(mode)
                with self.assertRaises(ValueError):
                    self.accept(document())
                self.assertEqual(self.target.read_bytes(), before)
        self.directory.chmod(0o750)

    def test_staging_is_private_until_schema_and_binding_are_validated(self):
        real_loader = SCHEMA.load_customer_catalog

        def inspected_loader(filename, *args):
            staged = Path(filename)
            self.assertEqual(stat.S_IMODE(staged.parent.stat().st_mode), 0o700)
            self.assertEqual(stat.S_IMODE(staged.stat().st_mode), 0o600)
            self.assertFalse(self.target.exists())
            return real_loader(filename, *args)

        from unittest.mock import patch
        with patch.object(SCHEMA, "load_customer_catalog", side_effect=inspected_loader) as loader:
            self.accept(document())
        loader.assert_called_once()

    @unittest.skipUnless(os.geteuid() == 0, "Cross-UID fixture requires isolated Linux root")
    def test_actual_worker_reads_but_cannot_write_after_each_atomic_publication(self):
        self.directory.chmod(0o755)
        data_dir = self.directory / "public-only-fixture"
        data_dir.mkdir(mode=0o750)
        os.chown(data_dir, 1000, 999)
        target = data_dir / SCHEMA.CATALOG_FILENAME

        def as_user(uid, gid, operation):
            read_fd, write_fd = os.pipe()
            pid = os.fork()
            if pid == 0:
                os.close(read_fd)
                try:
                    os.setgroups([])
                    os.setgid(gid)
                    os.setuid(uid)
                    result = operation()
                    payload = {"ok": True, "result": result}
                except BaseException as error:
                    payload = {"ok": False, "error": type(error).__name__}
                os.write(write_fd, json.dumps(payload).encode())
                os.close(write_fd)
                os._exit(0)
            os.close(write_fd)
            try:
                raw = os.read(read_fd, 8192)
            finally:
                os.close(read_fd)
                _, status = os.waitpid(pid, 0)
            self.assertEqual(status, 0)
            result = json.loads(raw)
            self.assertTrue(result["ok"], result.get("error"))
            return result["result"]

        def read_only_worker():
            loaded = SCHEMA.load_customer_catalog(str(target), AGENT, 2)
            for path in (target, data_dir / "worker-must-not-create"):
                try:
                    fd = os.open(path, os.O_WRONLY | os.O_CREAT, 0o600)
                except PermissionError:
                    continue
                os.close(fd)
                raise AssertionError("Worker unexpectedly has catalog write access")
            return loaded.snapshot.revision if loaded.available else None

        def unrelated_reader():
            try:
                target.read_bytes()
            except PermissionError:
                return True
            raise AssertionError("Unrelated UID can read the catalog")

        data = document()
        # Initial publication and two automatic-style replacements need identical
        # access; a chmod applied once to the old inode cannot satisfy this test.
        for index in range(3):
            data["revision"] = "fixture-replacement-" + str(index)
            data["observed_at"] = (datetime.now(timezone.utc) - timedelta(seconds=2-index/2)).isoformat()
            raw = json.dumps(data).encode()
            result = as_user(1000, 999, lambda: receiver.receive(raw, data_dir, SCHEMA, AGENT, 2))
            self.assertTrue(result["accepted"])
            self.assertEqual((target.stat().st_uid, target.stat().st_gid), (1000, 999))
            self.assertEqual(stat.S_IMODE(target.stat().st_mode), 0o640)
            self.assertEqual(as_user(999, 999, read_only_worker), data["revision"])
            self.assertTrue(as_user(1001, 1001, unrelated_reader))
            self.assertEqual(list(data_dir.glob(".incoming-*")), [])


if __name__ == "__main__":
    unittest.main(verbosity=2)
