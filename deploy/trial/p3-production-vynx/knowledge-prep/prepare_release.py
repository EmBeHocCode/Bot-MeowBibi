"""Prepare private metadata installation inputs, with explicit post-overlay source pins."""
import argparse
import hashlib
import json
from pathlib import Path

HERE=Path(__file__).resolve().parent


def digest(path):
    return hashlib.sha256(path.read_bytes()).hexdigest()


def prepare(knowledge,safety,output):
    if output.exists() or output.parent.resolve()!=(HERE/'artifacts').resolve():
        raise ValueError('Use a new knowledge-prep/artifacts child')
    manifest=json.loads((knowledge/'approved-source-manifest.json').read_text(encoding='utf-8'))
    overlay=json.loads((safety/'manifest.json').read_text(encoding='utf-8'))
    changes={r['path']:r for r in overlay['files'] if not r['fixture_only']}
    for path,row in changes.items():
        if digest(safety/path)!=row['sha256']:raise ValueError('Overlay changed')
    for row in manifest['files']:
        if row['path'] in changes:
            if row['sha256']!=overlay['baseline'].get(row['path']):raise ValueError('Unexpected baseline')
            row['evidenceSha256']=row['sha256']
            row['sha256']=changes[row['path']]['sha256']
    present={row['path'] for row in manifest['files']}
    for path,row in changes.items():
        if path not in present:
            manifest['files'].append(dict(path=path,sha256=row['sha256'],provenance='reviewed_new_overlay_no_deployed_baseline'))
    manifest['approved']=False
    manifest['reviewRequired']='Review intended overlay hashes before explicitly approving this source manifest; do not use baseline hashes for post-overlay refresh.'
    output.mkdir()
    data=(json.dumps(manifest,indent=2)+'\n').encode('utf-8')
    (output/'post-overlay-source-manifest.REVIEW.json').write_bytes(data)
    bundle=knowledge/'admin-reference.json'
    sha=digest(bundle)
    (output/('bundle-'+sha+'.json')).write_bytes(bundle.read_bytes())
    config=dict(enabled=False,appRoot='C:\\Sites\\VynxCloud',
        storeRoot='C:\\Sites\\VynxCloud-secrets\\admin-reference',approvedContentDigest=sha,
        bundleName='bundle-'+sha+'.json',receiptName='',sourceManifestSha256='',
        reviewRequired='Enable only after strict fixture checks and operator ACL verification. Receipt is optional and remains disabled until manifest approval and one-shot refresh pass.')
    (output/'config.example.json').write_text(json.dumps(config,indent=2)+'\n',encoding='utf-8')
    result={'status':'PREPARATION_ONLY_DISABLED','runtimeFiles':[r for r in changes.values()],
            'sourceManifestApproved':False,'safetyManifestSha256':digest(safety/'manifest.json'),
            'knowledgeManifestSha256':digest(knowledge/'manifest.json'),
            'bundleSha256':sha,'no_scheduler':True,'no_restart':True}
    (output/'release.json').write_text(json.dumps(result,indent=2)+'\n',encoding='utf-8')
    print(json.dumps(result,indent=2))


if __name__=='__main__':
    p=argparse.ArgumentParser();p.add_argument('--knowledge',type=Path,required=True)
    p.add_argument('--safety',type=Path,required=True);p.add_argument('--output',type=Path,required=True)
    a=p.parse_args();prepare(a.knowledge,a.safety,a.output)
