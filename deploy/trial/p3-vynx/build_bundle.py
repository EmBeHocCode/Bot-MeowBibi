"""Build a bounded staging source bundle, never copy application configuration."""
import argparse
import hashlib
import json
from pathlib import Path, PurePosixPath
import shutil
import subprocess

HERE = Path(__file__).resolve().parent


def git(root, *args):
    return subprocess.check_output(["git", "-C", str(root), *args])


def admitted(name, rules):
    path = PurePosixPath(name)
    if path.is_absolute() or ".." in path.parts or "\\" in name or ":" in name:
        return False
    lowered = [part.lower() for part in path.parts]
    if any(part in rules["forbidden_parts"] or part.startswith(".env") for part in lowered):
        return False
    if path.suffix.lower() in rules["forbidden_extensions"] or path.name == "config.php":
        return False
    if name in rules["exact"]:
        return True
    if name.startswith("vendor/"):
        if any(name.startswith(prefix) for prefix in rules["vendor_excluded_prefixes"]):
            return False
        if any(part.lower() in rules["vendor_excluded_parts"] for part in path.parts[1:-1]):
            return False
        return path.suffix == ".php" or path.name.lower().startswith("license")
    if name.startswith("backend/services/"):
        return path.suffix == ".php"
    return any(name.startswith(prefix) for prefix in rules["asset_prefixes"]) and path.suffix.lower() in rules["asset_extensions"]


def plain_file(root, name):
    current = root
    for part in PurePosixPath(name).parts:
        current = current / part
        stat = current.lstat()
        if current.is_symlink() or getattr(stat, "st_file_attributes", 0) & 0x400:
            raise ValueError("Symlink/reparse point rejected: " + name)
    current.resolve().relative_to(root)
    if not current.is_file():
        raise ValueError("Not a regular file: " + name)
    return current


def plan(root):
    rules = json.loads((HERE / "allowlist.json").read_text(encoding="utf-8"))
    head = git(root, "rev-parse", "HEAD").decode().strip()
    if head != rules["expected_head"]:
        raise ValueError("Source HEAD changed; review and pin allowlist before packaging")
    names = sorted(filter(None, git(root, "ls-files", "-z").decode("utf-8").split("\0")))
    selected = [name for name in names if admitted(name, rules)]
    required = set(rules["exact"]) - {"LICENSE"}
    if not required.issubset(selected):
        raise ValueError("Required source missing: " + ", ".join(sorted(required - set(selected))))
    entries = []
    total = 0
    for name in selected:
        path = plain_file(root, name)
        data = path.read_bytes()
        total += len(data)
        if total > rules["max_source_bytes"] or len(selected) > rules["max_files"]:
            raise ValueError("Source footprint cap exceeded; no bundle was created")
        entries.append({"path": name, "bytes": len(data), "sha256": hashlib.sha256(data).hexdigest()})
    return {"schema": 1, "head": head, "source_bytes": total, "files": entries,
            "working_tree_files": git(root, "diff", "--name-only").decode().splitlines(),
            "scope": "isolated_console_only_not_full_site", "synthetic_only": True}


def build(root, output=None):
    root = root.resolve(strict=True)
    manifest = plan(root)
    if output is not None:
        artifacts = HERE / "artifacts"
        output = output.absolute()
        # All generated output is confined to this task's NEW directory.
        output.resolve().relative_to(artifacts.resolve())
        output.resolve().relative_to(HERE)
        if output.exists() or output.is_symlink():
            raise ValueError("Output exists; choose a NEW bundle directory")
        artifacts.mkdir(exist_ok=True)
        if artifacts.is_symlink() or getattr(artifacts.stat(), "st_file_attributes", 0) & 0x400:
            raise ValueError("Output reparse point rejected")
        if output.parent != artifacts:
            raise ValueError("Output must be an immediate child of artifacts/")
        output.mkdir(mode=0o700)
        for entry in manifest["files"]:
            original = plain_file(root, entry["path"])
            data = original.read_bytes()
            if hashlib.sha256(data).hexdigest() != entry["sha256"]:
                raise ValueError("Source changed during copy; discard incomplete candidate")
            target = output / "site" / entry["path"]
            target.parent.mkdir(parents=True, exist_ok=True)
            with target.open("xb") as stream:
                stream.write(data)
        overlay = HERE / "templates"
        manifest["overlays"] = []
        for name, destination in [("config.php", "site/config.php"), ("login.php", "entry/login.php"),
                                  ("router.php", "entry/router.php"), ("read-factory.php", "private/read-factory.php")]:
            target = output / destination
            target.parent.mkdir(parents=True, exist_ok=True)
            shutil.copyfile(overlay / name, target)
            data = target.read_bytes()
            manifest["overlays"].append({"path": destination, "bytes": len(data),
                                         "sha256": hashlib.sha256(data).hexdigest()})
        (output / "manifest.json").write_text(json.dumps(manifest, indent=2) + "\n", encoding="utf-8")
    return manifest


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("--source", type=Path, required=True)
    parser.add_argument("--output", type=Path)
    args = parser.parse_args()
    result = build(args.source, args.output)
    print(json.dumps({"head": result["head"], "files": len(result["files"]),
                      "source_bytes": result["source_bytes"], "copied": args.output is not None}))
