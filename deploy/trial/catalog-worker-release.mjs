// Approved, scoped catalog rollout. No secrets, database restoration or model calls.
import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const release = process.argv[3] || 'catalog-worker-20261202';
assert.ok(['catalog-worker-20261202', 'catalog-reference-20261202'].includes(release), 'Unknown approved release');
const isReference = release === 'catalog-reference-20261202';
const expectedTests = isReference ? 429 : 425;
const directory = path.join(root, 'deploy/trial/artifacts', release);
const oldDirectory = path.join(root, 'deploy/trial/artifacts/catalog-chat-20261202');
const m = JSON.parse(fs.readFileSync(path.join(directory, 'manifest.json')));
const old = JSON.parse(fs.readFileSync(path.join(oldDirectory, 'manifest.json')));
const approval = JSON.parse(fs.readFileSync(path.join(directory, 'approval.json')));
assert.ok(approval.userApproved && approval.geminiLimit === 4);
const mode = process.argv[2];
assert.ok(['preflight', 'stage', 'repair-build', 'image-test', 'transport', 'sync-check', 'apply', 'verify', 'rollback', 'rollback-verify'].includes(mode));
const base = '/home/ubuntu/basjoo-trial';
const sync = base + '/catalog-sync';
const ready = base + '/releases/' + release + '/ready';
const backup = sync + (isReference ? '/before-reference-20261202' : '/before-worker-20261202');
const hash = bytes => createHash('sha256').update(bytes).digest('hex');
const save = (name, value) => fs.writeFileSync(path.join(directory, name), JSON.stringify({at: new Date().toISOString(), ...value}, null, 2), {flag: 'wx'});
const read = name => JSON.parse(fs.readFileSync(path.join(directory, name)));
function run(exe, args, options = {}) {
  const r = spawnSync(exe, args, {encoding: 'utf8', windowsHide: true, timeout: 90000, maxBuffer: 4 * 1024 ** 2, ...options});
  assert.equal(r.status, 0, 'Scoped release step failed: ' + String(r.stderr || '').slice(-1200));
  return r.stdout.trim();
}
function ssh(script, options = {}) {
  return run('ssh', ['-o', 'BatchMode=yes', '-o', 'StrictHostKeyChecking=yes', '-o', 'ConnectTimeout=10', 'meow-aws', 'bash -se'],
    {input: 'set -euo pipefail\n' + script.replaceAll('\r\n', '\n') + '\n', ...options});
}
function python(script, prefix = 'python3') {
  return ssh(`${prefix} -c "exec(__import__('base64').b64decode('${Buffer.from(script).toString('base64')}'))"`);
}
function capacity() {
  const value = JSON.parse(python("import os,json; d=os.statvfs('/'); a=dict(x.split(':',1) for x in open('/proc/meminfo')); print(json.dumps({'diskAvailable':d.f_bavail*d.f_frsize,'memAvailableKiB':int(a['MemAvailable'].strip().split()[0])}))"));
  assert.ok(value.diskAvailable > 2 * 1024 ** 3 && value.memAvailableKiB > 786432, 'Insufficient rollback/test headroom');
  return value;
}
function checkBundle() {
  const archive = path.join(directory, release === 'catalog-reference-20261202' ? 'catalog-reference.tgz' : 'catalog-worker.tgz');
  assert.equal(hash(fs.readFileSync(archive)), m.archiveSha256);
  for (const file of m.files) {
    assert.equal(hash(fs.readFileSync(path.join(directory, 'bundle', file.path))), file.sha256, 'Frozen bundle changed');
  }
  return archive;
}
function containers() {
  return ssh("sudo -n docker inspect basjoo-trial-backend-1 basjoo-trial-web-1 basjoo-trial-redis-1 basjoo-trial-qdrant-1 basjoo-trial-local-embed-1 basjoo-trial-crawler-1 --format '{\"name\":{{json .Name}},\"id\":{{json .Id}},\"image\":{{json .Image}},\"health\":{{json .State.Health.Status}},\"mounts\":{{json .Mounts}}}'").split('\n').map(JSON.parse);
}
function baseline() {
  assert.equal(ssh("sudo -n docker inspect basjoo-trial-backend-1 --format '{{.Image}}'"), m.image, 'Concurrent backend release');
  assert.equal(ssh(`readlink '${base}/current'`), m.baselineCurrent, 'Current release changed');
}
function checkImage(image) {
  const files = m.files.filter(file => m.selectedRuntime.includes(file.path));
  return python(`import ast,hashlib,pathlib\nfiles=${JSON.stringify(files)}\nfor file in files:\n p=pathlib.Path('/app',file['path'][8:]);assert hashlib.sha256(p.read_bytes()).hexdigest()==file['sha256'];ast.parse(p.read_text(encoding='utf8'))\nprint('5 runtime hashes/syntax verified')`,
    `sudo -n docker run --rm --network none --read-only --user 999:999 --cap-drop ALL --security-opt no-new-privileges --log-driver none --memory 128m --pids-limit 32 --entrypoint python ${image} -I`);
}
const loader = `import os,sys,importlib.util,json\nassert os.getuid()==999 and os.getgid()==999\nspec=importlib.util.spec_from_file_location('catalog_probe','/app/services/vynx_catalog.py');mod=importlib.util.module_from_spec(spec);sys.modules[spec.name]=mod;spec.loader.exec_module(mod)\np='/app/vynx-catalog/public-catalog.v1.json';c=mod.load_customer_catalog(p,'agt_bf652d192eb5',2);assert c.available and c.is_current()\nassert os.statvfs('/app/vynx-catalog').f_flag & os.ST_RDONLY\nfor target in [p,'/app/vynx-catalog/worker-must-not-create']:\n try: fd=os.open(target,os.O_WRONLY|os.O_CREAT,0o600)\n except OSError: continue\n os.close(fd);raise AssertionError('Writable catalog mount')\nprint(json.dumps({'uid':os.getuid(),'gid':os.getgid(),'catalogAvailable':True,'readOnly':True,'plans':len(c.snapshot.plans),'providerModes':sorted(set(x.provider_mode for x in c.snapshot.plans)),'observed_at':c.snapshot.observed_at.isoformat(),'valid_until':c.snapshot.valid_until.isoformat(),'modelCalls':0}))`;
function mountedProbe(image, active = false) {
  const prefix = active ? 'sudo -n docker exec --user 999:999 basjoo-trial-backend-1 python -I'
    : `sudo -n docker run --rm --network none --read-only --user 999:999 --cap-drop ALL --security-opt no-new-privileges --log-driver none --memory 128m --pids-limit 32 --mount type=bind,src=${sync}/data,dst=/app/vynx-catalog,readonly --entrypoint python ${image} -I`;
  return JSON.parse(python(loader, prefix));
}
if (mode === 'preflight') {
  checkBundle();baseline();
  assert.equal(read(isReference ? 'api-reference-tested.json' : 'api-tested.json').passed, expectedTests);
  assert.equal(read(isReference ? 'receiver-reference-tested.json' : 'receiver-tested.json').passed, 15);
  const running = containers();assert.ok(running.every(c => c.health === 'healthy'));
  const meta = JSON.parse(python(`import os,pathlib,json,hashlib,base64,stat\np=pathlib.Path('${sync}')\ndef details(x):\n s=x.stat();assert not x.is_symlink();return {'uid':s.st_uid,'gid':s.st_gid,'mode':stat.S_IMODE(s.st_mode)}\nfiles={}\nfor name in ['catalog_receiver.py','receive.sh','vynx_catalog.py']:\n raw=(p/name).read_bytes();files[name]={'sha256':hashlib.sha256(raw).hexdigest(),'base64':base64.b64encode(raw).decode(),**details(p/name)}\nprint(json.dumps({'files':files,'dataDirectory':details(p/'data'),'dataFile':details(p/'data/public-catalog.v1.json')}))`));
  assert.equal(meta.files['catalog_receiver.py'].sha256, '25be20736796ebab17efc930a8adaec5288d43e1f15cd53af7030d5a564fa286');
  assert.equal(meta.files['receive.sh'].sha256, 'dac68d3888cf0221a2dda9ea064658a0a827dd41146ca0a2a4ee1fe3188d12a7');
  assert.deepEqual(meta.dataDirectory, {uid: 1000, gid: 1000, mode: 0o700});
  assert.deepEqual(meta.dataFile, {uid: 1000, gid: 1000, mode: 0o600});
  const sources = JSON.parse(python(`import pathlib,hashlib,json\nfiles=${JSON.stringify(Object.keys(old.metadata.files))}\nprint(json.dumps({f:hashlib.sha256(pathlib.Path('/app',f).read_bytes()).hexdigest() if pathlib.Path('/app',f).is_file() else None for f in files}))`, 'sudo -n docker exec basjoo-trial-backend-1 python -I'));
  assert.deepEqual(sources, old.metadata.files, 'Baseline source differs from retained source backup');
  const composeSha256 = ssh(`sha256sum '${m.baselineCurrent}/deploy/trial/compose.yaml'`).split(/\s+/)[0];
  save('preflight.json', {running, capacity: capacity(), meta, composeSha256, oldSourceBackupRetained: true, modelCalls: 0});
  console.log('Preflight passed; two receiver scripts backed up locally; old full release/source backup retained');
}
if (mode === 'stage') {
  const archive = checkBundle();const before = read('preflight.json');baseline();capacity();
  const listing = run('tar', ['-tzf', archive]).split(/\r?\n/).sort();
  assert.deepEqual(listing, m.files.map(file => file.path).sort());
  ssh(`[ ! -e '${ready}' ]\n[ ! -e '${base}/${release}.tgz' ]\necho '${before.composeSha256}  ${m.baselineCurrent}/deploy/trial/compose.yaml' | sha256sum -c -\n[ -z "$(find '${m.baselineCurrent}' -type l -print -quit)" ]\n[ -z "$(find '${m.baselineCurrent}' -type f \\( -name '.env' -o -name '.env.*' -o -name '*.db' -o -name '*.sqlite*' -o -name '*.pem' -o -name '*.key' -o -name '*.private.json' -o -name '.trial-login*' \\) ! -name '.env.example' -print -quit)" ]`);
  assert.equal(ssh("sudo -n docker image inspect basjoo-trial-backend:support-sprint-20261201 --format '{{.Id}}'"), m.image, 'Build base tag changed');
  run('scp', ['-o', 'BatchMode=yes', '-o', 'StrictHostKeyChecking=yes', archive, 'meow-aws:' + base + '/' + release + '.tgz']);
  const output = ssh(`echo '${m.archiveSha256}  ${base}/${release}.tgz' | sha256sum -c -\nmkdir -p '${base}/releases/${release}'\ncp -a '${m.baselineCurrent}' '${ready}'\ntar -xzf '${base}/${release}.tgz' -C '${ready}'\nsudo -n docker build --network none --pull=false -f '${ready}/Dockerfile.catalog-worker' -t '${m.imageTag}' '${ready}'`, {timeout: 240000});
  const image = ssh(`sudo -n docker image inspect '${m.imageTag}' --format '{{.Id}}'`);
  checkImage(image);save('staged.json', {image, output, appUnchanged: true});console.log('Approved scoped source staged and offline image built; live API unchanged');
}
if (mode === 'repair-build') {
  assert.ok(!isReference, 'Reference bundle already contains the corrected build recipe');
  baseline();capacity();checkBundle();
  assert.ok(!fs.existsSync(path.join(directory, 'staged.json')), 'Final image already recorded');
  assert.equal(ssh("sudo -n docker image inspect basjoo-trial-backend:support-sprint-20261201 --format '{{.Id}}'"), m.image, 'Local base tag differs from approved image');
  const dockerfile = path.join(directory, 'Dockerfile.build-repair');
  const expected = 'FROM basjoo-trial-backend:support-sprint-20261201\n'
    + m.selectedRuntime.map(file => `COPY ${file} /app/${file.slice(8)}`).join('\n') + '\n';
  assert.equal(fs.readFileSync(dockerfile, 'utf8'), expected, 'Build repair changes more than local base reference');
  ssh(`[ -f '${ready}/Dockerfile.catalog-worker' ]\n[ ! -e '${ready}/Dockerfile.build-repair' ]\necho '${m.archiveSha256}  ${base}/catalog-worker-20261202.tgz' | sha256sum -c -`);
  run('scp', ['-o', 'BatchMode=yes', '-o', 'StrictHostKeyChecking=yes', dockerfile, 'meow-aws:' + ready + '/Dockerfile.build-repair']);
  const output = ssh(`echo '${hash(fs.readFileSync(dockerfile))}  ${ready}/Dockerfile.build-repair' | sha256sum -c -\nsudo -n docker build --network none --pull=false -f '${ready}/Dockerfile.build-repair' -t '${m.imageTag}' '${ready}'`, {timeout: 240000});
  const image = ssh(`sudo -n docker image inspect '${m.imageTag}' --format '{{.Id}}'`);
  checkImage(image);save('build-repair.json', {reason: 'BuildKit treats FROM image-ID as a registry name; use verified local tag of the exact same image', runtimeChanged: false, baseImage: m.image, dockerfileSha256: hash(fs.readFileSync(dockerfile)), bytes: fs.statSync(dockerfile).size});
  save('staged.json', {image, output, appUnchanged: true, baseTagVerified: true});console.log('Local-base build repaired; exact approved runtime verified; live API unchanged');
}
if (mode === 'image-test') {
  const staged = read('staged.json');checkImage(staged.image);checkBundle();
  const files = m.files.filter(f => !m.selectedRuntime.includes(f.path) && !['deploy/trial/compose.yaml', 'Dockerfile.catalog-worker', ...m.selectedTransport, 'deploy/trial/catalog_receiver_checks.py'].includes(f.path));
  const tests = files.filter(f => /backend\/tests\/test_.*\.py$/.test(f.path)).map(f => f.path.slice(8));
  const payload = Object.fromEntries(files.map(f => [f.path, fs.readFileSync(path.join(directory, 'bundle', f.path)).toString('base64')]));
  const code = `import base64,json,pathlib,shutil,tempfile,sys,runpy,os\nassert os.getuid()==999 and os.getgid()==999\np=pathlib.Path(tempfile.mkdtemp(prefix='catalog-final-image-'));b=p/'backend';b.mkdir();dirs={'api','core','services','middleware','i18n','tests','utils'};suffixes={'.py','.json','.po','.mo','.ini'}\ndef ignore(d,names):\n return [n for n in names if n.startswith('.') or n=='__pycache__' or pathlib.Path(d,n).is_symlink() or (pathlib.Path(d,n).is_file() and pathlib.Path(n).suffix not in suffixes)]\nfor x in pathlib.Path('/app').iterdir():\n if x.is_symlink(): continue\n if x.is_file() and (x.suffix=='.py' or x.name=='pytest.ini'):shutil.copy2(x,b/x.name)\n elif x.is_dir() and x.name in dirs:shutil.copytree(x,b/x.name,ignore=ignore)\nfor name,data in json.load(sys.stdin).items():\n assert not pathlib.PurePosixPath(name).is_absolute() and '..' not in pathlib.PurePosixPath(name).parts\n target=p/name;target.parent.mkdir(parents=True,exist_ok=True);target.write_bytes(base64.b64decode(data))\nrunner=p/'deploy/trial/run-support-offline.py';sys.argv=[str(runner)]+${JSON.stringify(tests)};runpy.run_path(str(runner),run_name='__main__')`;
  const encoded = Buffer.from(code).toString('base64');
  const command = `sudo -n docker run --rm -i --network none --read-only --user 999:999 --cap-drop ALL --security-opt no-new-privileges --log-driver none --cpus .5 --memory 640m --memory-swap 768m --pids-limit 128 --tmpfs /tmp:rw,size=384m,mode=1777 --tmpfs /app/data:rw,size=16m,mode=1777 --entrypoint python ${staged.image} -I -c "exec(__import__('base64').b64decode('${encoded}'))"`;
  const r = spawnSync('ssh', ['-o', 'BatchMode=yes', '-o', 'StrictHostKeyChecking=yes', '-o', 'ConnectTimeout=10', 'meow-aws', command], {input: JSON.stringify(payload), encoding: 'utf8', windowsHide: true, timeout: 600000, maxBuffer: 3 * 1024 ** 2});
  const output = (r.stdout || '') + (r.stderr || '');fs.writeFileSync(path.join(directory, 'image-tests.txt'), output, {flag: 'wx'});console.log(output);
  assert.equal(r.status, 0);assert.match(output, new RegExp(expectedTests + ' passed'));assert.doesNotMatch(output, /\b[1-9]\d* (?:failed|skipped)\b/);
  save('image-tested.json', {image: staged.image, passed: expectedTests, user: '999:999', network: 'none', productionMounts: false, modelCalls: 0});
}
if (mode === 'transport') {
  const before = read('preflight.json');assert.equal(read('image-tested.json').passed, expectedTests);baseline();checkBundle();
  const source = { 'catalog_receiver.py': 'deploy/trial/catalog_receiver.py', 'receive.sh': 'deploy/trial/receive_catalog.sh'};
  const expected = Object.fromEntries(Object.entries(source).map(([name, file]) => [name, m.files.find(f => f.path === file).sha256]));
  const code = `import pathlib,os,hashlib,stat,shutil,json,ast,subprocess\np=pathlib.Path('${sync}');b=pathlib.Path('${backup}');expected=${JSON.stringify(expected)};before=${JSON.stringify(before.meta.files)};source=${JSON.stringify(source)}\nassert not b.exists()\nfor name,rel in source.items():\n live=p/name;assert not live.is_symlink() and hashlib.sha256(live.read_bytes()).hexdigest()==before[name]['sha256'];new=pathlib.Path('${ready}')/rel;assert hashlib.sha256(new.read_bytes()).hexdigest()==expected[name]\nast.parse((pathlib.Path('${ready}')/source['catalog_receiver.py']).read_text());subprocess.run(['sh','-n',str(pathlib.Path('${ready}')/source['receive.sh'])],check=True)\ndata=p/'data';target=data/'public-catalog.v1.json';assert not data.is_symlink() and not target.is_symlink();assert stat.S_IMODE(data.stat().st_mode)==0o700 and stat.S_IMODE(target.stat().st_mode)==0o600\nb.mkdir(mode=0o700)\nfor name in source:shutil.copy2(p/name,b/name)\nfor name,rel in source.items():\n dest=p/('.worker-'+name);assert not dest.exists();raw=(pathlib.Path('${ready}')/rel).read_bytes();fd=os.open(dest,os.O_WRONLY|os.O_CREAT|os.O_EXCL,0o700)\n with os.fdopen(fd,'wb') as f:f.write(raw);f.flush();os.fsync(f.fileno())\n os.chown(dest,before[name]['uid'],before[name]['gid']);os.chmod(dest,0o700)\nos.chown(data,1000,999);os.chmod(data,0o750);os.chown(target,1000,999);os.chmod(target,0o640)\nfor name in source:os.replace(p/('.worker-'+name),p/name)\nprint(json.dumps({'changedScripts':2,'directoryMode':'0750','fileMode':'0640','receiverUser':'1000:999','apiChanged':False}))`;
  const output = python(code, `flock -x -w 40 '${sync}/.receiver-process.lock' sudo -n python3`);
  const probe = mountedProbe(read('staged.json').image);
  save('transport-applied.json', {output: JSON.parse(output), probe, oldMeta: before.meta, receiverBackup: backup});
  console.log(JSON.stringify({transportChanged: true, appUnchanged: true, workerProbe: probe}));
}
if (mode === 'sync-check') {
  const initial = read('transport-applied.json').probe;
  const probe = mountedProbe(read('staged.json').image);
  assert.ok(new Date(probe.observed_at) > new Date(initial.observed_at), 'Wait for next existing automatic catalog refresh');
  const metadata = JSON.parse(python(`import pathlib,stat,json\np=pathlib.Path('${sync}/data');f=p/'public-catalog.v1.json';s=f.stat();assert (s.st_uid,s.st_gid,stat.S_IMODE(s.st_mode))==(1000,999,0o640);assert stat.S_IMODE(p.stat().st_mode)==0o750;print(json.dumps({'fileOwner':'1000:999','fileMode':'0640','directoryMode':'0750'}))`));
  save('scheduled-sync-verified.json', {probe, metadata, existingTaskOnly: true, modelCalls: 0});console.log(JSON.stringify(probe));
}
function backendHealth() {
  return ssh(`for i in {1..45}; do if [ "$(sudo -n docker inspect basjoo-trial-backend-1 --format '{{.State.Health.Status}}')" = healthy ];then sudo -n docker exec basjoo-trial-backend-1 curl -fsS http://127.0.0.1:8000/health;exit 0;fi;sleep 2;done;exit 1`, {timeout: 120000});
}
function switchBackend(target) {
  ssh(`sudo -n docker compose -p basjoo-trial -f '${target}/deploy/trial/compose.yaml' up -d --no-deps --no-build --pull never backend`, {timeout: 120000});backendHealth();
  ssh('sudo -n docker exec basjoo-trial-web-1 nginx -s reload');
  ssh('curl -fsS http://100.116.247.49:8085/health');
  ssh(`[ ! -e '${base}/current-worker-next' ]\nln -s '${target}' '${base}/current-worker-next'\nmv -Tf '${base}/current-worker-next' '${base}/current'`);
}
function rollbackTransport() {
  const before = read('preflight.json').meta;
  const code = `import pathlib,os,hashlib,json\np=pathlib.Path('${sync}');b=pathlib.Path('${backup}');before=${JSON.stringify(before)}\nfor name in ['catalog_receiver.py','receive.sh']:\n raw=(b/name).read_bytes();assert hashlib.sha256(raw).hexdigest()==before['files'][name]['sha256'];dest=p/('.restore-'+name);assert not dest.exists();fd=os.open(dest,os.O_WRONLY|os.O_CREAT|os.O_EXCL,0o700)\n with os.fdopen(fd,'wb') as f:f.write(raw);f.flush();os.fsync(f.fileno())\n old=before['files'][name];os.chown(dest,old['uid'],old['gid']);os.chmod(dest,old['mode']);os.replace(dest,p/name)\nfor filename,key in [('data','dataDirectory'),('data/public-catalog.v1.json','dataFile')]:\n target=p/filename;assert not target.is_symlink();old=before[key];os.chown(target,old['uid'],old['gid']);os.chmod(target,old['mode'])\nprint('Only receiver scripts and exact catalog modes restored; snapshots retained')`;
  return python(code, `flock -x -w 40 '${sync}/.receiver-process.lock' sudo -n python3`);
}
if (mode === 'apply') {
  baseline();capacity();read('scheduled-sync-verified.json');
  const staged = read('staged.json');assert.equal(read('image-tested.json').image, staged.image);checkImage(staged.image);mountedProbe(staged.image);
  ssh(`echo '${read('preflight.json').composeSha256}  ${m.baselineCurrent}/deploy/trial/compose.yaml' | sha256sum -c -`);
  try {
    switchBackend(ready);const probe = mountedProbe(staged.image, true);
    save('applied.json', {image: staged.image, backendOnly: true, probe, dbRestored: false});console.log(JSON.stringify(probe));
  } catch (error) {
    switchBackend(m.baselineCurrent);rollbackTransport();save('automatic-rollback.json', {reason: String(error.message).slice(0, 180), dbRestored: false});throw error;
  }
}
if (mode === 'verify') {
  const staged = read('staged.json');assert.equal(ssh("sudo -n docker inspect basjoo-trial-backend-1 --format '{{.Image}}'"), staged.image);checkImage(staged.image);
  const before = read('preflight.json').running;const after = containers();assert.ok(after.every(c => c.health === 'healthy'));
  for (const c of before.slice(1)) assert.equal(after.find(x => x.name === c.name).id, c.id, 'Unrelated container changed');
  assert.deepEqual(after[0].mounts.filter(x => x.Destination === '/app/data'), before[0].mounts);
  assert.ok(after[0].mounts.some(x => x.Source === sync + '/data' && x.Destination === '/app/vynx-catalog' && !x.RW));
  const probe = mountedProbe(staged.image, true);const output = ssh('sudo -n docker top basjoo-trial-backend-1 -eo uid,gid,pid,ppid,comm');
  assert.ok(output.split('\n').slice(1).every(line => /^999\s+999\s+/.test(line)), 'Actual worker identity changed');
  save('verified-' + Date.now() + '.json', {after, probe, workers: output, dbVolumeUnchanged: true, unrelatedContainersUnchanged: 5});console.log(JSON.stringify(probe));
}
if (mode === 'rollback') {
  const staged = read('staged.json');const active = ssh("sudo -n docker inspect basjoo-trial-backend-1 --format '{{.Image}}'");
  assert.ok([m.image, staged.image].includes(active), 'Concurrent release; refusing rollback');
  switchBackend(m.baselineCurrent);const output = rollbackTransport();save('rollback.json', {restoredImage: m.image, output, dbRestored: false});console.log(output);
}
if (mode === 'rollback-verify') {
  baseline();const before = read('preflight.json');const after = containers();
  assert.ok(after.every(c => c.health === 'healthy'));
  for (const c of before.running.slice(1)) assert.equal(after.find(x => x.name === c.name).id, c.id);
  assert.deepEqual(after[0].mounts, before.running[0].mounts);
  const output = python(`import pathlib,json,hashlib,stat,subprocess,re\np=pathlib.Path('${sync}');before=${JSON.stringify(before.meta)}\nfor name,meta in before['files'].items():\n assert hashlib.sha256((p/name).read_bytes()).hexdigest()==meta['sha256']\nfor name,key in [('data','dataDirectory'),('data/public-catalog.v1.json','dataFile')]:\n s=(p/name).stat();old=before[key];assert (s.st_uid,s.st_gid,stat.S_IMODE(s.st_mode))==(old['uid'],old['gid'],old['mode'])\nr=subprocess.run(['sudo','-n','docker','logs','--since','${read('rollback.json').at}','--tail','100','basjoo-trial-backend-1'],capture_output=True,text=True,check=True);text=r.stdout+r.stderr\nprint(json.dumps({'receiverSourcesRestored':3,'catalogPermissionsRestored':True,'tracebackCount':len(re.findall('Traceback \\(most recent call last\\)',text)),'errorLineCount':sum(bool(re.search(r'\\bERROR\\b',line)) for line in text.splitlines()),'rawLogsSuppressed':True}))`);
  const health = ssh('curl -fsS http://100.116.247.49:8085/health');
  const web = await fetch('https://vynxcloud.me/', {method: 'HEAD', redirect: 'manual', signal: AbortSignal.timeout(20000)});
  assert.equal(web.status, 200);
  save('rollback-verified.json', {after, checks: JSON.parse(output), health: JSON.parse(health), vynxHead: web.status, quotasRetained: true, dbRestored: false});
  console.log(JSON.stringify({health: JSON.parse(health), vynxHead: web.status, checks: JSON.parse(output), oldImageRestored: true, unrelatedContainersUnchanged: 5}));
}
