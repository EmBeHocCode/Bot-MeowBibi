// Scoped catalog chat release. Stage/apply require the recorded user approval.
import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';

const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'../..');
const directory=path.join(root,'deploy/trial/artifacts/catalog-chat-20261202');
fs.mkdirSync(directory,{recursive:true});
const mode=process.argv[2];
assert.ok(['prepare','test','mount-check','stage','image-test','apply','verify','rollback'].includes(mode));
const base='/home/ubuntu/basjoo-trial';
const expectedImage='sha256:2d5330c89594a9e6ef016dc659a7711ed37b45d8393247b8e5364a3684e39094';
const runtime=['backend/config.py','backend/api/v1/endpoints.py','backend/services/reply_guidance.py',
  'backend/services/vynx_navigation.py','backend/services/vynx_navigation.json','backend/services/vynx_catalog.py'];
const tests=['test_vynx_catalog.py','test_vynx_catalog_chat.py','test_quick_support.py','test_quick_support_chat.py',
 'test_reply_guidance_prompt.py','test_vynx_navigation.py','test_vynx_navigation_chat.py','test_kb_retrieval.py',
 'test_embedding_key_from_kb.py','test_fixed_facts_prompt.py','test_qa_items.py','test_keyword_fallback.py',
 'test_escalation_rules_prompt.py','test_auth_regression.py','test_visitor_identity.py',
 'test_chat_stream_slow_first_token.py','test_llm_service.py','test_provider_default_models.py'];
const hash=data=>createHash('sha256').update(data).digest('hex');
const save=(name,value)=>fs.writeFileSync(path.join(directory,name),JSON.stringify({at:new Date().toISOString(),...value},null,2),{flag:'wx'});
function ssh(script,{binary=false,timeout=60000}={}){
 const r=spawnSync('ssh',['-o','BatchMode=yes','-o','StrictHostKeyChecking=yes','-o','ConnectTimeout=10','meow-aws','bash -se'],
  {input:'set -euo pipefail\n'+script.replaceAll('\r\n','\n')+'\n',encoding:binary?undefined:'utf8',timeout,windowsHide:true,maxBuffer:5*1024*1024});
 assert.equal(r.status,0,'Read-only candidate step failed: '+String(r.stderr||'').slice(-1500));
 return binary?r.stdout:r.stdout.trim();
}
function python(script){return ssh(`python3 -c "exec(__import__('base64').b64decode('${Buffer.from(script).toString('base64')}'))"`);}
function localPython(script,input,...args){
 const r=spawnSync(path.join(root,'backend/.venv/Scripts/python.exe'),['-I','-c',script,...args],{input,encoding:'utf8',windowsHide:true});
 assert.equal(r.status,0,'Safe compose transformation failed');return r.stdout;
}
const manifestFile=path.join(directory,'manifest.json');
if(mode==='prepare'){
 assert.ok(!fs.existsSync(manifestFile),'Candidate already prepared');
 const image=ssh("sudo -n docker inspect basjoo-trial-backend-1 --format '{{.Image}}'");
 assert.equal(image,expectedImage,'Deployed image changed; re-audit before preparing overlay');
 const current=ssh(`readlink ${base}/current`);
 assert.equal(current,base+'/releases/support-sprint-20261201/ready');
 const containers=ssh("sudo -n docker inspect basjoo-trial-backend-1 basjoo-trial-web-1 basjoo-trial-redis-1 basjoo-trial-qdrant-1 basjoo-trial-local-embed-1 basjoo-trial-crawler-1 --format '{\"name\":{{json .Name}},\"id\":{{json .Id}},\"image\":{{json .Image}},\"health\":{{json .State.Health.Status}},\"mounts\":{{json .Mounts}}}'").split('\n').map(JSON.parse);
 assert.ok(containers.every(c=>c.health==='healthy'),'Existing container unhealthy');
 const capacity=JSON.parse(python("import os,json; d=os.statvfs('/'); m=dict(line.split(':',1) for line in open('/proc/meminfo')); print(json.dumps({'diskAvailable':d.f_bavail*d.f_frsize,'memAvailableKiB':int(m['MemAvailable'].strip().split()[0])}))"));
 assert.ok(capacity.diskAvailable>2*1024**3 && capacity.memAvailableKiB>786432,'Insufficient update/test headroom');
 const probe=`import pathlib,hashlib,json,os; files=${JSON.stringify(runtime.map(f=>f.slice(8)))}; print(json.dumps({'files':{f:hashlib.sha256(pathlib.Path('/app',f).read_bytes()).hexdigest() if pathlib.Path('/app',f).is_file() else None for f in files},'navigationAgents':os.environ.get('VYNX_CUSTOMER_NAVIGATION_AGENT_IDS',''),'catalogFile':os.environ.get('VYNX_CUSTOMER_CATALOG_FILE','')}))`;
 const metadata=JSON.parse(ssh(`sudo -n docker exec basjoo-trial-backend-1 python -c "exec(__import__('base64').b64decode('${Buffer.from(probe).toString('base64')}'))"`));
 assert.ok(metadata.navigationAgents.split(',').map(x=>x.trim()).includes('agt_bf652d192eb5'),'Expected Vynx guard not enabled');
 assert.equal(metadata.catalogFile,'','Catalog already configured; inspect existing deployment');
 const selected=runtime.filter(file=>hash(fs.readFileSync(path.join(root,file)))!==metadata.files[file.slice(8)]);
 const existing=runtime.filter(file=>metadata.files[file.slice(8)]);
 const backup=ssh(`sudo -n docker exec basjoo-trial-backend-1 tar -czf - -C /app ${existing.map(file=>file.slice(8)).join(' ')}`,{binary:true});
 fs.writeFileSync(path.join(directory,'before-source.tgz'),backup,{flag:'wx'});
 const before=path.join(directory,'before');fs.mkdirSync(before);
 const extraction=spawnSync('tar',['-xzf',path.join(directory,'before-source.tgz'),'-C',before],{encoding:'utf8',windowsHide:true});
 assert.equal(extraction.status,0,'Source-only backup extraction failed');
 for(const file of existing)assert.equal(hash(fs.readFileSync(path.join(before,file.slice(8)))),metadata.files[file.slice(8)],'Backup differs from running source');
 const bundle=path.join(directory,'bundle');fs.mkdirSync(bundle);
 const testFiles=[...tests.map(f=>'backend/tests/'+f),'backend/tests/catalog_fakes.py','backend/tests/qa_fakes.py',
  'backend/tests/fixtures/vynx_quick_support_sprint.json','deploy/trial/run-support-offline.py'];
 const files=[...selected,...testFiles];
 for(const file of files){const dest=path.join(bundle,file);fs.mkdirSync(path.dirname(dest),{recursive:true});fs.copyFileSync(path.join(root,file),dest);}
 const compose=ssh(`cat ${current}/deploy/trial/compose.yaml`);
 const imageTag='basjoo-trial-backend:catalog-chat-20261202';
 const transform=`import sys,yaml,copy,json\nd=yaml.safe_load(sys.stdin.read())\nassert not any(s.get('env_file') or s.get('secrets') for s in d['services'].values())\ne=d['services']['backend'].get('environment',{})\nallowed={'SECRET_KEY_FILE','ENCRYPTION_KEY_FILE','REQUIRE_SECRET_KEY'}\nassert not any(any(t in k.upper() for t in ['SECRET','PASSWORD','TOKEN','API_KEY']) and k not in allowed for k in e)\nbefore=copy.deepcopy(d); b=d['services']['backend']; b['image']=sys.argv[1]; b['environment']['VYNX_CUSTOMER_CATALOG_FILE']='/app/vynx-catalog/public-catalog.v1.json'; mount={'type':'bind','source':'/home/ubuntu/basjoo-trial/catalog-sync/data','target':'/app/vynx-catalog','read_only':True}; assert not any(isinstance(v,dict) and v.get('target')==mount['target'] for v in b.get('volumes',[])); b.setdefault('volumes',[]).append(mount)\ncheck=copy.deepcopy(d); check['services']['backend']['image']=before['services']['backend']['image']; del check['services']['backend']['environment']['VYNX_CUSTOMER_CATALOG_FILE']; check['services']['backend']['volumes'].pop(); assert check==before\nprint(yaml.safe_dump(d,sort_keys=False))`;
 const rewritten=localPython(transform,compose,imageTag);
 fs.mkdirSync(path.join(bundle,'deploy/trial'),{recursive:true});
 fs.writeFileSync(path.join(bundle,'deploy/trial/compose.yaml'),rewritten);
 const dockerfile=`FROM basjoo-trial-backend:support-sprint-20261201\n${selected.map(f=>`COPY ${f} /app/${f.slice(8)}`).join('\n')}\n`;
 fs.writeFileSync(path.join(bundle,'Dockerfile.catalog'),dockerfile);
 const archive=path.join(directory,'catalog-chat.tgz');
 const packed=spawnSync('tar',['-czf',archive,'-C',bundle,...files,'deploy/trial/compose.yaml','Dockerfile.catalog'],{encoding:'utf8',windowsHide:true});
 assert.equal(packed.status,0,'Scoped packaging failed');
 const manifest={image,current,imageTag,capacity,containers,metadata,selected,backupBytes:backup.length,
  archiveBytes:fs.statSync(archive).size,archiveSha256:hash(fs.readFileSync(archive)),estimatedAdditionalDiskBytes:100*1024**2,
  files:files.map(file=>({path:file,sha256:hash(fs.readFileSync(path.join(root,file)))})),
  composeSha256:hash(Buffer.from(rewritten)),catalogHostDirectory:base+'/catalog-sync/data',
  catalogContainerFile:'/app/vynx-catalog/public-catalog.v1.json',catalogMountReadOnly:true,
  expectedTests:423,providerCalls:0,modelCalls:0,productionChanged:false};
 save('manifest.json',manifest);
 for(const file of selected.filter(f=>metadata.files[f.slice(8)])){
  const diff=spawnSync('git',['diff','--no-index','--',path.join(before,file.slice(8)),path.join(root,file)],{encoding:'utf8',windowsHide:true});
  assert.ok([0,1].includes(diff.status),'Cannot generate scoped source diff');
  fs.writeFileSync(path.join(directory,file.replaceAll('/','_')+'.diff'),diff.stdout,{flag:'wx'});
 }
 console.log(JSON.stringify({selected,archiveBytes:manifest.archiveBytes,backupBytes:backup.length,capacity,
  changedComposeFields:['backend.image','backend.environment.VYNX_CUSTOMER_CATALOG_FILE','backend.volumes: one read-only catalog directory'],productionChanged:false},null,2));
}
if(mode==='test'||mode==='image-test'){
 const m=JSON.parse(fs.readFileSync(manifestFile));
 for(const f of m.files)assert.equal(hash(fs.readFileSync(path.join(root,f.path))),f.sha256,'Frozen candidate drift');
 const image=mode==='test'?m.image:JSON.parse(fs.readFileSync(path.join(directory,'staged.json'))).image;
 if(mode==='image-test')checkImage(m,image);
 const payload=Object.fromEntries(m.files.filter(f=>mode==='test'||!m.selected.includes(f.path)).map(f=>[f.path,fs.readFileSync(path.join(root,f.path)).toString('base64')]));
 const bootstrap=`import base64,json,pathlib,shutil,tempfile,sys,runpy\np=pathlib.Path(tempfile.mkdtemp(prefix='catalog-image-test-')); b=p/'backend'; b.mkdir(); suffixes={'.py','.json','.po','.mo','.ini'}; dirs={'api','core','services','middleware','i18n','tests','utils'}\ndef ignore(directory,names):\n return [n for n in names if n.startswith('.') or n=='__pycache__' or pathlib.Path(directory,n).is_symlink() or (pathlib.Path(directory,n).is_file() and pathlib.Path(n).suffix not in suffixes)]\nfor x in pathlib.Path('/app').iterdir():\n if x.is_symlink(): continue\n if x.is_file() and (x.suffix=='.py' or x.name=='pytest.ini'): shutil.copy2(x,b/x.name)\n elif x.is_dir() and x.name in dirs: shutil.copytree(x,b/x.name,ignore=ignore)\nfor name,data in json.load(sys.stdin).items():\n assert not pathlib.PurePosixPath(name).is_absolute() and '..' not in pathlib.PurePosixPath(name).parts; target=p/name; target.parent.mkdir(parents=True,exist_ok=True); target.write_bytes(base64.b64decode(data))\nrunner=p/'deploy/trial/run-support-offline.py'; sys.argv=[str(runner)]+${JSON.stringify(tests.map(f=>'tests/'+f))}; runpy.run_path(str(runner),run_name='__main__')`;
 const code=`exec(__import__('base64').b64decode('${Buffer.from(bootstrap).toString('base64')}'))`;
 const remote=`sudo -n docker run --rm -i --network none --read-only --log-driver none --cpus .5 --memory 640m --memory-swap 768m --pids-limit 128 --tmpfs /tmp:rw,size=384m,mode=1777 --tmpfs /app/data:rw,size=16m,mode=1777 --entrypoint python ${image} -c "${code}"`;
 const r=spawnSync('ssh',['-o','BatchMode=yes','-o','StrictHostKeyChecking=yes','-o','ConnectTimeout=10','meow-aws',remote],
  {input:JSON.stringify(payload),encoding:'utf8',timeout:600000,windowsHide:true,maxBuffer:3*1024*1024});
 const output=(r.stdout||'')+(r.stderr||'');
 fs.writeFileSync(path.join(directory,mode==='test'?'linux-tests.txt':'image-tests.txt'),output,{flag:'wx'});console.log(output);
 assert.equal(r.status,0,'Linux candidate source tests failed');assert.match(output,/423 passed/);assert.doesNotMatch(output,/\d+ failed/);
 save(mode==='test'?'tested.json':'image-tested.json',{passed:423,image,network:'none',productionMounts:false,modelCalls:0,providerCalls:0,
  evidence:mode==='test'?'Frozen overlay in running image dependency baseline':'Actual final image runtime, only synthetic tests injected'});
}
function checkImage(m,image){
 const files=m.files.filter(f=>m.selected.includes(f.path)).map(f=>({path:'/app/'+f.path.slice(8),sha256:f.sha256}));
 return ssh(`sudo -n docker run --rm -i --network none --read-only --log-driver none --memory 128m --pids-limit 64 --entrypoint python ${image} - <<'CATALOG_IMAGE_HASHES'
import ast,hashlib,pathlib
files=${JSON.stringify(files)}
for file in files:
 p=pathlib.Path(file['path']);assert hashlib.sha256(p.read_bytes()).hexdigest()==file['sha256'];ast.parse(p.read_text(encoding='utf8'))
print('5 runtime hashes and syntax verified in final image')
CATALOG_IMAGE_HASHES`);
}
const ready=base+'/releases/catalog-chat-20261202/ready';
if(mode==='stage'){
 const m=JSON.parse(fs.readFileSync(manifestFile));
 assert.ok(fs.existsSync(path.join(directory,'approval.json')),'Release approval record missing');
 assert.equal(JSON.parse(fs.readFileSync(path.join(directory,'tested.json'))).passed,423);
 for(const f of m.files)assert.equal(hash(fs.readFileSync(path.join(root,f.path))),f.sha256,'Approved source drift');
 const archive=path.join(directory,'catalog-chat.tgz');assert.equal(hash(fs.readFileSync(archive)),m.archiveSha256);
 const listing=spawnSync('tar',['-tzf',archive],{encoding:'utf8',windowsHide:true});assert.equal(listing.status,0);
 assert.deepEqual(listing.stdout.trim().split(/\r?\n/).sort(),[...m.files.map(f=>f.path),'deploy/trial/compose.yaml','Dockerfile.catalog'].sort());
 const preflight=ssh(`
[ "$(sudo -n docker inspect basjoo-trial-backend-1 --format '{{.Image}}')" = '${m.image}' ]
[ "$(readlink '${base}/current')" = '${m.current}' ]
[ "$(sudo -n docker image inspect basjoo-trial-backend:support-sprint-20261201 --format '{{.Id}}')" = '${m.image}' ]
[ "$(df -PB1 / | awk 'NR==2{print $4}')" -gt 2147483648 ]
[ "$(awk '/MemAvailable/{print $2}' /proc/meminfo)" -gt 786432 ]
[ ! -e '${ready}' ]
[ -z "$(find '${m.current}' -type l -print -quit)" ]
[ -z "$(find '${m.current}' -type f \\( -name '.env' -o -name '.env.*' -o -name '*.db' -o -name '*.sqlite*' -o -name '*.pem' -o -name '*.key' -o -name '*.private.json' -o -name '.trial-login*' \\) ! -name '.env.example' -print -quit)" ]
sha256sum '${m.current}/deploy/trial/compose.yaml'
`);
 const copy=spawnSync('scp',['-o','BatchMode=yes','-o','StrictHostKeyChecking=yes',archive,'meow-aws:'+base+'/catalog-chat-20261202.tgz'],{encoding:'utf8',windowsHide:true,timeout:60000});
 assert.equal(copy.status,0,'Approved archive upload failed');
 const output=ssh(`
echo '${m.archiveSha256}  ${base}/catalog-chat-20261202.tgz' | sha256sum -c -
mkdir -p '${base}/releases/catalog-chat-20261202'
cp -a '${m.current}' '${ready}'
tar -xzf '${base}/catalog-chat-20261202.tgz' -C '${ready}'
echo '${m.composeSha256}  ${ready}/deploy/trial/compose.yaml' | sha256sum -c -
sudo -n docker build --network none --pull=false -f '${ready}/Dockerfile.catalog' -t '${m.imageTag}' '${ready}'
`,{timeout:240000});
 const image=ssh(`sudo -n docker image inspect '${m.imageTag}' --format '{{.Id}}'`);
 const hashes=checkImage(m,image);
 save('staged.json',{image,output,hashes,oldComposeSha256:preflight.split(/\s+/)[0],productionUnchanged:true});console.log(output+'\n'+hashes);
}
function backendHealth(){
 return ssh(`for i in {1..45}; do if [ "$(sudo -n docker inspect basjoo-trial-backend-1 --format '{{.State.Health.Status}}')" = healthy ]; then sudo -n docker exec basjoo-trial-backend-1 curl -fsS http://127.0.0.1:8000/health;exit 0;fi;sleep 2;done;exit 1`,{timeout:120000});
}
function switchBackend(target){
 ssh(`sudo -n docker compose -p basjoo-trial -f '${target}/deploy/trial/compose.yaml' up -d --no-deps --no-build --pull never backend`,{timeout:120000});
 backendHealth();
 ssh('sudo -n docker exec basjoo-trial-web-1 nginx -s reload');
 ssh('curl -fsS http://100.116.247.49:8085/health');
 ssh(`[ ! -e '${base}/current-catalog-next' ]\nln -s '${target}' '${base}/current-catalog-next'\nmv -Tf '${base}/current-catalog-next' '${base}/current'`);
}
if(mode==='apply'){
 const m=JSON.parse(fs.readFileSync(manifestFile));
 const staged=JSON.parse(fs.readFileSync(path.join(directory,'staged.json')));
 const tested=JSON.parse(fs.readFileSync(path.join(directory,'image-tested.json')));
 assert.equal(tested.passed,423);assert.equal(tested.image,staged.image);
 assert.ok(!fs.existsSync(path.join(directory,'applied.json')),'Already applied');
 ssh(`[ "$(sudo -n docker inspect basjoo-trial-backend-1 --format '{{.Image}}')" = '${m.image}' ]\n[ "$(readlink '${base}/current')" = '${m.current}' ]\necho '${staged.oldComposeSha256}  ${m.current}/deploy/trial/compose.yaml' | sha256sum -c -`);
 checkImage(m,staged.image);
 try{
  switchBackend(ready);
  save('applied.json',{image:staged.image,backendOnly:true,upstreamReloaded:true,dbRestored:false});
  console.log('Catalog API active; backend replaced and existing upstream gracefully reloaded; no DB restore');
 }catch(error){
  switchBackend(m.current);save('automatic-rollback.json',{reason:String(error.message).slice(0,250),dbRestored:false});throw error;
 }
}
if(mode==='rollback'){
 const m=JSON.parse(fs.readFileSync(manifestFile));const staged=JSON.parse(fs.readFileSync(path.join(directory,'staged.json')));
 const active=ssh("sudo -n docker inspect basjoo-trial-backend-1 --format '{{.Image}}'");
 assert.ok([m.image,staged.image].includes(active),'Concurrent release; refusing rollback');
 switchBackend(m.current);save('rollback.json',{restoredImage:m.image,dbRestored:false});console.log('Previous backend image/compose/source pointer restored; data/quotas retained');
}
if(mode==='verify'){
 const m=JSON.parse(fs.readFileSync(manifestFile));const staged=JSON.parse(fs.readFileSync(path.join(directory,'staged.json')));
 assert.equal(ssh("sudo -n docker inspect basjoo-trial-backend-1 --format '{{.Image}}'"),staged.image);
 checkImage(m,staged.image);
 const after=ssh("sudo -n docker inspect basjoo-trial-backend-1 basjoo-trial-web-1 basjoo-trial-redis-1 basjoo-trial-qdrant-1 basjoo-trial-local-embed-1 basjoo-trial-crawler-1 --format '{\"name\":{{json .Name}},\"id\":{{json .Id}},\"health\":{{json .State.Health.Status}},\"mounts\":{{json .Mounts}}}'").split('\n').map(JSON.parse);
 assert.ok(after.every(c=>c.health==='healthy'));
 for(const old of m.containers.slice(1))assert.equal(after.find(c=>c.name===old.name).id,old.id,'Unrelated container changed');
 assert.deepEqual(after[0].mounts.filter(x=>x.Destination==='/app/data'),m.containers[0].mounts);
 const catalogMount=after[0].mounts.find(x=>x.Destination==='/app/vynx-catalog');
 assert.ok(catalogMount&&!catalogMount.RW);assert.equal(catalogMount.Source,m.catalogHostDirectory);
 const result=ssh(`sudo -n docker exec -i basjoo-trial-backend-1 python -I - <<'CATALOG_POSTFLIGHT'
import os,sys,importlib.util,json
spec=importlib.util.spec_from_file_location('catalog_probe','/app/services/vynx_catalog.py');m=importlib.util.module_from_spec(spec);sys.modules[spec.name]=m;spec.loader.exec_module(m)
assert os.environ['VYNX_CUSTOMER_CATALOG_FILE']=='/app/vynx-catalog/public-catalog.v1.json'
c=m.load_customer_catalog(os.environ['VYNX_CUSTOMER_CATALOG_FILE'],'agt_bf652d192eb5',2);assert c.available and c.is_current()
print(json.dumps({'catalogAvailable':True,'plans':len(c.snapshot.plans),'workspace_id':c.snapshot.workspace_id,'modelCalls':0}))
CATALOG_POSTFLIGHT`);
 const evidence={after,catalog:JSON.parse(result),otherContainersUnchanged:5,dbVolumeUnchanged:true,catalogReadOnly:true};
 save('verified-'+Date.now()+'.json',evidence);console.log(JSON.stringify(evidence.catalog));
}
if(mode==='mount-check'){
 const m=JSON.parse(fs.readFileSync(manifestFile));
 const output=ssh(`sudo -n docker run --rm -i --network none --read-only --log-driver none --memory 128m --pids-limit 64 --mount type=bind,src=${base}/catalog-sync/vynx_catalog.py,dst=/opt/catalog_schema.py,readonly --mount type=bind,src=${base}/catalog-sync/data,dst=/app/vynx-catalog,readonly --entrypoint python ${m.image} -I - <<'CATALOG_READONLY_PROBE'
import importlib.util,sys,os,json
spec=importlib.util.spec_from_file_location('catalog_probe','/opt/catalog_schema.py')
module=importlib.util.module_from_spec(spec);sys.modules[spec.name]=module;spec.loader.exec_module(module)
catalog=module.load_customer_catalog('/app/vynx-catalog/public-catalog.v1.json','agt_bf652d192eb5',2)
assert catalog.available and catalog.is_current()
readonly=bool(os.statvfs('/app/vynx-catalog').f_flag & os.ST_RDONLY)
assert readonly
print(json.dumps({'available':True,'plans':len(catalog.snapshot.plans),'workspace_id':catalog.snapshot.workspace_id,'readOnlyMount':readonly,'providerModes':sorted(set(p.provider_mode for p in catalog.snapshot.plans)),'modelCalls':0,'customerDatabaseMounted':False}))
CATALOG_READONLY_PROBE`);
 save('mounted-catalog-check.json',JSON.parse(output));console.log(output);
}
