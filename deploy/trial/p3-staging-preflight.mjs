// P3 preparation only: immutable source overlay + isolated offline image tests.
// Never switches images, mounts production data, reads credentials or calls AI.
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const profile = process.argv[3] || 'staging';
assert.ok(['staging', 'production-preparation', 'admin-knowledge'].includes(profile));
const production = profile !== 'staging';
const knowledge = profile === 'admin-knowledge';
const expectedPass = knowledge ? 479 : production ? 425 : 367;
const target = path.join(root, knowledge ? 'deploy/trial/artifacts/admin-knowledge-20261202-r3'
  : production ? 'deploy/trial/artifacts/p3-production-readonly-20261202-r2'
  : 'deploy/trial/artifacts/p3-readonly-20261202-r2');
const image = 'sha256:4fd89baf66dcb929bdf61ac9122ff83dd0436573c1f1533b13bc9be5a0e0747f';
const names = ['backend', 'web', 'redis', 'qdrant', 'local-embed', 'crawler'].map(n => `basjoo-trial-${n}-1`);
const tests = [
  ...(production ? ['test_vynx_production_read'] : []),
  ...(knowledge ? ['test_vynx_admin_knowledge'] : []),
  'test_vynx_admin_read', 'test_vynx_admin_api', 'test_readonly_tool_selection',
  'test_llm_service', 'test_vynx_catalog', 'test_vynx_catalog_chat',
  'test_quick_support', 'test_quick_support_chat', 'test_reply_guidance_prompt',
  'test_vynx_navigation', 'test_vynx_navigation_chat',
].map(n => `tests/${n}.py`);
const files = [
  'backend/main.py', 'backend/api/vynx_read_chat.py',
  'backend/services/vynx_admin_contracts.py', 'backend/services/vynx_admin_read.py',
  'backend/services/llm_service.py', 'backend/tests/admin_read_fakes.py',
  ...(production ? ['backend/api/vynx_production_read_chat.py', 'backend/services/vynx_production_read.py'] : []),
  ...(knowledge ? ['backend/services/vynx_admin_knowledge.py', 'backend/services/vynx_admin_learning.py'] : []),
  'backend/tests/__init__.py', 'backend/tests/conftest.py',
  'backend/tests/catalog_fakes.py', 'backend/tests/qa_fakes.py',
  'backend/tests/fixtures/vynx_quick_support_sprint.json',
  'backend/tests/test_vynx_admin_php.py', ...tests.map(n => 'backend/' + n),
  'deploy/trial/run-support-offline.py',
];
const hash = raw => createHash('sha256').update(raw).digest('hex');
const mode = process.argv[2];
assert.ok(['prepare', 'image-test'].includes(mode), 'Use prepare or image-test');

function ssh(command, options = {}) {
  const {captureResult = false, ...spawnOptions} = options;
  const result = spawnSync('ssh', ['-o', 'BatchMode=yes', '-o', 'StrictHostKeyChecking=yes',
    '-o', 'ConnectTimeout=10', 'meow-aws', command], {
    encoding: 'utf8', windowsHide: true, timeout: 30000, maxBuffer: 3 * 1024 ** 2, ...spawnOptions,
  });
  if (captureResult) return result;
  assert.equal(result.status, 0, 'P3 isolated step failed; ' + String(result.stderr || '').slice(-800));
  return result.stdout.trim();
}
function python(source) {
  return JSON.parse(ssh(`python3 -c "exec(__import__('base64').b64decode('${Buffer.from(source).toString('base64')}'))"`));
}
function containers() {
  const result = ssh(`sudo -n docker inspect ${names.join(' ')} --format '{{json .Name}}|{{json .Id}}|{{json .Image}}|{{json .State.Health.Status}}'`);
  return result.split('\n').map(line => line.split('|').map(JSON.parse));
}
function preflight() {
  const capacity = python(`import os,json
d=os.statvfs('/');m=dict(line.split(':',1) for line in open('/proc/meminfo'))
print(json.dumps({'disk_available':d.f_bavail*d.f_frsize,'mem_available_kib':int(m['MemAvailable'].split()[0]),'cpu':os.cpu_count(),'load':os.getloadavg()}))`);
  assert.ok(capacity.disk_available > 2 * 1024 ** 3 && capacity.mem_available_kib > 1024 ** 2,
    'Insufficient isolated-test headroom; no cleanup allowed');
  const running = containers();
  assert.equal(running.length, 6);
  assert.ok(running.every(row => row[3] === 'healthy'));
  assert.equal(running[0][2], image, 'Production image changed; re-audit, do not overwrite');
  const current = ssh('readlink /home/ubuntu/basjoo-trial/current');
  return {capacity, running, current};
}
function write(name, value) {
  fs.writeFileSync(path.join(target, name), JSON.stringify(value, null, 2) + '\n', {flag: 'wx'});
}

if (mode === 'prepare') {
  assert.ok(!fs.existsSync(target), 'Existing evidence must not be overwritten');
  const before = preflight();
  const bundle = {};
  for (const name of files) {
    assert.ok(!name.startsWith('/') && !name.split('/').includes('..'));
    const source = path.join(root, name);
    assert.ok(fs.statSync(source).isFile() && !fs.lstatSync(source).isSymbolicLink());
    const raw = fs.readFileSync(source);
    bundle[name] = {sha256: hash(raw), bytes: raw.length, base64: raw.toString('base64')};
  }
  fs.mkdirSync(target, {recursive: false});
  write('bundle.json', bundle);
  write('manifest.json', {at: new Date().toISOString(), image, files: Object.entries(bundle)
    .map(([name, {sha256, bytes}]) => ({name, sha256, bytes})), tests, expected_pass: expectedPass, profile,
    php_interop_excluded: 12, production_mutations: false, model_calls: 0});
  write('preflight.json', before);
  console.log(JSON.stringify({prepared: true, files: Object.keys(bundle).length,
    bytes: Object.values(bundle).reduce((sum, file) => sum + file.bytes, 0), ...before.capacity,
    healthy_containers: before.running.length, model_calls: 0, production_changed: false}));
}

if (mode === 'image-test') {
  const manifest = JSON.parse(fs.readFileSync(path.join(target, 'manifest.json')));
  const bundle = JSON.parse(fs.readFileSync(path.join(target, 'bundle.json')));
  assert.equal(manifest.image, image);
  assert.deepEqual(manifest.tests, tests);
  assert.deepEqual(manifest.files.map(f => f.name).sort(), files.slice().sort());
  for (const file of manifest.files) {
    const raw = Buffer.from(bundle[file.name].base64, 'base64');
    assert.equal(hash(raw), file.sha256);
    assert.equal(raw.length, file.bytes);
    assert.equal(hash(fs.readFileSync(path.join(root, file.name))), file.sha256, 'Local candidate changed; freeze again');
  }
  const before = preflight();
  const source = `import ast,base64,hashlib,json,os,pathlib,runpy,shutil,sys,tempfile
assert os.getuid()==999 and os.getgid()==999
root=pathlib.Path(tempfile.mkdtemp(prefix='p3-isolated-image-'));backend=root/'backend';backend.mkdir()
dirs={'api','core','services','middleware','i18n','tests','utils'}
def ignore(directory,names):
 return [n for n in names if n.startswith('.') or n=='__pycache__' or pathlib.Path(directory,n).is_symlink() or (pathlib.Path(directory,n).is_file() and pathlib.Path(n).suffix not in {'.py','.json','.po','.mo','.ini'})]
for item in pathlib.Path('/app').iterdir():
 if item.is_symlink():continue
 if item.is_file() and (item.suffix=='.py' or item.name=='pytest.ini'):shutil.copy2(item,backend/item.name)
 elif item.is_dir() and item.name in dirs:shutil.copytree(item,backend/item.name,ignore=ignore)
for name,file in json.load(sys.stdin).items():
 rel=pathlib.PurePosixPath(name);assert not rel.is_absolute() and '..' not in rel.parts
 raw=base64.b64decode(file['base64'],validate=True);assert hashlib.sha256(raw).hexdigest()==file['sha256']
 if name.endswith('.py'):ast.parse(raw,filename=name)
 else:json.loads(raw)
 dest=root/name;dest.parent.mkdir(parents=True,exist_ok=True);dest.write_bytes(raw)
runner=root/'deploy/trial/run-support-offline.py';sys.argv=[str(runner)]+${JSON.stringify(tests)}
runpy.run_path(str(runner),run_name='__main__')`;
  const command = `sudo -n docker run --rm -i --network none --read-only --user 999:999 --cap-drop ALL --security-opt no-new-privileges --log-driver none --cpus .5 --memory 512m --memory-swap 640m --pids-limit 128 --tmpfs /tmp:rw,size=384m,mode=1777 --tmpfs /app/data:rw,size=16m,mode=1777 --entrypoint python ${image} -I -c "exec(__import__('base64').b64decode('${Buffer.from(source).toString('base64')}'))"`;
  const run = ssh(command, {input: JSON.stringify(bundle), timeout: 600000, captureResult: true});
  const output = (run.stdout || '') + (run.stderr || '');
  const after = preflight();
  const attempt = fs.readdirSync(target).filter(n => /^image-attempt-[0-9]+\.json$/.test(n)).length + 1;
  write(`image-attempt-${attempt}.json`, {at: new Date().toISOString(), exit: run.status, output, before, after});
  assert.deepEqual(after.running, before.running, 'Production container state changed during testing');
  assert.equal(after.current, before.current);
  assert.equal(run.status, 0, 'Isolated test run failed: ' + output.slice(-2200));
  assert.match(output, new RegExp('\\b' + expectedPass + ' passed\\b'));
  assert.doesNotMatch(output, /\b[1-9]\d* (failed|skipped|errors?)\b/);
  write('image-tested.json', {at: new Date().toISOString(), image, passed: expectedPass, profile,
    uid_gid: '999:999', network: 'none', mounts: 'tmpfs only', production_unchanged: true,
    before, after, model_calls: 0, https_live_acceptance: 'NOT_RUN', mysql_grants: 'NOT_RUN'});
  console.log(JSON.stringify({passed: expectedPass, profile, production_unchanged: true, model_calls: 0,
    php_interop: 'not run in image; PHP extensions absent', https_live_acceptance: 'not run'}));
}
