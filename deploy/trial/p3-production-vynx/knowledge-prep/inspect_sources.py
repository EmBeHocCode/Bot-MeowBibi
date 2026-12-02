"""Audit convenience; prints static guards/action names from verified code only."""
import json
import re
from source_paths import ROWS, read

out = []
for path in ROWS:
    if not path.startswith(('frontend/pages/admin/', 'backend/controllers/admin/')):
        continue
    text, _ = read(path)
    pattern = r'''vynx_admin_require|vynx_admin_can|vynx_ai_can|\$action\s*=|\$action\s*===?|case ['"]|\$actions\s*=|name=['"]action|\$title\s*='''
    lines = [f'{n}: {line.strip()[:350]}' for n, line in enumerate(text.splitlines(), 1) if re.search(pattern, line)]
    out.append({'path': path, 'lines': lines})
print(json.dumps(out, indent=1))
