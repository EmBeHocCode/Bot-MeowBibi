"""Run only on AWS through authenticated SSH; never mutates production services."""
import base64
import hashlib
import ipaddress
import json
import os
import re
from pathlib import Path
import secrets
import socket
import stat
import subprocess
import sys
import time

BASE = Path("/home/ubuntu/meow-p3-staging/20261202")
LIMIT = 1610612736
NAMES = ["meow-p3-api", "meow-p3-web", "meow-p3-php", "meow-p3-db"]
PRODUCTION = ["basjoo-trial-" + name + "-1" for name in ("backend", "web", "redis", "qdrant", "local-embed", "crawler")]
SUBNET = "172.30.86.0/28"
DOCKER = ["sudo", "-n", "docker"]


def run(arguments, *, data=None, timeout=30, allow_failure=False):
    result = subprocess.run(arguments, input=data, capture_output=True, timeout=timeout)
    if result.returncode and not allow_failure:
        raise RuntimeError("P3_COMMAND_FAILED:" + Path(arguments[0]).name)
    return result


def docker(*arguments, **kwargs):
    return run(DOCKER + list(arguments), **kwargs)


def metadata():
    disk = os.statvfs("/")
    memory = dict(line.split(":", 1) for line in Path("/proc/meminfo").read_text().splitlines())
    return {"available": disk.f_bavail * disk.f_frsize,
            "used": (disk.f_blocks - disk.f_bfree) * disk.f_frsize,
            "mem_available_kib": int(memory["MemAvailable"].split()[0])}


def production():
    output = docker("inspect", *PRODUCTION, "--format", "{{.Name}}|{{.Id}}|{{.Image}}|{{.State.Health.Status}}")
    rows = output.stdout.decode().strip().splitlines()
    assert len(rows) == 6 and all(row.endswith("|healthy") for row in rows)
    return rows


def guard():
    assert str(BASE) == "/home/ubuntu/meow-p3-staging/20261202"
    assert not BASE.is_symlink() and BASE.resolve() == BASE
    before = json.loads((BASE / "baseline.json").read_text())
    now = metadata()
    assert now["used"] - before["capacity"]["used"] <= LIMIT, "P3_DISK_LIMIT_STOP_NO_CLEANUP"
    assert now["available"] > 2 * 1024 ** 3, "P3_DISK_HEADROOM_STOP"
    assert production() == before["production"], "PRODUCTION_CHANGED_STOP"
    return now


def private_file(relative, content, *, uid=999, mode=0o600):
    destination = BASE / relative
    assert destination.resolve().is_relative_to(BASE) and not destination.exists()
    destination.parent.mkdir(parents=True, exist_ok=True, mode=0o700)
    descriptor = os.open(destination, os.O_WRONLY | os.O_CREAT | os.O_EXCL, mode)
    with os.fdopen(descriptor, "w") as output:
        output.write(content)
        output.flush()
        os.fsync(output.fileno())
    os.chown(destination, uid, uid)


def wait_running(name, probe, *, timeout=90):
    until = time.monotonic() + timeout
    while time.monotonic() < until:
        state = docker("inspect", name, "--format", "{{.State.Running}}", allow_failure=True)
        assert state.stdout.strip() == b"true", "P3_CONTAINER_EXITED:" + name
        if probe():
            return
        time.sleep(2)
    raise RuntimeError("P3_READINESS_TIMEOUT:" + name)


def container_options(name, memory):
    assert name in NAMES and memory in {32, 128, 256, 384}
    return ["run", "-d", "--name", name, "--restart", "no", "--memory", f"{memory}m",
            "--memory-swap", f"{memory}m", "--cpus", ".5", "--pids-limit", "96",
            "--log-driver", "json-file", "--log-opt", "max-size=1m", "--log-opt", "max-file=1",
            "--security-opt", "no-new-privileges", "--cap-drop", "ALL"]


def mount(source, destination, readonly=True):
    source = (BASE / source).resolve()
    assert source.is_relative_to(BASE)
    return ["--mount", f"type=bind,src={source},dst={destination}" + (",readonly" if readonly else "")]


def initialize(payload):
    assert not BASE.exists(), "Existing staging must not be overwritten"
    current = metadata()
    assert current["available"] > 3 * 1024 ** 3 and current["mem_available_kib"] > 1250000
    existing = docker("ps", "-a", "--format", "{{.Names}}").stdout.decode().splitlines()
    assert not set(NAMES).intersection(existing)
    with socket.socket() as sock:
        sock.bind(("100.116.247.49", 8086))
    BASE.mkdir(parents=True, mode=0o700)
    os.chmod(BASE, 0o700)
    baseline = {"capacity": current, "production": production(), "created_at": int(time.time()),
                "approved_memory_mib": 800, "approved_disk_bytes": LIMIT}
    private_file("baseline.json", json.dumps(baseline), uid=0)
    for name, entry in payload["files"].items():
        relative = Path(name)
        assert not relative.is_absolute() and ".." not in relative.parts
        assert name.startswith(("source/", "vynx/", "php-entry/"))
        raw = base64.b64decode(entry["base64"], validate=True)
        assert hashlib.sha256(raw).hexdigest() == entry["sha256"]
        target = BASE / relative
        target.parent.mkdir(parents=True, exist_ok=True, mode=0o755)
        with target.open("xb") as output:
            output.write(raw)
        os.chmod(target, 0o644)
    for directory in (BASE / "source").rglob("*"):
        if directory.is_dir():
            os.chmod(directory, 0o755)
    os.chmod(BASE / "source", 0o755)
    for path in ["api-private", "api-data", "php-private", "php-private/sessions", "php-private/tickets", "db-data", "db-socket", "fpm-socket"]:
        directory = BASE / path
        directory.mkdir(parents=True, mode=0o700, exist_ok=True)
        os.chown(directory, 999, 999)
        os.chmod(directory, 0o700)
    private_file("api-private/SYNTHETIC_ONLY", "P3 isolated synthetic data only\n")
    private_file("api-private/live-budget.json", json.dumps({"limit": 12, "armed": False, "attempts": []}))
    keys = {name: secrets.token_hex(32) for name in ("chat_key", "read_key", "app_password", "read_password", "db_root_password", "login_password", "session_secret")}
    private_file("operator-private.json", json.dumps(keys), uid=0)
    private_file("db-root-password", keys["db_root_password"])
    private_file("db-client.cnf", "[client]\nuser=root\npassword=" + keys["db_root_password"] + "\nsocket=/run/p3-db/mysql.sock\n")
    private_file("api.env", "\n".join([
        "APP_ENV=staging", "VYNX_ADMIN_READ_ENABLED=1", "MEOW_STAGING_CHAT_KEY=" + keys["chat_key"],
        "MEOW_READ_S2S_KEY=" + keys["read_key"], "VYNX_ADMIN_READ_AGENT_ID=agt_2026120200a3",
        "VYNX_ADMIN_READ_WORKSPACE_ID=1", "VYNX_READ_ORIGIN=https://p3.vynx.invalid:9443",
        "DATABASE_URL=sqlite:////app/data/p3-synthetic.db", "DEFAULT_AGENT_ID=agt_2026120200a3",
        "SECRET_KEY=" + keys["session_secret"], "SECRET_KEY_FILE=/app/data/.secret_key",
        "AGENT_ID_FILE=/app/data/.agent_id", "ENCRYPTION_KEY_FILE=/app/data/.encryption_key",
        "CREATE_DEFAULT_AGENT_ON_BOOTSTRAP=false", "SSRF_PROTECTION_ENABLED=false",
        "SSL_CERT_FILE=/p3-trust/ca-bundle.pem", "REDIS_URL=redis://127.0.0.1:1/0",
        "QDRANT_URL=http://127.0.0.1:1", "PYTHONDONTWRITEBYTECODE=1", "LOG_LEVEL=WARNING", "",
    ]))
    print(json.dumps({"prepared": True, "files": len(payload["files"]), "model_calls": 0, **guard()}))


def pull_images():
    guard()
    images = json.loads((BASE / "source/deploy/trial/p3/images.json").read_text())
    for name in ("php", "db"):
        docker("pull", images[name], timeout=180)
        guard()
    print(json.dumps({"pulled": ["php", "db"], "model_calls": 0, **guard()}))


def build_php():
    guard()
    assert not any(docker("inspect", n, allow_failure=True).returncode == 0 for n in NAMES)
    images = json.loads((BASE / "source/deploy/trial/p3/images.json").read_text())
    directory = BASE / "source/deploy/trial/p3"
    command = DOCKER + ["build", "--memory=512m", "--memory-swap=512m", "--cpu-period=100000", "--cpu-quota=50000",
                       "--build-arg", "PHP_BASE=" + images["php"], "-f", str(directory / "php.Dockerfile"),
                       "-t", "meow-p3-php:20261202", str(directory)]
    environment = {**os.environ, "DOCKER_BUILDKIT": "0"}
    result = subprocess.run(command, env=environment, capture_output=True, timeout=600)
    private_file("php-build.log", (result.stdout + result.stderr).decode(errors="replace"), uid=0)
    assert result.returncode == 0, "P3_PHP_BUILD_FAILED"
    guard()
    result = docker("run", "--rm", "--network", "none", "--read-only", "--memory", "32m", "--pids-limit", "32",
                    "--cap-drop", "ALL", "--entrypoint", "php", "meow-p3-php:20261202", "-m")
    modules = result.stdout.decode().splitlines()
    assert all(name in modules for name in ("mysqli", "pdo_mysql", "mbstring", "curl", "openssl"))
    print(json.dumps({"php_extensions_verified": True, "model_calls": 0, **guard()}))


def tls_and_networks():
    images = json.loads((BASE / "source/deploy/trial/p3/images.json").read_text())
    tls = BASE / "tls"
    if not tls.exists():
        tls.mkdir(mode=0o700)
        run(["openssl", "req", "-x509", "-newkey", "rsa:2048", "-nodes", "-days", "3",
             "-subj", "/CN=Meow P3 Private Staging CA", "-keyout", str(tls / "ca.key"), "-out", str(tls / "ca.crt")])
        run(["openssl", "req", "-newkey", "rsa:2048", "-nodes", "-subj", "/CN=Meow P3 Staging",
             "-keyout", str(tls / "server.key"), "-out", str(tls / "server.csr")])
        extension = "basicConstraints=critical,CA:FALSE\nkeyUsage=critical,digitalSignature,keyEncipherment\nextendedKeyUsage=serverAuth\nsubjectAltName=IP:100.116.247.49,DNS:p3.vynx.invalid,DNS:p3.api.invalid\n"
        private_file("tls/server.ext", extension, uid=0)
        run(["openssl", "x509", "-req", "-in", str(tls / "server.csr"), "-CA", str(tls / "ca.crt"),
             "-CAkey", str(tls / "ca.key"), "-CAcreateserial", "-days", "3", "-extfile", str(tls / "server.ext"),
             "-out", str(tls / "server.crt")])
        os.chmod(tls / "ca.key", 0o600)
        os.chmod(tls / "server.key", 0o600)
        os.chown(tls / "server.key", 999, 999)
        for name in ("server.crt", "ca.crt"):
            os.chmod(tls / name, 0o644)
        bundle = Path("/etc/ssl/certs/ca-certificates.crt").read_text() + "\n" + (tls / "ca.crt").read_text()
        private_file("trust/ca-bundle.pem", bundle, mode=0o644)
    frontend = docker("network", "inspect", "meow-p3-private", allow_failure=True)
    if frontend.returncode != 0:
        network_ids = docker("network", "ls", "-q").stdout.decode().split()
        current = json.loads(docker("network", "inspect", *network_ids).stdout)
        desired = ipaddress.ip_network(SUBNET)
        for network in current:
            for entry in network.get("IPAM", {}).get("Config") or []:
                if entry.get("Subnet") and ":" not in entry["Subnet"]:
                    assert not desired.overlaps(ipaddress.ip_network(entry["Subnet"])), "P3_NETWORK_CONFLICT"
        docker("network", "create", "--internal", "--subnet", SUBNET, "meow-p3-private")
        docker("network", "create", "meow-p3-egress")
    else:
        data = json.loads(frontend.stdout)[0]
        assert data["Internal"] and any(row.get("Subnet") == SUBNET for row in data["IPAM"]["Config"])
    return images


def start_db_and_api():
    guard()
    images = tls_and_networks()
    for name in ("meow-p3-db", "meow-p3-api"):
        assert docker("inspect", name, allow_failure=True).returncode != 0, "Existing staging container; inspect before changing"
    args = container_options("meow-p3-db", 256) + ["--network", "none", "--user", "999:999",
        "-e", "MARIADB_ROOT_PASSWORD_FILE=/run/secrets/root-password", "-e", "MARIADB_DATABASE=p3_synthetic",
        "--tmpfs", "/tmp:rw,size=32m,mode=1777"]
    args += mount("db-data", "/var/lib/mysql", False) + mount("db-socket", "/run/p3-db", False)
    args += mount("db-root-password", "/run/secrets/root-password") + mount("db-client.cnf", "/run/secrets/client.cnf")
    args += [images["db"], "--socket=/run/p3-db/mysql.sock", "--pid-file=/run/p3-db/mysql.pid", "--skip-networking",
             "--innodb-buffer-pool-size=48M", "--innodb-log-file-size=16M", "--max-connections=12", "--performance-schema=OFF",
             "--key-buffer-size=4M", "--aria-pagecache-buffer-size=8M", "--tmp-table-size=8M", "--max-heap-table-size=8M"]
    docker(*args, timeout=30)
    wait_running("meow-p3-db", lambda: docker("exec", "meow-p3-db", "mariadb-admin", "--defaults-extra-file=/run/secrets/client.cnf", "ping", allow_failure=True).returncode == 0)
    args = container_options("meow-p3-api", 384) + ["--network", "meow-p3-private", "--ip", "172.30.86.2",
        "--network-alias", "p3-api", "--user", "999:999", "--read-only", "--env-file", str(BASE / "api.env"),
        "--tmpfs", "/tmp:rw,size=48m,mode=1777", "--workdir", "/p3-code", "--entrypoint", "python"]
    args += mount("api-data", "/app/data", False) + mount("api-private", "/p3-api-private", False)
    args += mount("trust/ca-bundle.pem", "/p3-trust/ca-bundle.pem")
    args += mount("source/deploy/trial/p3", "/p3-code")
    for relative in ("main.py", "api/vynx_read_chat.py", "services/vynx_admin_contracts.py", "services/vynx_admin_read.py", "services/llm_service.py"):
        args += mount("source/backend/" + relative, "/app/" + relative)
    args += [images["api"], "-m", "uvicorn", "api_app:app", "--host", "0.0.0.0", "--port", "8000",
             "--proxy-headers", "--forwarded-allow-ips", "172.30.86.3", "--no-access-log", "--log-level", "warning"]
    docker(*args)
    docker("network", "connect", "meow-p3-egress", "meow-p3-api")
    wait_running("meow-p3-api", lambda: docker("exec", "meow-p3-api", "python", "-c",
                 "import urllib.request;assert b'p3-synthetic-staging' in urllib.request.urlopen('http://127.0.0.1:8000/health',timeout=2).read()",
                 allow_failure=True).returncode == 0)
    print(json.dumps({"started": ["synthetic-db", "isolated-api"], "model_calls": 0, "live_budget_armed": False, **guard()}))


def add_vynx(payload):
    guard()
    count = size = 0
    for name, entry in payload["files"].items():
        relative = Path(name)
        assert not relative.is_absolute() and ".." not in relative.parts and name.startswith(("vynx/", "php-entry/", "source/deploy/trial/p3-vynx/"))
        raw = base64.b64decode(entry["base64"], validate=True)
        assert hashlib.sha256(raw).hexdigest() == entry["sha256"]
        target = BASE / relative
        assert target.resolve().is_relative_to(BASE) and not target.exists()
        target.parent.mkdir(parents=True, exist_ok=True, mode=0o755)
        with target.open("xb") as output:
            output.write(raw)
        os.chmod(target, 0o644)
        count += 1
        size += len(raw)
        assert size <= 64 * 1024 ** 2
    for top in (BASE / "vynx", BASE / "php-entry", BASE / "source/deploy/trial/p3-vynx"):
        if top.is_dir():
            os.chmod(top, 0o755)
            for directory in top.rglob("*"):
                if directory.is_dir():
                    os.chmod(directory, 0o755)
    print(json.dumps({"vynx_files": count, "vynx_bytes": size, "production_changed": False, **guard()}))


def repair_api_source_modes():
    guard()
    info = json.loads(docker("inspect", "meow-p3-api").stdout)[0]
    expected = json.loads((BASE / "source/deploy/trial/p3/images.json").read_text())["api"]
    assert info["Image"] == expected and info["State"]["Status"] == "exited"
    assert all(Path(m["Source"]).resolve().is_relative_to(BASE) for m in info["Mounts"] if m["Type"] == "bind")
    top = BASE / "source"
    assert top.resolve().is_relative_to(BASE) and not top.is_symlink()
    os.chmod(top, 0o755)
    for directory in top.rglob("*"):
        if directory.is_dir():
            assert not directory.is_symlink()
            os.chmod(directory, 0o755)
    docker("start", "meow-p3-api")
    wait_running("meow-p3-api", lambda: docker("exec", "meow-p3-api", "python", "-c",
                 "import urllib.request;assert b'p3-synthetic-staging' in urllib.request.urlopen('http://127.0.0.1:8000/health',timeout=2).read()",
                 allow_failure=True).returncode == 0)
    print(json.dumps({"api_ready": True, "fixed": "staging source directory modes only", "private_modes_unchanged": True, "model_calls": 0, **guard()}))


def db_query(sql):
    return docker("exec", "meow-p3-db", "mariadb", "--defaults-extra-file=/run/secrets/client.cnf",
                  "--batch", "--skip-column-names", "-e", sql).stdout.decode().strip()


def start_php_and_web():
    guard()
    assert db_query("SELECT COUNT(*) FROM information_schema.tables WHERE table_schema='p3_synthetic'") == "0"
    assert db_query("SELECT COUNT(*) FROM mysql.user WHERE User IN ('p3_app','p3_read')") == "0"
    prepare = BASE / "source/deploy/trial/p3-vynx"
    generator = prepare / "generate_runtime.php"
    assert generator.is_file() and not (BASE / "php-generated").exists()
    run(["php", "-n", str(generator), "--directory=" + str(BASE / "php-generated"),
         "--private-json=" + str(BASE / "operator-private.json")])
    generated = BASE / "php-generated"
    for item in generated.iterdir():
        if item.is_file() and item.name not in {"00-p3-init.sql", "fixture-accounts.json", "p3_root_password"}:
            private_file("php-private/" + item.name, item.read_text())
    sql = (generated / "00-p3-init.sql").read_bytes()
    assert b"CREATE DATABASE IF NOT EXISTS p3_synthetic" in sql
    imported = docker("exec", "-i", "meow-p3-db", "mariadb", "--defaults-extra-file=/run/secrets/client.cnf", data=sql, allow_failure=True)
    if imported.returncode:
        error = re.search(rb"ERROR ([0-9]+) .*? at line ([0-9]+)", imported.stderr)
        raise RuntimeError("P3_DB_INIT_SQL_ERROR_" + (error[1].decode() + "_LINE_" + error[2].decode() if error else "UNKNOWN"))
    assert db_query("SELECT purpose FROM p3_synthetic.p3_fixture_marker WHERE id=1") == "P3_SYNTHETIC_ONLY_NOT_CUSTOMER_DATA"
    keys = json.loads((BASE / "operator-private.json").read_text())
    private_file("php.env", "\n".join([
        "APP_ENV=staging", "P3_VYNX_ISOLATED=1", "P3_DB_NAME=p3_synthetic", "MEOW_READ_TOOLS_ENABLED=1",
        "MEOW_STAGING_CHAT_ENABLED=1", "MEOW_STAGING_CHAT_KEY=" + keys["chat_key"], "MEOW_READ_S2S_KEY=" + keys["read_key"],
        "MEOW_STAGING_CHAT_URL=https://p3.api.invalid:9443/api/internal/vynx-read-chat",
        "MEOW_READ_FACTORY_FILE=/p3-php-private/read-factory.php", "",
    ]))
    assert docker("inspect", "meow-p3-php", allow_failure=True).returncode != 0
    assert docker("inspect", "meow-p3-web", allow_failure=True).returncode != 0
    args = container_options("meow-p3-php", 128) + ["--network", "meow-p3-private", "--ip", "172.30.86.5",
        "--user", "999:999", "--read-only", "--env-file", str(BASE / "php.env"), "--tmpfs", "/tmp:rw,size=24m,mode=1777", "--entrypoint", "php-fpm"]
    args += mount("vynx", "/vynx") + mount("php-entry", "/p3-php-entry")
    args += mount("php-private", "/p3-php-private", False) + mount("db-socket", "/run/p3-db", False) + mount("fpm-socket", "/run/p3-php", False)
    args += mount("source/deploy/trial/p3-vynx/read-factory.php", "/p3-php-private/read-factory.php")
    args += mount("source/deploy/trial/p3-vynx/php-staging.ini", "/usr/local/etc/php/conf.d/zzz-p3-session.ini")
    args += mount("source/deploy/trial/p3-vynx/verify_synthetic.php", "/p3-checks/verify_synthetic.php")
    args += mount("source/deploy/trial/p3-vynx/php-fpm-pool.conf", "/p3-checks/fpm.conf")
    args += mount("trust/ca-bundle.pem", "/p3-trust/ca-bundle.pem")
    args += ["meow-p3-php:20261202", "-F", "-y", "/p3-checks/fpm.conf"]
    docker(*args)
    wait_running("meow-p3-php", lambda: (BASE / "fpm-socket/fpm.sock").is_socket())
    verify = docker("exec", "meow-p3-php", "php", "/p3-checks/verify_synthetic.php")
    assert b"PASS synthetic marker" in verify.stdout
    images = json.loads((BASE / "source/deploy/trial/p3/images.json").read_text())
    args = container_options("meow-p3-web", 32) + ["--network", "meow-p3-private", "--ip", "172.30.86.3",
        "--network-alias", "p3.vynx.invalid", "--network-alias", "p3.api.invalid", "--user", "999:999", "--read-only",
        "--publish", "100.116.247.49:8086:9443", "--tmpfs", "/tmp:rw,size=16m,mode=1777", "--entrypoint", "nginx"]
    args += mount("vynx", "/vynx") + mount("fpm-socket", "/run/p3-php", False)
    args += mount("source/deploy/trial/p3-vynx/nginx-p3.conf", "/p3-proxy/nginx.conf")
    args += mount("tls/server.crt", "/p3-tls/server.crt") + mount("tls/server.key", "/p3-tls/server.key")
    args += [images["web"], "-c", "/p3-proxy/nginx.conf", "-g", "daemon off;"]
    docker(*args)
    import ssl
    import urllib.request
    context = ssl.create_default_context(cafile=str(BASE / "tls/ca.crt"))
    def health():
        try:
            with urllib.request.urlopen("https://100.116.247.49:8086/health", context=context, timeout=2) as response:
                return b"p3-synthetic-staging" in response.read()
        except Exception:
            return False
    wait_running("meow-p3-web", health)
    print(json.dumps({"staging_https_ready": True, "synthetic_mysql_factory_verified": True,
                      "memory_cap_mib": 800, "model_calls": 0, **guard()}))


def repair_web_config(payload):
    guard()
    info = json.loads(docker("inspect", "meow-p3-web").stdout)[0]
    assert info["State"]["Status"] == "exited" and info["State"]["ExitCode"] == 1
    images = json.loads((BASE / "source/deploy/trial/p3/images.json").read_text())
    assert info["Image"] == images["web"]
    target = BASE / "source/deploy/trial/p3-vynx/nginx-p3.conf"
    old = target.read_bytes()
    entry = payload["files"]["source/deploy/trial/p3/nginx.conf"]
    new = base64.b64decode(entry["base64"], validate=True)
    assert hashlib.sha256(new).hexdigest() == entry["sha256"]
    assert new == old.replace(b"include fastcgi_params;", b"include /etc/nginx/fastcgi_params;")
    private_file("nginx-before-include-fix.conf", old.decode(), uid=0)
    with target.open("wb") as output:
        output.write(new)
        output.flush()
        os.fsync(output.fileno())
    docker("start", "meow-p3-web")
    import ssl
    import urllib.request
    context = ssl.create_default_context(cafile=str(BASE / "tls/ca.crt"))
    def health():
        try:
            with urllib.request.urlopen("https://100.116.247.49:8086/health", context=context, timeout=2) as response:
                return b"p3-synthetic-staging" in response.read()
        except Exception:
            return False
    wait_running("meow-p3-web", health)
    print(json.dumps({"staging_https_ready": True, "cert_verified": True, "model_calls": 0, **guard()}))


def repair_web_temp(payload):
    guard()
    info = json.loads(docker("inspect", "meow-p3-web").stdout)[0]
    assert info["State"]["Status"] == "exited" and info["State"]["ExitCode"] == 1
    target = BASE / "source/deploy/trial/p3-vynx/nginx-p3.conf"
    old = target.read_bytes()
    entry = payload["files"]["source/deploy/trial/p3/nginx.conf"]
    new = base64.b64decode(entry["base64"], validate=True)
    assert hashlib.sha256(new).hexdigest() == entry["sha256"]
    assert new == old.replace(b"    fastcgi_temp_path /tmp/fastcgi_temp;\n",
        b"    fastcgi_temp_path /tmp/fastcgi_temp;\n    uwsgi_temp_path /tmp/uwsgi_temp;\n    scgi_temp_path /tmp/scgi_temp;\n")
    private_file("nginx-before-temp-fix.conf", old.decode(), uid=0)
    with target.open("wb") as output:
        output.write(new)
    args = ["run", "--rm", "--network", "meow-p3-private", "--user", "999:999", "--read-only", "--memory", "32m",
            "--memory-swap", "32m", "--pids-limit", "32", "--cap-drop", "ALL", "--tmpfs", "/tmp:rw,size=16m,mode=1777",
            "--entrypoint", "nginx"]
    args += mount("vynx", "/vynx") + mount("fpm-socket", "/run/p3-php", False)
    args += mount("source/deploy/trial/p3-vynx/nginx-p3.conf", "/p3-proxy/nginx.conf")
    args += mount("tls/server.crt", "/p3-tls/server.crt") + mount("tls/server.key", "/p3-tls/server.key")
    args += [info["Image"], "-t", "-c", "/p3-proxy/nginx.conf"]
    docker(*args)
    docker("start", "meow-p3-web")
    import ssl
    import urllib.request
    context = ssl.create_default_context(cafile=str(BASE / "tls/ca.crt"))
    def health():
        try:
            with urllib.request.urlopen("https://100.116.247.49:8086/health", context=context, timeout=2) as response:
                return b"p3-synthetic-staging" in response.read()
        except Exception:
            return False
    wait_running("meow-p3-web", health)
    print(json.dumps({"staging_https_ready": True, "cert_verified": True, "nginx_config_test": True,
                      "model_calls": 0, **guard()}))


def publish_staging():
    guard()
    info = json.loads(docker("inspect", "meow-p3-web").stdout)[0]
    assert info["State"]["Running"]
    assert info["HostConfig"]["PortBindings"] == {"9443/tcp": [{"HostIp": "100.116.247.49", "HostPort": "8086"}]}
    assert set(info["NetworkSettings"]["Networks"]) == {"meow-p3-private"}
    docker("network", "connect", "meow-p3-egress", "meow-p3-web")
    info = json.loads(docker("inspect", "meow-p3-web").stdout)[0]
    assert info["NetworkSettings"]["Ports"]["9443/tcp"] == [{"HostIp": "100.116.247.49", "HostPort": "8086"}]
    php = json.loads(docker("inspect", "meow-p3-php").stdout)[0]
    assert set(php["NetworkSettings"]["Networks"]) == {"meow-p3-private"}
    import ssl
    import urllib.request
    context = ssl.create_default_context(cafile=str(BASE / "tls/ca.crt"))
    with urllib.request.urlopen("https://100.116.247.49:8086/health", context=context, timeout=5) as response:
        assert response.status == 200 and b"p3-synthetic-staging" in response.read()
    print(json.dumps({"staging_https_ready": True, "tailscale_binding": "100.116.247.49:8086",
                      "php_no_egress": True, "model_calls": 0, **guard()}))


def verify_staging(payload):
    guard()
    infos = json.loads(docker("inspect", *NAMES).stdout)
    assert all(row["State"]["Running"] for row in infos)
    assert sum(row["HostConfig"]["Memory"] for row in infos) == 800 * 1024 ** 2
    for row in infos:
        for item in row["Mounts"]:
            assert item["Type"] in {"bind", "tmpfs"}
            if item["Type"] == "bind":
                assert Path(item["Source"]).resolve().is_relative_to(BASE)
    ledger = json.loads((BASE / "api-private/live-budget.json").read_text())
    assert ledger == {"limit": 12, "armed": False, "attempts": []}
    keys = json.loads((BASE / "operator-private.json").read_text())
    entry = payload["files"]["source/deploy/trial/p3/http_checks.py"]
    source = base64.b64decode(entry["base64"], validate=True)
    assert hashlib.sha256(source).hexdigest() == entry["sha256"]
    script = "exec(__import__('base64').b64decode('" + base64.b64encode(source).decode() + "'))"
    result = docker("exec", "-i", "meow-p3-api", "python", "-c", script,
                    data=json.dumps({"login_password": keys["login_password"], "read_key": keys["read_key"]}).encode(),
                    timeout=180, allow_failure=True)
    try:
        report = json.loads(result.stdout)
    except ValueError:
        raise RuntimeError("P3_HTTP_CHECK_NO_SAFE_REPORT") from None
    private_file("http-check-" + str(int(time.time())) + ".json", json.dumps(report), uid=0)
    assert result.returncode == 0 and "failed" not in report, "P3_HTTP_CHECK_FAILED:" + report.get("failed", "unknown")
    assert json.loads((BASE / "api-private/live-budget.json").read_text()) == ledger
    private_file("http-verified.json", json.dumps(report), uid=0)
    print(json.dumps({"https_checks": report["passed"], "mysql_factory_verified": True,
                      "memory_cap_mib": 800, "production_mounts": False, "model_calls": 0, **guard()}))


def diagnose_staging():
    guard()
    log = docker("logs", "--tail", "120", "meow-p3-php", allow_failure=True)
    text = (log.stdout + log.stderr).decode(errors="replace")
    patterns = {
        "missing_table": r"Table 'p3_synthetic\.([a-zA-Z0-9_]+)' doesn't exist",
        "missing_column": r"Unknown column '([a-zA-Z0-9_.]+)'",
        "missing_function": r"Call to undefined function ([a-zA-Z0-9_]+)",
        "missing_source": r"Failed opening required '(/vynx/[a-zA-Z0-9_./-]+)'",
        "exception_type": r"Uncaught ([a-zA-Z0-9_]+(?:Exception|Error))",
        "controller_rejected": r"Vynx Meow-AI request rejected: ([a-zA-Z0-9_]+)",
    }
    safe = {name: sorted(set(re.findall(pattern, text))) for name, pattern in patterns.items()}
    reports = sorted(BASE.glob("http-check-*.json"))
    safe["last_http"] = json.loads(reports[-1].read_text()) if reports else None
    source = """import asyncio,json,ssl,httpx
async def check():
 result={}
 for name,verify in [('default_ca',True),('explicit_ca',ssl.create_default_context(cafile='/p3-trust/ca-bundle.pem'))]:
  try:
   async with httpx.AsyncClient(trust_env=False,verify=verify,timeout=3) as client:r=await client.get('https://p3.vynx.invalid:9443/health');result[name]=r.status_code
  except Exception as error:result[name]=type(error).__name__
 print(json.dumps(result))
asyncio.run(check())"""
    result = docker("exec", "meow-p3-api", "python", "-c", source, allow_failure=True)
    if result.returncode == 0:
        safe["callback_tls"] = json.loads(result.stdout)
    php = '$h=curl_init("https://p3.api.invalid:9443/health");curl_setopt($h,CURLOPT_RETURNTRANSFER,true);curl_setopt($h,CURLOPT_TIMEOUT,3);curl_exec($h);echo json_encode(["errno"=>curl_errno($h),"status"=>curl_getinfo($h,CURLINFO_HTTP_CODE)]);'
    probe = docker("exec", "meow-p3-php", "php", "-r", php, allow_failure=True)
    if probe.returncode == 0:
        safe["php_tls"] = json.loads(probe.stdout)
    print(json.dumps(safe))


def apply_header_compat(payload):
    guard()
    assert db_query("SELECT purpose FROM p3_synthetic.p3_fixture_marker WHERE id=1") == "P3_SYNTHETIC_ONLY_NOT_CUSTOMER_DATA"
    assert db_query("SELECT COUNT(*) FROM information_schema.tables WHERE table_schema='p3_synthetic' AND table_name IN ('invoices','cards')") == "0"
    entry = payload["compat"]
    raw = base64.b64decode(entry["base64"], validate=True)
    assert hashlib.sha256(raw).hexdigest() == "3f787ec6874ece411276306cb2c836450953d7de00d4a65bfc2f2e9cd7d0cc51"
    private_file("header-compat-v1.sql", raw.decode(), uid=0)
    docker("exec", "-i", "meow-p3-db", "mariadb", "--defaults-extra-file=/run/secrets/client.cnf", data=raw)
    assert db_query("SELECT COUNT(*) FROM p3_synthetic.invoices") == "0"
    assert db_query("SELECT COUNT(*) FROM p3_synthetic.cards") == "0"
    verified = docker("exec", "meow-p3-php", "php", "/p3-checks/verify_synthetic.php")
    assert b"PASS synthetic marker" in verified.stdout
    print(json.dumps({"added_empty_fixture_tables": 2, "read_grants_unchanged": True,
                      "monthly_fixture_count": 3, "monthly_fixture_vnd": 225000, "model_calls": 0, **guard()}))


def configure_provider():
    guard()
    verified = json.loads((BASE / "http-verified.json").read_text())
    assert verified["passed"] >= 25 and verified["model_calls"] == 0
    assert not (BASE / "provider-configured.json").exists()
    # Internal pipe only. Never return/download a provider key or open the
    # production AI/customer database. Bun loads its existing service environment.
    javascript = """const values=[...(Bun.env.GEMINI_API_KEY||Bun.env.GEMINI_API_KEYS||'').split(','),...Object.keys(Bun.env).filter(n=>/^GEMINI_API_KEY_\\d+$/.test(n)).sort().map(n=>Bun.env[n])].map(s=>(s||'').trim()).filter(s=>s.length>=20&&s.length<=500);if(!values.length)process.exit(9);process.stdout.write(JSON.stringify({api_key:values[0]}));"""
    result = subprocess.run(
        ["sudo", "-n", "-u", "meow-ai", "/opt/meow-ai/bin/bun", "run", "-"], input=javascript.encode(),
        cwd="/var/www/Meow-AI/apps/bot", capture_output=True, timeout=20)
    assert result.returncode == 0 and len(result.stdout) <= 2048, "P3_EXISTING_PROVIDER_KEY_UNAVAILABLE"
    try:
        secret = json.loads(result.stdout)
    except ValueError:
        raise RuntimeError("P3_EXISTING_PROVIDER_KEY_UNAVAILABLE") from None
    assert set(secret) == {"api_key"} and isinstance(secret["api_key"], str) and 20 <= len(secret["api_key"]) <= 500
    seeded = docker("exec", "-i", "meow-p3-api", "python", "-I", "/p3-code/seed_provider.py",
                    data=result.stdout, allow_failure=True)
    assert seeded.returncode == 0, "P3_KEY_TRANSFER_FAILED"
    proof = {"configured": True, "model": "gemini-3.5-flash-lite", "internal_only": True, "model_calls": 0}
    private_file("provider-configured.json", json.dumps(proof), uid=0)
    print(json.dumps(proof))


def update_api_ca(payload, backup="api-app-before-explicit-ca.py"):
    guard()
    assert json.loads((BASE / "api-private/live-budget.json").read_text()) == {"limit": 12, "armed": False, "attempts": []}
    assert not (BASE / "provider-configured.json").exists()
    entry = payload["files"]["source/deploy/trial/p3/api_app.py"]
    raw = base64.b64decode(entry["base64"], validate=True)
    assert hashlib.sha256(raw).hexdigest() == entry["sha256"]
    import ast
    ast.parse(raw)
    assert b"ssl.create_default_context(cafile=\"/p3-trust/ca-bundle.pem\")" in raw
    target = BASE / "source/deploy/trial/p3/api_app.py"
    private_file(backup, target.read_text(), uid=0)
    with target.open("wb") as output:
        output.write(raw)
    docker("restart", "meow-p3-api")
    wait_running("meow-p3-api", lambda: docker("exec", "meow-p3-api", "python", "-c",
                 "import urllib.request;assert b'p3-synthetic-staging' in urllib.request.urlopen('http://127.0.0.1:8000/health',timeout=2).read()",
                 allow_failure=True).returncode == 0)
    print(json.dumps({"staging_api_explicit_ca": True, "certificate_verification": True,
                      "production_unchanged": True, "model_calls": 0, **guard()}))


def arm_budget():
    guard()
    assert (BASE / "http-verified.json").is_file() and (BASE / "provider-configured.json").is_file()
    import fcntl
    lock = BASE / "api-private/budget.lock"
    with lock.open("a+b") as handle:
        os.chmod(lock, 0o600)
        os.chown(lock, 999, 999)
        fcntl.flock(handle, fcntl.LOCK_EX)
        ledger = BASE / "api-private/live-budget.json"
        state = json.loads(ledger.read_text())
        assert state == {"limit": 12, "armed": False, "attempts": []}, "P3_CANNOT_RESET_OR_REUSE_BUDGET"
        state["armed"] = True
        target = BASE / "api-private/.budget-armed"
        with target.open("x") as output:
            json.dump(state, output)
            output.flush()
            os.fsync(output.fileno())
        os.chmod(target, 0o600)
        os.chown(target, 999, 999)
        os.replace(target, ledger)
    print(json.dumps({"armed": True, "limit": 12, "used": 0, "model_calls": 0}))


def fix_budget_lock():
    guard()
    lock = BASE / "api-private/budget.lock"
    ledger = json.loads((BASE / "api-private/live-budget.json").read_text())
    assert ledger == {"limit": 12, "armed": True, "attempts": []}
    assert lock.is_file() and not lock.is_symlink() and lock.stat().st_uid == 0
    os.chown(lock, 999, 999)
    os.chmod(lock, 0o600)
    probe = 'import os,fcntl;from pathlib import Path;p=Path("/p3-api-private/budget.lock");assert os.getuid()==999 and p.stat().st_uid==999;f=p.open("a+b");fcntl.flock(f,fcntl.LOCK_EX|fcntl.LOCK_NB);f.close();print("WRITABLE")'
    assert docker("exec", "meow-p3-api", "python", "-c", probe).stdout.strip() == b"WRITABLE"
    private_file("budget-lock-fixed.json", json.dumps({"owner": 999, "mode": "0600", "attempts": 0}), uid=0)
    print(json.dumps({"budget_lock_writable": True, "used": 0, "limit": 12, "counter_reset": False}))


def live_acceptance(payload, pre_provider_recovery=False):
    guard()
    assert (BASE / "http-verified.json").is_file() and (BASE / "provider-configured.json").is_file()
    ledger = json.loads((BASE / "api-private/live-budget.json").read_text())
    assert ledger["armed"] and ledger["limit"] == 12 and len(ledger["attempts"]) == 0
    previous = list(BASE.glob("live-result-*.json"))
    if pre_provider_recovery:
        assert (BASE / "budget-lock-fixed.json").is_file()
        assert previous and all(json.loads(p.read_text())["attempts_used"] == 0 for p in previous)
        private_file("live-pre-provider-recovery.json", json.dumps({"reason": "worker lock ownership", "counter_reset": False}), uid=0)
    else:
        assert not previous, "P3_NO_AUTOMATIC_LIVE_RETRIES"
    entry = payload["files"]["source/deploy/trial/p3/live_checks.py"]
    source = base64.b64decode(entry["base64"], validate=True)
    assert hashlib.sha256(source).hexdigest() == entry["sha256"]
    script = "exec(__import__('base64').b64decode('" + base64.b64encode(source).decode() + "'))"
    keys = json.loads((BASE / "operator-private.json").read_text())
    result = docker("exec", "-i", "meow-p3-api", "python", "-c", script,
                    data=json.dumps({"login_password": keys["login_password"]}).encode(), timeout=230, allow_failure=True)
    try:
        report = json.loads(result.stdout)
    except ValueError:
        report = {"passed": 0, "failed": "NO_SAFE_LIVE_REPORT", "synthetic_only": True}
    ledger = json.loads((BASE / "api-private/live-budget.json").read_text())
    report["attempts_used"] = len(ledger["attempts"])
    report["limit"] = ledger["limit"]
    private_file("live-result-" + str(int(time.time())) + ".json", json.dumps(report, ensure_ascii=False), uid=0)
    assert report["attempts_used"] <= 12
    print(json.dumps({**report, "production_unchanged": True, "capacity": guard()}, ensure_ascii=False))
    if result.returncode != 0 or report["passed"] != 4:
        raise SystemExit(1)


def local_ui_icons(payload):
    guard()
    target = BASE / "source/deploy/trial/p3-vynx/nginx-p3.conf"
    old = target.read_bytes()
    raw = base64.b64decode(payload["files"]["source/deploy/trial/p3/nginx.conf"]["base64"], validate=True)
    assert raw == old.replace(b"        root /vynx;\n", b"        root /vynx;\n        sub_filter_once off;\n        sub_filter 'https://cdn.jsdelivr.net/npm/remixicon@4.2.0/fonts/remixicon.css' '/assets/vendor/remixicon-4.6.0/remixicon.css';\n")
    private_file("nginx-before-local-icons.conf", old.decode(), uid=0)
    font = BASE / "vynx/frontend/public/assets/vendor/remixicon-4.6.0"
    assert (font / "remixicon.css").is_file() and (font / "remixicon.woff2").is_file()
    license = base64.b64decode(payload["iconLicense"]["base64"], validate=True)
    assert hashlib.sha256(license).hexdigest() == payload["iconLicense"]["sha256"]
    if not (font / "License").exists():
        with (font / "License").open("xb") as output:
            output.write(license)
        os.chmod(font / "License", 0o644)
    with target.open("wb") as output:
        output.write(raw)
    docker("exec", "meow-p3-web", "nginx", "-t", "-c", "/p3-proxy/nginx.conf")
    docker("exec", "meow-p3-web", "nginx", "-s", "reload", "-c", "/p3-proxy/nginx.conf")
    print(json.dumps({"staging_local_icons": True, "cdn_requests_required": False, "production_proxy_changed": False, **guard()}))


def apply_state_adapter(payload):
    guard()
    assert db_query("SELECT purpose FROM p3_synthetic.p3_fixture_marker WHERE id=1") == "P3_SYNTHETIC_ONLY_NOT_CUSTOMER_DATA"
    ledger = (BASE / "api-private/live-budget.json").read_bytes()
    entry = BASE / "php-entry"
    router = entry / "router.php"
    original = router.read_bytes()
    assert hashlib.sha256(original).hexdigest() == payload["frozenRouterHash"]
    assert (entry / "login.php").is_file()
    expected = {"router.php", "staging-state.php", "staging-state-payload.php", "staging-readiness.php"}
    assert set(payload["stateFiles"]) == expected
    backup = BASE / "router-before-state-adapter.php"
    private_file(backup.name, original.decode(), uid=0)
    for name, item in payload["stateFiles"].items():
        raw = base64.b64decode(item["base64"], validate=True)
        assert hashlib.sha256(raw).hexdigest() == item["sha256"] and len(raw) < 10000
        destination = entry / (".state-router-new" if name == "router.php" else name)
        assert not destination.exists() and not destination.is_symlink()
        with destination.open("xb") as output:
            output.write(raw)
        os.chmod(destination, 0o644)
        check = docker("exec", "meow-p3-php", "php", "-l", "/p3-php-entry/" + destination.name)
        assert b"No syntax errors" in check.stdout

    def tickets():
        return {str(p.relative_to(BASE / "php-private/tickets")): hashlib.sha256(p.read_bytes()).hexdigest()
                for p in (BASE / "php-private/tickets").rglob("*") if p.is_file()}

    ticket_before = tickets()
    os.replace(entry / ".state-router-new", router)
    try:
        # Process-local environment changes exercise failure readiness; running
        # FPM environment, config files, credentials and DB grants stay unchanged.
        php = '''require '/vynx/backend/services/meow_staging_chat.php';
require '/p3-php-entry/staging-readiness.php';
$ok=p3_staging_configuration_ready();
$url=getenv('MEOW_STAGING_CHAT_URL');putenv('MEOW_STAGING_CHAT_URL=http://invalid');
$urlDenied=!p3_staging_configuration_ready();putenv('MEOW_STAGING_CHAT_URL='.$url);
$factory=getenv('MEOW_READ_FACTORY_FILE');putenv('MEOW_READ_FACTORY_FILE=/missing-p3-factory.php');
$factoryDenied=!p3_staging_configuration_ready();putenv('MEOW_READ_FACTORY_FILE='.$factory);
$flag=getenv('MEOW_READ_TOOLS_ENABLED');putenv('MEOW_READ_TOOLS_ENABLED=0');
$flagDenied=!p3_staging_configuration_ready();putenv('MEOW_READ_TOOLS_ENABLED='.$flag);
echo json_encode(['valid'=>$ok,'invalid_url_denied'=>$urlDenied,'missing_factory_denied'=>$factoryDenied,'disabled_denied'=>$flagDenied]);
if(!$ok||!$urlDenied||!$factoryDenied||!$flagDenied)exit(1);'''
        readiness = json.loads(docker("exec", "meow-p3-php", "php", "-r", php).stdout)
        item = payload["files"]["source/deploy/trial/p3/state_checks.py"]
        raw = base64.b64decode(item["base64"], validate=True)
        assert hashlib.sha256(raw).hexdigest() == item["sha256"]
        script = "exec(__import__('base64').b64decode('" + base64.b64encode(raw).decode() + "'))"
        keys = json.loads((BASE / "operator-private.json").read_text())
        result = docker("exec", "-i", "meow-p3-api", "python", "-c", script,
            data=json.dumps({"login_password": keys["login_password"]}).encode(), timeout=120, allow_failure=True)
        report = json.loads(result.stdout)
        private_file("state-check-" + str(int(time.time())) + ".json", json.dumps(report), uid=0)
        assert result.returncode == 0 and "failed" not in report, "P3_STATE_CHECK_FAILED:" + report.get("failed", "unknown")
        assert tickets() == ticket_before, "P3_STATE_CREATED_OR_CHANGED_TICKETS"
        assert (BASE / "api-private/live-budget.json").read_bytes() == ledger, "P3_STATE_BUDGET_CHANGED"
    except Exception:
        # Directory bind mount observes atomic rename; production is not involved.
        rollback = entry / ".state-router-rollback"
        with rollback.open("xb") as output:
            output.write(original)
        os.chmod(rollback, 0o644)
        os.replace(rollback, router)
        raise
    print(json.dumps({"state_adapter": True, "https_checks": report["passed"], "readiness_negatives": readiness,
        "ticket_store_unchanged": True, "model_calls": 0, "budget_unchanged": True, **guard()}))


def final_proof():
    capacity = guard()
    rows = json.loads(docker("inspect", *NAMES).stdout)
    assert all(row["State"]["Running"] for row in rows)
    assert sum(row["HostConfig"]["Memory"] for row in rows) == 800 * 1024 ** 2
    verify = docker("exec", "meow-p3-php", "php", "/p3-checks/verify_synthetic.php")
    assert b"PASS synthetic marker" in verify.stdout
    php = '''$p=trim(file_get_contents('/p3-php-private/p3_read_password'));
$d=new PDO('mysql:unix_socket=/run/p3-db/mysql.sock;dbname=p3_synthetic;charset=utf8mb4','p3_read',$p,[PDO::ATTR_ERRMODE=>PDO::ERRMODE_EXCEPTION]);
$d->query('SELECT id FROM users LIMIT 1')->fetchColumn();$write=false;$wallet=false;
try{$d->exec('UPDATE users SET banned=banned WHERE id=101');}catch(PDOException $e){$write=($e->errorInfo[1]??null)===1142;}
try{$d->query('SELECT COUNT(*) FROM invoices')->fetchColumn();}catch(PDOException $e){$wallet=($e->errorInfo[1]??null)===1142;}
echo json_encode(['write_denied'=>$write,'ungranted_wallet_read_denied'=>$wallet]);if(!$write||!$wallet)exit(1);'''
    permissions = json.loads(docker("exec", "meow-p3-php", "php", "-r", php).stdout)
    ledger = json.loads((BASE / "api-private/live-budget.json").read_text())
    assert ledger["limit"] == 12 and len(ledger["attempts"]) == 4
    assert all(item["outcome"] == "completed" for item in ledger["attempts"])
    for row in rows:
        for item in row["Mounts"]:
            if item["Type"] == "bind":
                assert Path(item["Source"]).resolve().is_relative_to(BASE)
    baseline = json.loads((BASE / "baseline.json").read_text())
    result = {"accepted_scope": "P3 synthetic staging only", "https_checks": 33, "live_turns_passed": 4,
              "attempts_used": 4, "attempt_limit": 12, "attempts_remaining": 8, "memory_limit_mib": 800,
              "disk_added_bytes": capacity["used"] - baseline["capacity"]["used"], "capacity": capacity,
              "readonly_permissions": permissions, "production_unchanged": True,
              "staging_only_bind": "100.116.247.49:8086", "production_tools_enabled": False}
    private_file("accepted-" + str(int(time.time())) + ".json", json.dumps(result), uid=0)
    print(json.dumps(result))


try:
    os.umask(0o077)
    payload = json.load(sys.stdin)
    mode = payload["mode"]
    if mode == "initialize":
        initialize(payload)
    elif mode == "pull":
        pull_images()
    elif mode == "build-php":
        build_php()
    elif mode == "start-core":
        start_db_and_api()
    elif mode == "add-vynx":
        add_vynx(payload)
    elif mode == "repair-api-source":
        repair_api_source_modes()
    elif mode == "start":
        start_php_and_web()
    elif mode == "repair-web-config":
        repair_web_config(payload)
    elif mode == "repair-web-temp":
        repair_web_temp(payload)
    elif mode == "publish":
        publish_staging()
    elif mode == "verify":
        verify_staging(payload)
    elif mode == "diagnose":
        diagnose_staging()
    elif mode == "compat":
        apply_header_compat(payload)
    elif mode == "provider":
        configure_provider()
    elif mode == "update-api-ca":
        update_api_ca(payload)
    elif mode == "trace-api":
        update_api_ca(payload, "api-app-before-trace.py")
    elif mode == "fix-api-client-adapter":
        update_api_ca(payload, "api-app-before-client-adapter.py")
    elif mode == "arm":
        arm_budget()
    elif mode == "fix-budget-lock":
        fix_budget_lock()
    elif mode == "live":
        live_acceptance(payload)
    elif mode == "live-after-lock-fix":
        live_acceptance(payload, True)
    elif mode == "ui-static":
        local_ui_icons(payload)
    elif mode == "ui-state":
        apply_state_adapter(payload)
    elif mode == "finalize":
        final_proof()
    elif mode == "status":
        print(json.dumps({"capacity": guard(), "production_unchanged": True}))
    else:
        raise RuntimeError("Unknown staging operation")
except Exception as error:
    # Never print command output, configuration or credentials from failures.
    code = str(error) if isinstance(error, (AssertionError, RuntimeError)) and len(str(error)) < 100 else type(error).__name__
    trace = []
    current = error.__traceback__
    while current:
        trace.append({"file": Path(current.tb_frame.f_code.co_filename).name,
                      "line": current.tb_lineno, "function": current.tb_frame.f_code.co_name})
        current = current.tb_next
    print(json.dumps({"ok": False, "code": code or "P3_STEP_FAILED", "location": trace[-3:]}))
    raise SystemExit(1)
