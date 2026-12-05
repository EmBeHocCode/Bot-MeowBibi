"""Pinned offline adapter/legacy test runner. No application/config/bootstrap/DB execution."""
from pathlib import Path
import hashlib
import json
import os
import subprocess
import sys

root=Path(sys.argv[1]).resolve()
sha=lambda f:hashlib.sha256(f.read_bytes()).hexdigest()
manifest=json.loads((root/'manifest.json').read_text(encoding='utf-8'))
for path,pin in manifest['outputs'].items():assert sha(root/path)==pin,path
for path,pin in manifest['declarationDependencies'].items():assert sha(root/'fixture-dependencies'/path)==pin,path
for path,pin in manifest['tests'].items():assert sha(root/'tests'/path)==pin,path
env={key:os.environ[key] for key in ('SystemRoot','WINDIR','TEMP','TMP','PATH') if key in os.environ}
base=['C:/xampp/php/php.exe','-n','-d','extension_dir=C:/xampp/php/ext','-d','extension=mbstring','-d','memory_limit=16M']
lint=0
for file in root.rglob('*.php'):
 result=subprocess.run(base+['-l',str(file)],capture_output=True,text=True,encoding='utf-8',env=env,timeout=10)
 assert result.returncode==0,(file,result.stdout,result.stderr);lint+=1
result=subprocess.run(base+[str(root/'tests/test-all.php'),str(root)],capture_output=True,text=True,encoding='utf-8',env=env,timeout=30)
if result.returncode:raise RuntimeError(result.stdout+result.stderr)
print(result.stdout.strip())
result=subprocess.run([sys.executable,'-X','utf8',str(root/'tests/test-legacy.py'),str(root)],capture_output=True,text=True,encoding='utf-8',env=env,timeout=60)
if result.returncode:raise RuntimeError(result.stdout+result.stderr)
print(result.stdout.strip())
print(json.dumps({'status':'PASS','phpLintFiles':lint,'manifestSha256':sha(root/'manifest.json'),'networkCalls':0,'realDatabaseQueries':0,'modelCalls':0}))
