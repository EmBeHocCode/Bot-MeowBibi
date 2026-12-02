// Operator entry point for the explicitly approved synthetic P3 stack only.
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const directory = path.join(root, 'deploy/trial/artifacts/p3-staging-20261202');
const code = fs.readFileSync(path.join(root, 'deploy/trial/p3/control.py'), 'utf8');
const mode = process.argv[2];
assert.ok(['initialize', 'pull', 'build-php', 'status', 'budget-test', 'budget-test-in-api', 'start-core', 'repair-api-source', 'add-vynx', 'start', 'repair-web-config', 'repair-web-temp', 'publish', 'compat', 'verify', 'diagnose', 'update-api-ca', 'trace-api', 'fix-api-client-adapter', 'provider', 'arm', 'fix-budget-lock', 'live', 'live-after-lock-fix', 'ui-static', 'ui-state', 'finalize'].includes(mode));
const hash = raw => createHash('sha256').update(raw).digest('hex');
fs.mkdirSync(directory, {recursive: true});

function save(name, value) {
  const number = fs.readdirSync(directory).filter(n => n.startsWith(name + '-')).length + 1;
  fs.writeFileSync(path.join(directory, `${name}-${number}.json`), JSON.stringify(value, null, 2), {flag: 'wx'});
}
function ssh(command, input, timeout = 30000) {
  return spawnSync('ssh', ['-o', 'BatchMode=yes', '-o', 'StrictHostKeyChecking=yes', '-o', 'ConnectTimeout=10',
    'meow-aws', command], {input, encoding: 'utf8', windowsHide: true, timeout, maxBuffer: 2 * 1024 ** 2});
}
function source(relative, prefix = 'source/') {
  const target = path.join(root, relative);
  assert.ok(fs.statSync(target).isFile() && !fs.lstatSync(target).isSymbolicLink());
  const raw = fs.readFileSync(target);
  return [prefix + relative, {base64: raw.toString('base64'), sha256: hash(raw)}];
}
const backend = [
  'backend/main.py', 'backend/api/vynx_read_chat.py', 'backend/services/vynx_admin_contracts.py',
  'backend/services/vynx_admin_read.py', 'backend/services/llm_service.py',
];
const p3 = fs.readdirSync(path.join(root, 'deploy/trial/p3')).filter(n => fs.statSync(path.join(root, 'deploy/trial/p3', n)).isFile())
  .map(n => 'deploy/trial/p3/' + n);
const files = Object.fromEntries([...backend, ...p3].map(n => source(n)));
const payload = {mode, files};
if (mode === 'ui-state') {
  const directory = path.join(root, 'deploy/trial/p3-vynx/compat/state-v1');
  const manifestRaw = fs.readFileSync(path.join(directory, 'MANIFEST.json'));
  assert.equal(hash(manifestRaw), '55b1031bce03890ce574432baca53722091aab8fd2a048594d921c8396561499');
  const manifest = JSON.parse(manifestRaw);
  payload.stateFiles = {};
  for (const name of ['router.php', 'staging-state.php', 'staging-state-payload.php', 'staging-readiness.php']) {
    const raw = fs.readFileSync(path.join(directory, name));
    assert.equal(hash(raw), manifest.files.find(file => file.path === name).sha256);
    payload.stateFiles[name] = {base64: raw.toString('base64'), sha256: hash(raw)};
  }
  payload.frozenRouterHash = hash(fs.readFileSync(path.join(root,
    'deploy/trial/p3-vynx/artifacts/candidate-20261202-c/entry/router.php')));
}
if (mode === 'ui-static') {
  const name = 'C:/Users/Meow/.codex/visualizations/2026/10/26/vynx-catalog-release/frontend/public/assets/vendor/remixicon-4.6.0/License';
  const raw = fs.readFileSync(name);
  payload.iconLicense = {base64: raw.toString('base64'), sha256: hash(raw)};
}
if (mode === 'compat') {
  const raw = fs.readFileSync(path.join(root, 'deploy/trial/p3-vynx/compat/20261202-console-header-v1.sql'));
  assert.equal(hash(raw), '3f787ec6874ece411276306cb2c836450953d7de00d4a65bfc2f2e9cd7d0cc51');
  payload.compat = {base64: raw.toString('base64'), sha256: hash(raw)};
}

if (mode === 'add-vynx') {
  const bundle = path.join(root, 'deploy/trial/p3-vynx/artifacts/candidate-20261202-c');
  const manifestRaw = fs.readFileSync(path.join(bundle, 'manifest.json'));
  assert.equal(hash(manifestRaw), '9acc9ca4feb5e85b1381e42de8e204a76196a9084241cc655dcff9d771f2da76');
  const manifest = JSON.parse(manifestRaw);
  assert.equal(manifest.head, '5d1f9cd95339213215cf21358da20859f0f2f558');
  assert.ok(manifest.source_bytes < 32 * 1024 ** 2);
  const result = {};
  function fromBundle(name, destination, expected) {
    const full = path.join(bundle, name);
    assert.ok(!fs.lstatSync(full).isSymbolicLink());
    const raw = fs.readFileSync(full);
    assert.equal(hash(raw), expected);
    result[destination] = {base64: raw.toString('base64'), sha256: expected};
  }
  for (const entry of manifest.files) fromBundle('site/' + entry.path, 'vynx/' + entry.path, entry.sha256);
  for (const entry of manifest.overlays) {
    const dest = {'site/config.php': 'vynx/config.php', 'entry/router.php': 'php-entry/router.php',
      'entry/login.php': 'php-entry/login.php', 'private/read-factory.php': 'source/deploy/trial/p3-vynx/read-factory.php'}[entry.path];
    assert.ok(dest, 'Unexpected Vynx overlay');
    fromBundle(entry.path, dest, entry.sha256);
  }
  for (const name of ['generate_runtime.php', 'synthetic-schema.sql', 'verify_synthetic.php', 'php-staging.ini', 'php-fpm-pool.conf']) {
    const [key, value] = source('deploy/trial/p3-vynx/' + name);
    result[key] = value;
  }
  const raw = fs.readFileSync(path.join(root, 'deploy/trial/p3/nginx.conf'));
  result['source/deploy/trial/p3-vynx/nginx-p3.conf'] = {base64: raw.toString('base64'), sha256: hash(raw)};
  payload.files = result;
  save('vynx-manifest', {at: new Date().toISOString(), source: manifest,
    helperHashes: Object.entries(result).filter(([n]) => n.startsWith('source/')).map(([name, f]) => ({name, sha256: f.sha256}))});
}

if (mode === 'start-core') {
  const built = JSON.parse(fs.readFileSync(path.join(directory, 'build-php-1.json')));
  const budget = JSON.parse(fs.readFileSync(path.join(directory, 'budget-test-1.json')));
  assert.equal(built.php_extensions_verified, true);
  assert.equal(budget.exit, 0);
}

if (mode === 'initialize') {
  const manifest = JSON.parse(fs.readFileSync(path.join(root, 'deploy/trial/artifacts/p3-readonly-20261202-r2/manifest.json')));
  const tested = JSON.parse(fs.readFileSync(path.join(root, 'deploy/trial/artifacts/p3-readonly-20261202-r2/image-tested.json')));
  assert.equal(tested.passed, 367);
  for (const file of backend) assert.equal(files['source/' + file].sha256, manifest.files.find(f => f.name === file).sha256);
  save('approval', {at: new Date().toISOString(), userApprovedIsolatedStack: true, ramMiB: 800,
    diskBytes: 1610612736, tailscalePort: 8086, generationAttemptLimit: 12, productionChanges: false});
}

if (mode === 'budget-test' || mode === 'budget-test-in-api') {
  const image = JSON.parse(fs.readFileSync(path.join(root, 'deploy/trial/p3/images.json'))).api;
  const script = `import base64,json,os,pathlib,shutil,sys,tempfile,runpy
root=pathlib.Path(tempfile.mkdtemp(prefix='p3-budget-test-'));b=root/'backend';b.mkdir()
for item in pathlib.Path('/app').iterdir():
 if item.is_file() and item.suffix=='.py':shutil.copy2(item,b/item.name)
 elif item.name in {'api','core','services','middleware','i18n','utils'}:shutil.copytree(item,b/item.name,ignore=shutil.ignore_patterns('.*','__pycache__'))
for name,item in json.load(sys.stdin)['files'].items():
 raw=base64.b64decode(item['base64']);relative=pathlib.PurePosixPath(name);assert '..' not in relative.parts and not relative.is_absolute()
 target=root/str(relative).removeprefix('source/');target.parent.mkdir(parents=True,exist_ok=True);target.write_bytes(raw)
os.environ.update({'P3_APP_SOURCE':str(b),'SECRET_KEY':'synthetic-p3-budget-key-not-for-deploy','DEFAULT_AGENT_ID':'agt_2026120200a3','AGENT_ID_FILE':str(root/'id'),'SECRET_KEY_FILE':str(root/'secret'),'DATABASE_URL':'sqlite:///'+str(root/'unused.db')})
sys.path.insert(0,str(b));sys.argv=['test_budget.py'];runpy.run_path(str(root/'deploy/trial/p3/test_budget.py'),run_name='__main__')`;
  const prefix = mode === 'budget-test-in-api' ? 'sudo -n docker exec -i meow-p3-api python -I'
    : `sudo -n docker run --rm -i --network none --read-only --user 999:999 --memory 192m --memory-swap 192m --cpus .5 --pids-limit 64 --cap-drop ALL --log-driver none --tmpfs /tmp:rw,size=48m,mode=1777 --entrypoint python ${image} -I`;
  const command = `${prefix} -c "exec(__import__('base64').b64decode('${Buffer.from(script).toString('base64')}'))"`;
  const result = ssh(command, JSON.stringify(payload), 120000);
  const output = (result.stdout || '') + (result.stderr || '');
  save('budget-test', {at: new Date().toISOString(), exit: result.status, output, modelCalls: 0});
  assert.equal(result.status, 0, output.slice(-2000));
  assert.match(output, /Ran 6 tests/);
  assert.match(output, /\bOK\b/);
  console.log(JSON.stringify({budgetTests: 6, modelCalls: 0, productionChanges: false}));
} else {
  const loader = "import io,json,sys; v=json.load(sys.stdin); sys.stdin=io.StringIO(json.dumps(v['payload'])); exec(compile(v['code'],'p3_control','exec'))";
  const command = `sudo -n python3 -c "exec(__import__('base64').b64decode('${Buffer.from(loader).toString('base64')}'))"`;
  const result = ssh(command, JSON.stringify({code, payload}), mode === 'build-php' ? 650000 : 240000);
  let report;
  try { report = JSON.parse(result.stdout.trim()); }
  catch {
    save(mode, {at: new Date().toISOString(), exit: result.status, transportError: result.error?.code || null,
      report: 'No safe JSON report; raw output suppressed'});
    throw Error('P3 staging step returned no safe report; transport=' + (result.error?.code || result.status));
  }
  save(mode, {at: new Date().toISOString(), controlSha256: hash(code), exit: result.status, ...report});
  console.log(JSON.stringify(report));
  assert.equal(result.status, 0, 'P3 staging step stopped; do not bypass its guard');
}
