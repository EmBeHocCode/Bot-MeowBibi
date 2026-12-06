"""Verify immutable package bytes, then run offline PHP suites without DB/network drivers."""
import argparse
import hashlib
import json
import subprocess
from pathlib import Path


def digest(path):
    return hashlib.sha256(path.read_bytes()).hexdigest()


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("package")
    parser.add_argument("--php", default="C:/xampp/php/php.exe")
    parser.add_argument("--output")
    args = parser.parse_args()
    package = Path(args.package).resolve(strict=True)
    record = json.loads((package / "package.json").read_bytes())
    manifest = json.loads((package / "manifest.json").read_bytes())
    if (digest(package / "manifest.json") != record["manifestSha256"] or type(manifest["modelsEnabled"]) is not bool
            or record["modelsEnabled"] is not manifest["modelsEnabled"]):
        raise SystemExit("Expected immutable manifest and matching explicit model flag")
    files = {**manifest["privateFiles"], **record["testFiles"]}
    before = {}
    for relative, expected in files.items():
        target = (package / relative).resolve(strict=True)
        if not target.is_relative_to(package) or digest(target) != expected:
            raise SystemExit("Package source changed")
        before[relative] = expected
    php = Path(args.php).resolve(strict=True)
    options = [str(php), "-n", "-d", "extension_dir=" + str(php.parent / "ext"), "-d", "extension=mbstring",
               "-d", "memory_limit=16M", "-d", "disable_functions=curl_exec,fsockopen,pfsockopen,stream_socket_client,proc_open,exec,shell_exec,system,passthru"]
    syntax = 0
    for relative in files:
        if relative.endswith(".php"):
            result = subprocess.run([str(php), "-n", "-l", str(package / relative)], capture_output=True, text=True, encoding="utf-8", timeout=15)
            if result.returncode:
                raise SystemExit("PHP syntax check failed: " + relative)
            syntax += 1
    suites = {
        "policy": [str(package / "tests.php"), str(package / "baseline")],
        "transport": [str(package / "test-transport.php"), str(package / "tests/support/basjoo_trial.php")],
        "cycle": [str(package / "test-cycle.php"), str(package / "tests/adapter"), str(package / "baseline")],
        "reference": [str(package / "test-reference.php"), str(package)],
    }
    results = {}
    for name, parameters in suites.items():
        completed = subprocess.run(options + parameters, capture_output=True, text=True, encoding="utf-8", timeout=60)
        if completed.returncode:
            raise SystemExit("Offline suite failed: " + name + "\n" + completed.stdout[-1500:] + completed.stderr[-1500:])
        lines = completed.stdout.strip().splitlines()
        result = json.loads(lines[-1])
        if result["status"] != "PASS":
            raise SystemExit("Unverified offline result")
        results[name] = result
    after = {relative: digest(package / relative) for relative in before}
    if before != after:
        raise SystemExit("Source drift while testing")
    proof = {"status": "PASS", "manifestSha256": record["manifestSha256"], "sourceFilesUnchanged": len(before),
             "phpLints": syntax, "suites": results, "realDatabaseQueries": 0, "realModelCalls": 0,
             "sourceHashesBefore": before, "sourceHashesAfter": after}
    if args.output:
        output = Path(args.output).resolve()
        with output.open("x", encoding="utf-8") as destination:
            json.dump(proof, destination, indent=2)
    summary = {key: value for key, value in proof.items() if not key.startswith("sourceHashes")}
    print(json.dumps(summary))


if __name__ == "__main__":
    main()
