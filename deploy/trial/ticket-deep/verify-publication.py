"""Prove the staged source builds byte-identical worker manifests without local artifacts."""
import argparse
import hashlib
import io
import json
import subprocess
import sys
import uuid
import zipfile
from pathlib import Path


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("expected", type=Path)
    args = parser.parse_args()
    own = Path(__file__).resolve().parent
    repository = own.parents[2]
    prefix = "deploy/trial/ticket-deep/"
    def git(*arguments):
        return subprocess.run(["git", *arguments], cwd=repository, capture_output=True,
            check=True, timeout=30).stdout
    staged = git("diff", "--cached", "--name-only").decode().splitlines()
    if not staged or any(not name.startswith(prefix) for name in staged):
        raise SystemExit("Expected only scoped staged worker sources")
    tree = git("write-tree").decode().strip()
    archive = git("archive", "--format=zip", tree, prefix)
    output = own / "artifacts" / ("publication-fixture-" + uuid.uuid4().hex[:12])
    output.mkdir()
    with zipfile.ZipFile(io.BytesIO(archive)) as bundle:
        for entry in bundle.infolist():
            path = Path(entry.filename)
            if path.is_absolute() or ".." in path.parts or not entry.filename.startswith("deploy/"):
                raise SystemExit("Unsafe source archive")
        bundle.extractall(output)
    source = output / prefix
    result = subprocess.run([sys.executable, "-I", "-B", str(source / "build.py"), "--tag", "proof-off"],
        capture_output=True, text=True, check=True, timeout=30)
    expected = args.expected.resolve(strict=True) / "manifest.json"
    actual = source / "artifacts/runtime-proof-off/manifest.json"
    if actual.read_bytes() != expected.read_bytes():
        raise SystemExit("Staged worker bytes differ from accepted model-OFF package")
    run = subprocess.run([sys.executable, "-I", "-B", str(source / "run-tests.py"),
        str(actual.parent)], capture_output=True, text=True, check=True, timeout=90)
    proof = {"status": "PASS", "stagedFiles": len(staged), "sourceTree": tree,
        "manifestSha256": hashlib.sha256(actual.read_bytes()).hexdigest(),
        "isolatedSourceBuild": True, "dependsOnIgnoredOriginalArtifacts": False,
        "suites": json.loads(run.stdout), "actualModelCalls": 0}
    (output / "result.json").write_text(json.dumps(proof, indent=2), encoding="utf-8")
    print(json.dumps({key: value for key, value in proof.items() if key != "suites"}))


if __name__ == "__main__":
    main()
