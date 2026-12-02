"""Capture reproducible offline evidence for a frozen candidate. No external calls."""
import argparse
from datetime import datetime, timezone
import hashlib
import json
import os
from pathlib import Path
import subprocess
import sys

HERE=Path(__file__).resolve().parent
K=HERE.parent/'knowledge-prep'
PHP=Path('C:/xampp/php/php.exe')


def main(safety,knowledge,output):
    safety=safety.resolve(strict=True)
    knowledge=knowledge.resolve(strict=True)
    output=output.resolve()
    if output.exists() or output.parent.resolve()!=(HERE/'artifacts').resolve():
        raise ValueError('Use a new evidence JSON in safety-prep/artifacts')
    results=[]
    test_sources=[HERE/'test_offline.php',HERE/'test_context.php',HERE/'test_packaging.py',
                  HERE/'verify_candidate.py',HERE/'build.py',K/'refresh-reference.php',
                  K/'source_paths.py',K/'build_inventory.py',K/'modules.py',K/'labels.py',K/'prepare_release.py']
    hashes_before={str(path):hashlib.sha256(path.read_bytes()).hexdigest() for path in test_sources}
    commands=[[str(PHP),str(HERE/'test_offline.php'),str(safety),str(knowledge/'admin-reference.json')],
              [str(PHP),str(HERE/'test_context.php'),str(safety)],
              [sys.executable,str(HERE/'test_packaging.py')],
              [str(PHP),'-l',str(K/'refresh-reference.php')]]
    env=dict(os.environ,VYNX_TEST_SAFETY_CANDIDATE=str(safety),VYNX_TEST_KNOWLEDGE_CANDIDATE=str(knowledge))
    for command in commands:
        done=subprocess.run(command,capture_output=True,text=True,encoding='utf-8',errors='replace',env=env)
        results.append(dict(command=command,exitCode=done.returncode,stdout=done.stdout,stderr=done.stderr))
        if done.returncode:
            print(done.stdout+done.stderr)
            break
    manifest=safety/'manifest.json'
    unchanged=hashes_before=={str(path):hashlib.sha256(path.read_bytes()).hexdigest() for path in test_sources}
    report=dict(status='PASS' if unchanged and len(results)==len(commands) and all(r['exitCode']==0 for r in results) else 'FAIL',
                checkedAt=datetime.now(timezone.utc).isoformat(),safetyCandidate=str(safety),knowledgeCandidate=str(knowledge),
                safetyManifestSha256=hashlib.sha256(manifest.read_bytes()).hexdigest(),
                realDatabaseCalls=0,networkCalls=0,modelCalls=0,runtimeInstalled=False,
                testSourcesUnchangedDuringRun=unchanged,testSourceHashes=hashes_before,results=results)
    output.write_text(json.dumps(report,ensure_ascii=False,indent=2)+'\n',encoding='utf-8')
    print(json.dumps({k:v for k,v in report.items() if k!='results'},indent=2))
    return 0 if report['status']=='PASS' else 1


if __name__=='__main__':
    p=argparse.ArgumentParser();p.add_argument('--safety',type=Path,required=True)
    p.add_argument('--knowledge',type=Path,required=True);p.add_argument('--output',type=Path,required=True)
    args=p.parse_args();sys.exit(main(args.safety,args.knowledge,args.output))
