"""Run the bounded support suite on a source-only scratch copy, never live data."""
import base64
import argparse
import os
from pathlib import Path
import shutil
import socket
import sys
import tempfile


DEFAULT_TESTS = [
    "tests/test_vynx_catalog.py",
    "tests/test_vynx_catalog_chat.py",
    "tests/test_quick_support.py",
    "tests/test_quick_support_chat.py",
    "tests/test_reply_guidance_prompt.py",
    "tests/test_vynx_navigation.py",
    "tests/test_vynx_navigation_chat.py",
]


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--vynx-fixture-root", type=Path)
    parser.add_argument("--php-binary", type=Path)
    parser.add_argument("tests", nargs="*")
    options = parser.parse_args()
    source = Path(__file__).resolve().parents[2] / "backend"
    scratch = Path(tempfile.mkdtemp(prefix="basjoo-support-offline-"))
    backend = scratch / "backend"
    backend.mkdir()
    allowed_dirs = {"api", "core", "services", "middleware", "i18n", "tests", "utils"}
    allowed_suffixes = {".py", ".json", ".po", ".mo", ".ini"}

    def source_only(directory, names):
        ignored = []
        for name in names:
            item = Path(directory) / name
            if item.is_symlink() or name.startswith(".") or name == "__pycache__":
                ignored.append(name)
            elif item.is_file() and item.suffix not in allowed_suffixes:
                ignored.append(name)
        return ignored

    for item in source.iterdir():
        if item.is_symlink():
            continue
        if item.is_file() and (item.suffix == ".py" or item.name == "pytest.ini"):
            shutil.copy2(item, backend / item.name)
        elif item.is_dir() and item.name in allowed_dirs:
            shutil.copytree(item, backend / item.name, ignore=source_only)

    compiler = source / "scripts" / "compile_mo.py"
    if compiler.is_file() and not compiler.is_symlink():
        (backend / "scripts").mkdir()
        shutil.copy2(compiler, backend / "scripts" / compiler.name)

    php_fixture_env = {}
    if options.vynx_fixture_root is not None:
        if options.php_binary is None or not options.php_binary.is_file():
            raise SystemExit("Explicit PHP CLI binary required for optional Vynx fixtures")
        root = options.vynx_fixture_root.resolve(strict=True)
        fixture_root = scratch / "vynx-source-only"
        # Fixed pure-service/CLI allowlist: no bootstrap, config, provider code,
        # .env, uploads, customer DB, or runtime directories are ever copied.
        files = [f"backend/services/{name}.php" for name in (
            "admin_permissions", "meow_read_http", "meow_read_gateway", "meow_read_facade",
            "meow_readonly", "sales_report", "meow_staging_chat", "meow_read_telemetry",
            "support_ai", "meow_ai", "ai_private_memory", "ai_account", "auth_security",
            "profile", "auth_navigation", "basjoo_trial",
        )] + ["tests/fixtures/meow-read/harness.php", "tests/fixtures/meow-read/chat-handler.php"]
        for relative in files:
            source_file = root / relative
            if source_file.is_symlink() or not source_file.resolve(strict=True).is_relative_to(root):
                raise SystemExit("Fixture source must stay in the explicit source root")
            destination = fixture_root / relative
            destination.parent.mkdir(parents=True, exist_ok=True)
            shutil.copy2(source_file, destination)
        php_fixture_env = {
            "VYNX_PHP_FIXTURE_ROOT": str(fixture_root),
            "VYNX_PHP_BINARY": str(options.php_binary.resolve(strict=True)),
        }

    tests = options.tests or DEFAULT_TESTS
    for test in tests:
        target = (backend / test).resolve()
        if not target.is_relative_to(backend / "tests") or not target.is_file():
            raise SystemExit("Only explicit existing test files in the scratch copy are allowed")

    # Keep OS plumbing, not inherited model credentials or runtime settings.
    keep = {key: value for key, value in os.environ.items() if key.upper() in {
        "PATH", "SYSTEMROOT", "WINDIR", "TEMP", "TMP", "COMSPEC", "USERPROFILE",
        "LOCALAPPDATA", "APPDATA", "PROGRAMFILES", "PROGRAMFILES(X86)",
    }}
    os.environ.clear()
    os.environ.update(keep)
    os.environ.update({
        "BASJOO_TEST_MODE": "1", "PYTEST_DISABLE_PLUGIN_AUTOLOAD": "1",
        "SECRET_KEY": "offline-support-synthetic-secret-not-for-deployment",
        "ENCRYPTION_KEY": base64.urlsafe_b64encode(b"0" * 32).decode(),
        "DEFAULT_AGENT_ID": "agt_000000000001",
        "AGENT_ID_FILE": str(scratch / "synthetic.agent"),
        "SECRET_KEY_FILE": str(scratch / "synthetic.secret"),
        "ENCRYPTION_KEY_FILE": str(scratch / "synthetic.encryption"),
        "DATABASE_URL": "sqlite:///" + (scratch / "bootstrap.db").as_posix(),
        "REDIS_URL": "redis://127.0.0.1:1/0",
        "QDRANT_URL": "http://127.0.0.1:1",
        "CHAT_ATTACHMENTS_ROOT": str(scratch / "attachments"),
        "PYTHONIOENCODING": "utf-8",
    })
    os.environ.update(php_fixture_env)

    original_connect = socket.socket.connect
    original_getaddrinfo = socket.getaddrinfo
    original_gethostbyname = socket.gethostbyname

    def connect(sock, address):
        # Windows asyncio uses ephemeral loopback socket pairs internally.
        if isinstance(address, tuple) and address[0] in {"127.0.0.1", "::1"} and address[1] >= 49152:
            return original_connect(sock, address)
        raise OSError("OFFLINE_SUPPORT_NETWORK_BLOCKED")

    def getaddrinfo(host, *args, **kwargs):
        if host not in {"127.0.0.1", "::1", "localhost", None}:
            raise OSError("OFFLINE_SUPPORT_DNS_BLOCKED")
        return original_getaddrinfo(host, *args, **kwargs)

    def gethostbyname(host):
        if host not in {"127.0.0.1", "localhost"}:
            raise OSError("OFFLINE_SUPPORT_DNS_BLOCKED")
        return original_gethostbyname(host)

    socket.socket.connect = connect
    socket.getaddrinfo = getaddrinfo
    socket.gethostbyname = gethostbyname
    sys.path.insert(0, str(backend))
    os.chdir(backend)
    # Exercise Qdrant's real local implementation, not a shared live daemon.
    # Services normally create separate HTTP clients for the same server; all
    # of them must see the same isolated in-memory collections in this run.
    from qdrant_client import AsyncQdrantClient
    from services import qdrant_service
    local_qdrant = AsyncQdrantClient(location=":memory:")
    qdrant_service.AsyncQdrantClient = lambda **kwargs: local_qdrant
    import pytest
    print("Scratch source and synthetic test data:", scratch, flush=True)
    print("Qdrant: isolated in-memory implementation; external services blocked", flush=True)
    return pytest.main(["-q", "-p", "pytest_asyncio.plugin", "-p", "no:cacheprovider",
                        "--basetemp", str(scratch / "pytest-temp"), *tests])


if __name__ == "__main__":
    raise SystemExit(main())
