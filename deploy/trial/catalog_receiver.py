"""Receive only a bounded public catalog; no app imports, network, SQL or tools."""
import argparse
import contextlib
from datetime import datetime, timezone
import fcntl
import importlib.util
import json
import os
from pathlib import Path
import stat
import sys
import tempfile


def load_schema(filename):
    spec = importlib.util.spec_from_file_location("public_catalog_schema", filename)
    module = importlib.util.module_from_spec(spec)
    sys.modules[spec.name] = module
    spec.loader.exec_module(module)
    return module


def read_regular(path, limit):
    fd = os.open(path, os.O_RDONLY | os.O_NOFOLLOW | os.O_NONBLOCK)
    try:
        info = os.fstat(fd)
        if not stat.S_ISREG(info.st_mode) or not 0 < info.st_size <= limit:
            raise ValueError("Invalid catalog file")
        return os.read(fd, limit + 1)
    finally:
        os.close(fd)


@contextlib.contextmanager
def exclusive(directory):
    fd = os.open(directory / ".catalog.lock", os.O_CREAT | os.O_RDWR | os.O_NOFOLLOW | os.O_NONBLOCK, 0o600)
    try:
        if not stat.S_ISREG(os.fstat(fd).st_mode):
            raise ValueError("Invalid catalog lock")
        fcntl.flock(fd, fcntl.LOCK_EX | fcntl.LOCK_NB)
        yield
    finally:
        os.close(fd)


def receive(raw, directory, schema, agent_id, workspace_id, now=None):
    directory = Path(directory)
    if not directory.is_absolute() or directory.resolve() != directory or not directory.is_dir():
        raise ValueError("Invalid catalog directory")
    info = directory.stat()
    if (info.st_uid != os.geteuid() or info.st_gid != os.getegid()
            or stat.S_IMODE(info.st_mode) != 0o750):
        raise ValueError("Invalid catalog directory permissions")
    if not 0 < len(raw) <= schema.MAX_BYTES:
        raise ValueError("Invalid catalog length")
    target = directory / schema.CATALOG_FILENAME
    with exclusive(directory), tempfile.TemporaryDirectory(prefix=".incoming-", dir=directory) as scratch:
        staged = Path(scratch) / schema.CATALOG_FILENAME
        fd = os.open(staged, os.O_WRONLY | os.O_CREAT | os.O_EXCL, 0o600)
        with os.fdopen(fd, "wb") as handle:
            handle.write(raw)
            handle.flush()
            os.fsync(handle.fileno())
        clock = now or datetime.now(timezone.utc)
        catalog = schema.load_customer_catalog(str(staged), agent_id, workspace_id, clock)
        if not catalog.available:
            raise ValueError("Unverified public catalog")
        if target.is_symlink():
            raise ValueError("Invalid catalog destination")
        if target.exists():
            old_raw = read_regular(target, schema.MAX_BYTES)
            old = schema.PublicCatalog.model_validate(json.loads(
                old_raw.decode("utf-8"), object_pairs_hook=schema._unique_keys,
                parse_constant=schema._reject_constant,
            ))
            if old.agent_id != agent_id or old.workspace_id != workspace_id or old.purpose != "public_reference":
                raise ValueError("Previous catalog binding differs")
            new = catalog.snapshot
            if new.observed_at < old.observed_at or (new.observed_at == old.observed_at and raw != old_raw):
                raise ValueError("Out-of-order catalog")
        if not catalog.is_current(datetime.now(timezone.utc) if now is None else now):
            raise ValueError("Catalog expired before publication")
        # Staging stays private until validation; only the worker group may read
        # the published inode, including after the next atomic replacement.
        fd = os.open(staged, os.O_RDONLY | os.O_NOFOLLOW | os.O_NONBLOCK)
        try:
            info = os.fstat(fd)
            if (not stat.S_ISREG(info.st_mode) or info.st_uid != os.geteuid()
                    or info.st_gid != os.getegid()):
                raise ValueError("Invalid catalog publication owner")
            os.fchmod(fd, 0o640)
            os.fsync(fd)
        finally:
            os.close(fd)
        os.replace(staged, target)
        fd = os.open(directory, os.O_RDONLY | os.O_DIRECTORY)
        try:
            os.fsync(fd)
        finally:
            os.close(fd)
        return {"accepted": True, "revision": catalog.snapshot.revision,
                "plans": len(catalog.snapshot.plans),
                "observed_at": catalog.snapshot.observed_at.isoformat(),
                "valid_until": catalog.snapshot.valid_until.isoformat()}


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--schema-file", required=True)
    parser.add_argument("--directory", required=True)
    parser.add_argument("--agent-id", required=True)
    parser.add_argument("--workspace-id", type=int, required=True)
    args = parser.parse_args()
    try:
        schema = load_schema(args.schema_file)
        raw = sys.stdin.buffer.read(schema.MAX_BYTES + 1)
        result = receive(raw, args.directory, schema, args.agent_id, args.workspace_id)
        print(json.dumps(result, separators=(",", ":")))
    except Exception:
        # No payload, private path, credentials or exception text in SSH output.
        print('{"accepted":false,"error":"PUBLIC_CATALOG_REJECTED"}', file=sys.stderr)
        raise SystemExit(1) from None


if __name__ == "__main__":
    main()
