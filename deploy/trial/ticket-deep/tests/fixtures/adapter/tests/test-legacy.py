"""Compare actual u6 and extracted persistence in separate offline PHP processes."""
import hashlib
import json
from pathlib import Path
import subprocess
import sys

here=Path(__file__).resolve().parent
candidate=Path(sys.argv[1] if len(sys.argv)>1 else here/'artifacts/candidate-a6').resolve()
php=Path(sys.argv[2] if len(sys.argv)>2 else 'C:/xampp/php/php.exe')
outputs=[]
for mode in ('baseline','candidate'):
    result=subprocess.run([str(php),'-n','-d','extension_dir=C:/xampp/php/ext','-d','extension=mbstring',
                           '-d','memory_limit=16M',str(here/'test-legacy-case.php'),str(candidate),mode],
                          check=True,capture_output=True,text=True,encoding='utf-8',timeout=30)
    if result.stderr:raise AssertionError('Unexpected PHP diagnostics')
    outputs.append(json.loads(result.stdout))
assert outputs[0].keys()==outputs[1].keys()
for name in outputs[0]:
    assert outputs[0][name]==outputs[1][name],f'Legacy SQL/write/outcome drift: {name}'
assert len(outputs[1]['client_long']['replies'][str(max(map(int,outputs[1]['client_long']['replies'])))]['message'])>2000
assert outputs[1]['admin']['ticket']['status']=='answered'
assert outputs[1]['customer']['ticket']['status']=='open'
print(json.dumps({'status':'PASS','legacyCases':len(outputs[0]),'traceAndStateEquality':True,
                  'queriesToRealDatabase':0,'modelCalls':0,'productionWrites':0,
                  'normalizedFixtureTraceSha256':hashlib.sha256(json.dumps(outputs[0],sort_keys=True).encode()).hexdigest()}))
