// Four-file backend overlay; no dependency install, database or agent-settings edits.
import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';

const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'../..');
const directory=path.join(root,'deploy/trial/artifacts/support-sprint-20261201');
fs.mkdirSync(directory,{recursive:true});
const mode=process.argv[2];
assert.ok(['prepare','stage','test','apply','verify','rollback'].includes(mode));
const base='/home/ubuntu/basjoo-trial';
const old=base+'/releases/quality-20261201/ready';
const ready=base+'/releases/support-sprint-20261201/ready';
const image='basjoo-trial-backend:support-sprint-20261201';
const oldImage='sha256:f3c67b7afa818caa59d34cd9e5a99e9951b17680adbac264bcacc582c02a3ee0';
const d='sudo -n docker --host unix:///var/run/docker.sock';
const runtime=['backend/api/v1/endpoints.py','backend/services/reply_guidance.py','backend/services/vynx_navigation.json','backend/services/vynx_navigation.py'];
const expected=['46e406d6e784049791d1657678a91a413e88016c873d49740cc6da78aeb3b258','850d308689712c717957dbeed45df4d509730b72f6578fd4c6922b89817e9a5d','cba37fc8909dabd08c60040e2a0becb90a531bc3cd68555b6c9a75bdf3872244','cddc0c744fb3357cb90efd5f5349e9ce5917cc1d259980b433139afdbdc3fba6'];
const tests=['tests/test_quick_support.py','tests/test_quick_support_chat.py','tests/test_reply_guidance_prompt.py','tests/test_vynx_navigation.py','tests/test_vynx_navigation_chat.py','tests/test_kb_retrieval.py','tests/test_embedding_key_from_kb.py','tests/test_fixed_facts_prompt.py','tests/test_qa_items.py','tests/test_keyword_fallback.py','tests/test_escalation_rules_prompt.py','tests/test_auth_regression.py','tests/test_visitor_identity.py','tests/test_chat_stream_slow_first_token.py','tests/test_llm_service.py','tests/test_provider_default_models.py'];
const hash=bytes=>createHash('sha256').update(bytes).digest('hex');
const save=(name,value)=>fs.writeFileSync(path.join(directory,name),JSON.stringify(value,null,2));
function ssh(script,timeout=120000,binary=false){
 const result=spawnSync('ssh',['-o','BatchMode=yes','-o','ConnectTimeout=15','meow-aws','bash -se'],{input:'set -euo pipefail\n'+script+'\n',encoding:binary?undefined:'utf8',timeout,windowsHide:true,maxBuffer:5*1024*1024});
 assert.equal(result.status,0,'Scoped remote step failed: '+String(result.stderr||'').slice(-1200));
 return binary?result.stdout:result.stdout.trim();
}
function snapshot(){
 const containers=ssh(`${d} inspect ${['backend','web','redis','qdrant','local-embed','crawler'].map(n=>'basjoo-trial-'+n+'-1').join(' ')} --format '{"name":{{json .Name}},"id":{{json .Id}},"image":{{json .Image}},"health":{{json .State.Health.Status}},"mounts":{{json .Mounts}}}'`).split('\n').map(JSON.parse);
 assert.ok(containers.every(item=>item.health==='healthy'),'Existing service unhealthy');
 return {containers,current:ssh(`readlink ${base}/current`),other:ssh('systemctl show meow-ai-bot.service basjoo-vynx-guides.timer -p Id -p MainPID -p ActiveState')};
}
const manifestPath=path.join(directory,'manifest.json');
if(mode==='prepare'){
 assert.ok(!fs.existsSync(manifestPath),'Manifest exists; inspect it instead of overwriting');
 const before=snapshot();assert.equal(before.current,old);assert.equal(before.containers[0].image,oldImage);
 const hashes=ssh('sha256sum '+runtime.map(file=>old+'/'+file).join(' ')).split('\n').map(line=>line.split(/\s+/)[0]);
 assert.deepEqual(hashes,expected,'Deployed source differs from audited baseline');
 const backup=ssh(`tar -czf - -C ${old} ${runtime.join(' ')}`,120000,true);
 fs.writeFileSync(path.join(directory,'before-source.tgz'),backup,{flag:'wx'});
 const bundle=path.join(directory,'bundle');fs.mkdirSync(bundle);
 const files=[...runtime,'backend/tests/test_quick_support.py','backend/tests/test_quick_support_chat.py','backend/tests/fixtures/vynx_quick_support_sprint.json','deploy/trial/run-support-offline.py'];
 for(const file of files){const target=path.join(bundle,file);fs.mkdirSync(path.dirname(target),{recursive:true});fs.copyFileSync(path.join(root,file),target);}
 const compose=ssh(`cat ${old}/deploy/trial/compose.yaml`);
 const python=path.join(root,'backend/.venv/Scripts/python.exe');
 const rewritten=spawnSync(python,['-c',"import sys,yaml; d=yaml.safe_load(sys.stdin.read()); d['services']['backend']['image']=sys.argv[1]; print(yaml.safe_dump(d,sort_keys=False))",image],{input:compose,encoding:'utf8',windowsHide:true});
 assert.equal(rewritten.status,0,'Compose source generation failed');
 fs.writeFileSync(path.join(bundle,'compose.sprint.yaml'),rewritten.stdout);
 fs.writeFileSync(path.join(bundle,'Dockerfile.sprint'),`FROM basjoo-trial-backend:quality-20261201\nCOPY backend/api/v1/endpoints.py /app/api/v1/endpoints.py\nCOPY backend/services/reply_guidance.py /app/services/reply_guidance.py\nCOPY backend/services/vynx_navigation.json /app/services/vynx_navigation.json\nCOPY backend/services/vynx_navigation.py /app/services/vynx_navigation.py\n`);
 const archive=path.join(directory,'support-sprint.tgz');
 const packed=spawnSync('tar',['-czf',archive,'-C',bundle,...files,'compose.sprint.yaml','Dockerfile.sprint'],{encoding:'utf8',windowsHide:true});
 assert.equal(packed.status,0,'Scoped packaging failed');
 const manifest={at:new Date().toISOString(),before,old,ready,image,oldImage,files:files.map(file=>({path:file,sha256:hash(fs.readFileSync(path.join(root,file)))})),runtime,bytes:fs.statSync(archive).size,sha256:hash(fs.readFileSync(archive)),backupBytes:backup.length,estimatedAdditionalBytes:100*1024*1024};
 save('manifest.json',manifest);console.log(JSON.stringify(manifest,null,2));
}else{
 const manifest=JSON.parse(fs.readFileSync(manifestPath,'utf8'));
 if(['stage','test','apply'].includes(mode))for(const file of manifest.files)assert.equal(hash(fs.readFileSync(path.join(root,file.path))),file.sha256,'Candidate source changed after freeze');
 const checkImage=()=>{
  const files=manifest.files.filter(file=>runtime.includes(file.path));
  const code=`import ast,hashlib,pathlib; files=${JSON.stringify(files)}; assert all(hashlib.sha256(pathlib.Path('/app/'+f['path'][8:]).read_bytes()).hexdigest()==f['sha256'] for f in files); [ast.parse(pathlib.Path('/app/'+f['path'][8:]).read_text(encoding='utf-8')) for f in files if f['path'].endswith('.py')]; print('4 runtime hashes and Python syntax verified')`;
  // Pass Python over stdin; no configuration import, data mounts or network.
  return ssh(`${d} run --rm -i --network none --read-only --memory 128m --pids-limit 64 --entrypoint python ${image} - <<'SPRINT_HASH_CHECK'\n${code}\nSPRINT_HASH_CHECK`);
 };
 const health=()=>ssh(`for attempt in {1..45}; do if [ "$(${d} inspect basjoo-trial-backend-1 --format '{{.State.Health.Status}}')" = healthy ]; then ${d} exec basjoo-trial-backend-1 curl -fsS http://127.0.0.1:8000/health; exit 0; fi; sleep 2; done; exit 1`,120000);
 function switchTo(target){
  ssh(`${d} compose -p basjoo-trial -f ${target}/deploy/trial/compose.yaml up -d --no-deps --no-build --pull never backend`,120000);
  health();
  // Docker changes the backend IP; reload the existing upstream, not its config.
  ssh(`${d} exec basjoo-trial-web-1 nginx -s reload`);
  ssh('curl -fsS http://100.116.247.49:8085/health');
  ssh(`ln -s ${target} ${base}/current-support-sprint-next\nmv -Tf ${base}/current-support-sprint-next ${base}/current`);
 }
 if(mode==='stage'){
  assert.deepEqual(snapshot(),manifest.before,'Runtime changed since preparation');
  ssh(`[ "$(df -B1 --output=avail / | tail -1 | tr -d ' ')" -gt 2147483648 ]\n[ "$(awk '/MemAvailable/{print $2}' /proc/meminfo)" -gt 786432 ]\n[ ! -e ${ready} ]\n[ -z "$(find ${old} -type f \\( -name '.env' -o -name '*.db' -o -name '*.sqlite*' \\) -print -quit)" ]`);
  const archive=path.join(directory,'support-sprint.tgz');assert.equal(hash(fs.readFileSync(archive)),manifest.sha256);
  const copy=spawnSync('scp',['-o','BatchMode=yes',archive,'meow-aws:'+base+'/support-sprint-20261201.tgz'],{encoding:'utf8',windowsHide:true,timeout:90000});assert.equal(copy.status,0,'Scoped upload failed');
  console.log(ssh(`[ "$(sha256sum ${base}/support-sprint-20261201.tgz | cut -d' ' -f1)" = ${manifest.sha256} ]\nmkdir -p ${base}/releases/support-sprint-20261201\ncp -a ${old} ${ready}\ntar -xzf ${base}/support-sprint-20261201.tgz -C ${ready}\ncp ${ready}/compose.sprint.yaml ${ready}/deploy/trial/compose.yaml\n[ "$(${d} image inspect basjoo-trial-backend:quality-20261201 --format '{{.Id}}')" = ${oldImage} ]\n${d} build --network none --pull=false -f ${ready}/Dockerfile.sprint -t ${image} ${ready}`,240000));
  save('staged.json',{at:new Date().toISOString(),productionUnchanged:true,hashes:checkImage()});
 }
 if(mode==='test'){
  assert.ok(fs.existsSync(path.join(directory,'staged.json')));
  const output=ssh(`${d} run --rm --network none --read-only --cpus .5 --memory 640m --memory-swap 768m --pids-limit 128 --tmpfs /tmp:rw,size=384m,mode=1777 --tmpfs /app/data:rw,size=16m,mode=1777 --mount type=bind,src=${ready},dst=/source,readonly -e PYTHONDONTWRITEBYTECODE=1 --entrypoint python ${image} /source/deploy/trial/run-support-offline.py ${tests.join(' ')}`,600000);
  fs.writeFileSync(path.join(directory,'linux-tests.txt'),output);console.log(output);
  assert.match(output,/330 passed/);assert.doesNotMatch(output,/\d+ failed/);
  save('tested.json',{at:new Date().toISOString(),passed:330,network:'none',data:'synthetic scratch only'});
 }
 if(mode==='apply'){
  assert.equal(JSON.parse(fs.readFileSync(path.join(directory,'tested.json'),'utf8')).passed,330);
  const live=JSON.parse(fs.readFileSync(path.join(directory,'live.json'),'utf8'));
  assert.equal(live.turns.filter(turn=>turn.phase==='candidate-v3'&&turn.status==='pass').length,3);
  const review=JSON.parse(fs.readFileSync(path.join(directory,'manual-review.json'),'utf8'));assert.equal(review.acceptedRevision,'candidate-v3');assert.equal(review.accepted,true);
  assert.deepEqual(snapshot(),manifest.before,'Runtime changed; refusing switch');
  checkImage();
  ssh(`[ "$(df -B1 --output=avail / | tail -1 | tr -d ' ')" -gt 2147483648 ]\n[ "$(awk '/MemAvailable/{print $2}' /proc/meminfo)" -gt 524288 ]`);
  try{switchTo(ready);save('applied.json',{at:new Date().toISOString(),health:200});console.log('Only backend image changed; old image/source preserved.');}
  catch(error){switchTo(old);save('automatic-rollback.json',{at:new Date().toISOString()});throw error;}
 }
 if(mode==='rollback'){switchTo(old);save('rollback.json',{at:new Date().toISOString()});console.log('Previous backend restored; databases and usage counters untouched.');}
 if(mode==='verify'){
  const after=snapshot();assert.equal(after.current,ready);
  for(const before of manifest.before.containers.filter(c=>c.name!=='/basjoo-trial-backend-1'))assert.deepEqual(after.containers.find(c=>c.name===before.name),before,'Unrelated container changed');
  assert.equal(after.other,manifest.before.other,'Old service or guide timer changed');
  assert.deepEqual(after.containers[0].mounts,manifest.before.containers[0].mounts,'Backend data mounts changed');
  assert.equal(ssh(`${d} inspect basjoo-trial-backend-1 --format '{{.Config.Image}}'`),image);
  const capacity=ssh('df -B1 /\nfree -m');health();
  const logs=JSON.parse(ssh(`${d} logs --since 10m basjoo-trial-backend-1 2>&1 | python3 -c 'import sys,json; lines=list(sys.stdin); print(json.dumps(dict(errors=sum(" - ERROR - " in x for x in lines),warnings=sum(" - WARNING - " in x for x in lines),tracebacks=sum("Traceback " in x for x in lines))))'`));
  save('verification.json',{at:new Date().toISOString(),after,capacity,health:200,logs});console.log(JSON.stringify({health:200,otherContainersUnchanged:5,capacity,logs}));
 }
}
