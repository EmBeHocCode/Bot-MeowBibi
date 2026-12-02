"""Offline preparation tests only. No Docker, DB, cloud or model connections."""
import argparse
import hashlib
import json
import os
from pathlib import Path
import re
import secrets
import subprocess
import tempfile
import unittest
from unittest.mock import patch

import build_bundle as builder

HERE = Path(__file__).resolve().parent
RULES = json.loads((HERE / "allowlist.json").read_text(encoding="utf-8"))
PHP = None
BUNDLE = None


class PackagingTests(unittest.TestCase):
    def test_forbidden_paths(self):
        for name in ["config.php", ".env", "upload/avatars/x.png", "storage/customer.db",
                     "backend/controllers/admin/users.php", "tests/fixtures/meow-read/harness.php",
                     "frontend/public/assets/back-end/stolen.env", "vendor/test/secrets.php",
                     "../backend/services/db.php", "C:/private/key.php", "vendor/data.sql",
                     "vendor/google/apiclient-services/src/CloudResource.php", "vendor/foo/tests/bootstrap.php"]:
            with self.subTest(path=name):
                self.assertFalse(builder.admitted(name, RULES))

    def test_required_paths(self):
        for name in RULES["exact"]:
            self.assertTrue(builder.admitted(name, RULES), name)

    def test_runtime_source_paths(self):
        for name in ["backend/services/meow_ai.php", "vendor/autoload.php",
                     "vendor/google/apiclient-services/autoload.php", "vendor/composer/autoload_static.php",
                     "frontend/public/assets/js/meow-ai-admin.js"]:
            self.assertTrue(builder.admitted(name, RULES))

    def test_output_boundary(self):
        with patch.object(builder, "plan", return_value={"files": []}):
            with self.assertRaises(ValueError):
                builder.build(HERE, HERE.parent / "forbidden-output")

    def test_manifest_hashes(self):
        manifest = json.loads((BUNDLE / "manifest.json").read_text(encoding="utf-8"))
        self.assertEqual(manifest["head"], RULES["expected_head"])
        self.assertLessEqual(manifest["source_bytes"], RULES["max_source_bytes"])
        for entry in manifest["files"]:
            data = (BUNDLE / "site" / entry["path"]).read_bytes()
            self.assertEqual(hashlib.sha256(data).hexdigest(), entry["sha256"], entry["path"])
        self.assertEqual(sum(x["bytes"] for x in manifest["files"]), manifest["source_bytes"])
        for entry in manifest["overlays"]:
            self.assertEqual(hashlib.sha256((BUNDLE / entry["path"]).read_bytes()).hexdigest(), entry["sha256"])

    def test_no_customer_or_config_copy(self):
        manifest = json.loads((BUNDLE / "manifest.json").read_text(encoding="utf-8"))
        self.assertTrue(all(builder.admitted(x["path"], RULES) for x in manifest["files"]))
        self.assertNotIn("config.php", [x["path"] for x in manifest["files"]])
        self.assertEqual((BUNDLE / "site/config.php").read_bytes(), (HERE / "templates/config.php").read_bytes())

    def test_original_console_files_are_not_overlays(self):
        names = {x["path"] for x in json.loads((BUNDLE / "manifest.json").read_text())["files"]}
        for path in ["backend/bootstrap/init.php", "backend/services/db.php", "backend/services/meow_ai.php",
                     "frontend/pages/admin/meow-ai.php", "backend/controllers/admin/meow_ai.php"]:
            self.assertIn(path, names)


class TemplateTests(unittest.TestCase):
    def test_tls_is_literal_not_forwarded(self):
        config = (HERE / "nginx-locations.conf").read_text()
        self.assertIn("fastcgi_param HTTPS on;", config)
        self.assertNotIn("fastcgi_param HTTPS $http_", config)
        self.assertIn("fastcgi_pass unix:/run/p3-php/fpm.sock;", config)
        self.assertNotIn("fastcgi_pass 0.0.0.0", config)

    def test_no_external_assets_or_connects_allowed(self):
        config = (HERE / "nginx-locations.conf").read_text()
        self.assertIn("connect-src 'self'", config)
        self.assertIn("script-src 'self' 'unsafe-inline'", config)
        self.assertIn("frame-ancestors 'none'", config)

    def test_no_mutation_api_routes(self):
        config = (HERE / "templates/router.php").read_text()
        self.assertIn("['create','send']", config)
        self.assertNotIn("/api/sepay", config)
        self.assertNotIn("/model/admin/users", config)
        self.assertIn("PHP_SAPI !== 'fpm-fcgi'", config)

    def test_database_is_fixed_and_socket_only(self):
        for name in ["config.php", "read-factory.php"]:
            text = (HERE / "templates" / name).read_text()
            self.assertIn("p3_synthetic", text)
            self.assertIn("/run/p3-db/mysql.sock", text)
            self.assertNotIn("127.0.0.1", text)
        self.assertNotIn("define('password', '", (HERE / "templates/config.php").read_text())

    def test_memory_and_session_paths(self):
        text = (HERE / "php-staging.ini").read_text()
        self.assertIn("memory_limit=32M", text)
        self.assertIn("session.name=P3VYNXSESSID", text)
        self.assertIn("session.save_path=/p3-php-private/sessions", text)

    def test_schema_has_no_destructive_commands(self):
        sql = (HERE / "synthetic-schema.sql").read_text()
        self.assertIsNone(re.search(r"\b(DROP|TRUNCATE|DELETE|ALTER)\b", sql, re.I))
        self.assertIn("P3_SYNTHETIC_ONLY_NOT_CUSTOMER_DATA", sql)


class PhpTests(unittest.TestCase):
    def php(self, *args, env=None):
        result = subprocess.run([str(PHP), "-n", *args], capture_output=True, env=env, timeout=30)
        return result

    def test_new_php_syntax(self):
        for path in list((HERE / "templates").glob("*.php")) + [HERE / "generate_runtime.php", HERE / "verify_synthetic.php"]:
            result = self.php("-l", str(path))
            self.assertEqual(result.returncode, 0, result.stderr.decode(errors="replace"))

    def test_real_composer_autoload(self):
        path = (BUNDLE / "site/vendor/autoload.php").as_posix()
        result = self.php("-r", "require " + repr(path) + "; echo 'OK';")
        self.assertEqual(result.returncode, 0, result.stderr.decode(errors="replace"))
        self.assertEqual(result.stdout, b"OK")

    def test_production_guards_before_bootstrap(self):
        env = dict(os.environ, APP_ENV="production", P3_VYNX_ISOLATED="1")
        for name in ["config.php", "login.php", "router.php"]:
            result = self.php(str(HERE / "templates" / name), env=env)
            self.assertEqual(result.returncode, 0)
            self.assertNotIn(b"DATABASE", result.stdout + result.stderr)
        factory = self.php(str(HERE / "templates/read-factory.php"), env=env)
        self.assertNotEqual(factory.returncode, 0)
        self.assertNotIn(b"could not find driver", factory.stdout + factory.stderr)

    def test_synthetic_runtime_and_grants(self):
        runtime = HERE / "runtime"
        runtime.mkdir(exist_ok=True)
        with tempfile.TemporaryDirectory(prefix="offline-test-", dir=runtime) as temporary:
            destination = Path(temporary) / "generated"
            private = Path(temporary) / "synthetic-test-input.json"
            private.write_text(json.dumps({key: secrets.token_hex(32) for key in
                               ['app_password','read_password','db_root_password','login_password','chat_key','read_key']}))
            arguments = [str(HERE / "generate_runtime.php"), "--directory=" + str(destination), "--private-json=" + str(private)]
            result = self.php(*arguments)
            self.assertEqual(result.returncode, 0, result.stderr.decode(errors="replace"))
            values = [(destination / name).read_text().strip() for name in
                       ["p3_app_password", "p3_read_password", "p3_root_password", "MEOW_STAGING_CHAT_KEY", "MEOW_READ_S2S_KEY"]]
            self.assertEqual(len(set(values)), 5)
            self.assertTrue(all(re.fullmatch("[a-f0-9]{64}", value) for value in values))
            self.assertTrue(all(value.encode() not in result.stdout + result.stderr for value in values))
            sql = (destination / "00-p3-init.sql").read_text()
            self.assertIn("CREATE DATABASE IF NOT EXISTS p3_synthetic", sql)
            self.assertIn("ZERO tables", sql)
            grants = re.findall(r"GRANT SELECT ON p3_synthetic.`([a-z_]+)` TO 'p3_read'@'localhost';", sql)
            self.assertEqual(sorted(grants), sorted(["users", "auth_sessions", "vynx_ai_conversations", "tbl_invoices", "vps_checkout"]))
            self.assertIn("GRANT SELECT,INSERT,UPDATE,DELETE ON p3_synthetic.* TO 'p3_app'@'localhost';", sql)
            accounts = json.loads((destination / "fixture-accounts.json").read_text())
            self.assertEqual(len(accounts), 5)
            self.assertTrue(all(x["username"].startswith("p3_") for x in accounts))
            rerun = self.php(*arguments)
            self.assertNotEqual(rerun.returncode, 0)
            self.assertEqual((destination / "00-p3-init.sql").read_text(), sql)


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("--php", type=Path, required=True)
    parser.add_argument("--bundle", type=Path, required=True)
    args, other = parser.parse_known_args()
    PHP, BUNDLE = args.php.resolve(strict=True), args.bundle.resolve(strict=True)
    unittest.main(argv=[__file__, *other])
