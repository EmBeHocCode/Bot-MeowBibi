"""Resolve audited source only; never load PHP/bootstrap or connect to a server."""
import hashlib
import json
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
LOCAL = Path('C:/Users/Meow/.codex/visualizations/2026/10/26/vynx-catalog-release')
META = ROOT / 'audit/admin-source-metadata-20261202.json'
ROWS = {row['path']: row for row in json.loads(META.read_text(encoding='utf-8'))['files']}


def read(path):
    row = ROWS[path]
    candidates = [ROOT / 'audit/admin-source-drift-20261202' / path, LOCAL / path,
                  ROOT / 'audit/finance-source-20261202' / path, ROOT / 'audit/production-source' / path]
    for file in candidates:
        if not file.is_file():
            continue
        data = file.read_bytes()
        if hashlib.sha256(data).hexdigest() == row['sha256']:
            return data.decode('utf-8-sig'), row
        if hashlib.sha256(data.replace(b'\r\n', b'\n')).hexdigest() == row['lf_sha256']:
            return data.decode('utf-8-sig'), row
    raise ValueError('No hash-verified source for ' + path)
