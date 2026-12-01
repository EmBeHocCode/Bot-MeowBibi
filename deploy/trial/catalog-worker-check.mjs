// Offline deployment checks only. No production writes, app data or model calls.
import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const previous = path.join(root, 'deploy/trial/artifacts/catalog-chat-20261202');
const mode = process.argv[2];
const isReference = mode.endsWith('-reference');
const action = isReference ? mode.slice(0, -10) : mode;
const directory = path.join(root, 'deploy/trial/artifacts', isReference ? 'catalog-reference-20261202' : 'catalog-worker-20261202');
assert.ok(['receiver', 'api', 'package'].includes(action), 'Only offline checks/local packaging are supported');
fs.mkdirSync(directory, {recursive: true});
assert.ok(!fs.existsSync(path.join(directory, mode + '-tested.json')), 'Evidence already exists; inspect it');
const image = JSON.parse(fs.readFileSync(path.join(previous, 'manifest.json'))).image;
const hash = bytes => createHash('sha256').update(bytes).digest('hex');
const scriptFiles = ['deploy/trial/catalog_receiver.py', 'deploy/trial/catalog_receiver_checks.py',
  'deploy/trial/receive_catalog.sh', 'backend/services/vynx_catalog.py'];
if (action === 'package') {
  assert.ok(!fs.existsSync(path.join(directory, 'manifest.json')), 'Revised package already frozen');
  const old = JSON.parse(fs.readFileSync(path.join(previous, 'manifest.json')));
  const api = JSON.parse(fs.readFileSync(path.join(directory, isReference ? 'api-reference-tested.json' : 'api-tested.json')));
  const receiver = JSON.parse(fs.readFileSync(path.join(directory, isReference ? 'receiver-reference-tested.json' : 'receiver-tested.json')));
  assert.equal(api.passed, isReference ? 429 : 425);
  assert.equal(receiver.passed, 15);
  assert.equal(api.user, '999:999');
  for (const checked of [api, receiver]) {
    for (const file of checked.files) {
      assert.equal(hash(fs.readFileSync(path.join(root, file.path))), file.sha256, 'Post-test drift: ' + file.path);
    }
  }
  const files = [...new Set([...old.files.map(file => file.path), ...scriptFiles])];
  const bundle = path.join(directory, 'bundle');
  fs.mkdirSync(bundle);
  for (const file of files) {
    const target = path.join(bundle, file);
    fs.mkdirSync(path.dirname(target), {recursive: true});
    fs.copyFileSync(path.join(root, file), target);
  }
  const imageTag = 'basjoo-trial-backend:' + (isReference ? 'catalog-reference-20261202' : 'catalog-worker-20261202');
  const compose = fs.readFileSync(path.join(previous, 'bundle/deploy/trial/compose.yaml'), 'utf8');
  assert.equal(compose.split(old.imageTag).length, 2, 'Unexpected old image reference');
  fs.writeFileSync(path.join(bundle, 'deploy/trial/compose.yaml'), compose.replace(old.imageTag, imageTag));
  const dockerfile = `FROM ${isReference ? 'basjoo-trial-backend:support-sprint-20261201' : image}\n`
    + old.selected.map(file => `COPY ${file} /app/${file.slice(8)}`).join('\n') + '\n';
  fs.writeFileSync(path.join(bundle, 'Dockerfile.catalog-worker'), dockerfile);
  const allFiles = [...files, 'deploy/trial/compose.yaml', 'Dockerfile.catalog-worker'];
  const archive = path.join(directory, isReference ? 'catalog-reference.tgz' : 'catalog-worker.tgz');
  const packed = spawnSync('tar', ['-czf', archive, '-C', bundle, ...allFiles], {encoding: 'utf8', windowsHide: true});
  assert.equal(packed.status, 0, 'Revised scoped package failed');
  const manifest = {at: new Date().toISOString(), image, imageTag, baselineCurrent: old.current,
    selectedRuntime: old.selected, selectedTransport: ['deploy/trial/catalog_receiver.py', 'deploy/trial/receive_catalog.sh'],
    catalogDirectory: {uid: 1000, gid: 999, mode: '0750'}, catalogFile: {uid: 1000, gid: 999, mode: '0640'},
    receiverUser: '1000:999', readerUser: '999:999', oldApplicationUserUnchanged: true,
    archiveBytes: fs.statSync(archive).size, archiveSha256: hash(fs.readFileSync(archive)),
    estimatedAdditionalDiskBytes: 100 * 1024 ** 2, providerCalls: 0, modelCalls: 0,
    expectedTests: isReference ? 429 : 425,
    finalBuiltImageTests: 'NOT RUN; requires approved upload/build', productionChanged: false,
    files: allFiles.map(file => ({path: file, sha256: hash(fs.readFileSync(path.join(bundle, file)))})),
  };
  fs.writeFileSync(path.join(directory, 'manifest.json'), JSON.stringify(manifest, null, 2), {flag: 'wx'});
  console.log(JSON.stringify({archiveBytes: manifest.archiveBytes, runtime: manifest.selectedRuntime,
    transport: manifest.selectedTransport, estimatedAdditionalDiskBytes: manifest.estimatedAdditionalDiskBytes,
    productionChanged: false, finalBuiltImageTests: manifest.finalBuiltImageTests}, null, 2));
  process.exit(0);
}
let files, bootstrap, user;
if (action === 'receiver') {
  files = scriptFiles.filter(name => !name.endsWith('.sh'));
  // Root is required only for switching identities in the synthetic Linux fixture.
  // This container has no host/production mounts and no network.
  user = '0:0';
  bootstrap = `import base64,json,pathlib,sys,tempfile,unittest,importlib.util,os
assert os.getuid()==0
p=pathlib.Path(tempfile.mkdtemp(prefix='catalog-permissions-offline-'))
for name,data in json.load(sys.stdin).items(): (p/pathlib.Path(name).name).write_bytes(base64.b64decode(data))
sys.path.insert(0,str(p))
spec=importlib.util.spec_from_file_location('catalog_receiver_checks',p/'catalog_receiver_checks.py')
m=importlib.util.module_from_spec(spec);spec.loader.exec_module(m)
suite=unittest.defaultTestLoader.loadTestsFromModule(m)
result=unittest.TextTestRunner(verbosity=2).run(suite)
assert result.testsRun==15 and not result.skipped and result.wasSuccessful()
print('15 passed, 0 failed, 0 skipped; actual UID999 reader and UID1001 denial exercised')
`;
} else {
  const old = JSON.parse(fs.readFileSync(path.join(previous, 'manifest.json')));
  const changed = new Set(['backend/services/vynx_catalog.py', 'backend/services/reply_guidance.py',
    'backend/tests/test_vynx_catalog.py', 'backend/tests/test_vynx_catalog_chat.py']);
  files = old.files.map(item => item.path);
  for (const item of old.files) {
    if (!changed.has(item.path)) {
      assert.equal(hash(fs.readFileSync(path.join(root, item.path))), item.sha256, 'Unexpected candidate drift: ' + item.path);
    }
  }
  const tests = files.filter(name => /backend\/tests\/test_.*\.py$/.test(name)).map(name => name.slice(8));
  user = '999:999';
  bootstrap = `import base64,json,pathlib,shutil,tempfile,sys,runpy,os
assert os.getuid()==999 and os.getgid()==999
p=pathlib.Path(tempfile.mkdtemp(prefix='catalog-worker-api-'));b=p/'backend';b.mkdir()
suffixes={'.py','.json','.po','.mo','.ini'};dirs={'api','core','services','middleware','i18n','tests','utils'}
def ignore(directory,names):
 return [n for n in names if n.startswith('.') or n=='__pycache__' or pathlib.Path(directory,n).is_symlink() or (pathlib.Path(directory,n).is_file() and pathlib.Path(n).suffix not in suffixes)]
for x in pathlib.Path('/app').iterdir():
 if x.is_symlink(): continue
 if x.is_file() and (x.suffix=='.py' or x.name=='pytest.ini'): shutil.copy2(x,b/x.name)
 elif x.is_dir() and x.name in dirs: shutil.copytree(x,b/x.name,ignore=ignore)
for name,data in json.load(sys.stdin).items():
 assert not pathlib.PurePosixPath(name).is_absolute() and '..' not in pathlib.PurePosixPath(name).parts
 target=p/name;target.parent.mkdir(parents=True,exist_ok=True);target.write_bytes(base64.b64decode(data))
runner=p/'deploy/trial/run-support-offline.py'
sys.argv=[str(runner)]+${JSON.stringify(tests)}
runpy.run_path(str(runner),run_name='__main__')
`;
}
const payload = Object.fromEntries(files.map(name => [name, fs.readFileSync(path.join(root, name)).toString('base64')]));
const code = `exec(__import__('base64').b64decode('${Buffer.from(bootstrap).toString('base64')}'))`;
const command = `sudo -n docker run --rm -i --network none --read-only --log-driver none --user ${user} `
  + '--cpus .5 --memory 640m --memory-swap 768m --pids-limit 128 --security-opt no-new-privileges '
  + '--tmpfs /tmp:rw,size=384m,mode=1777 --tmpfs /app/data:rw,size=16m,mode=1777 '
  + `--entrypoint python ${image} -I -c "${code}"`;
const result = spawnSync('ssh', ['-o', 'BatchMode=yes', '-o', 'StrictHostKeyChecking=yes',
  '-o', 'ConnectTimeout=10', 'meow-aws', command], {input: JSON.stringify(payload), encoding: 'utf8',
  windowsHide: true, timeout: 600000, maxBuffer: 3 * 1024 * 1024});
const output = (result.stdout || '') + (result.stderr || '');
fs.writeFileSync(path.join(directory, mode + '-tests-' + Date.now() + '.txt'), output, {flag: 'wx'});
console.log(output);
assert.equal(result.status, 0, 'Offline worker check failed; production unchanged');
assert.match(output, action === 'receiver' ? /15 passed, 0 failed, 0 skipped/ : (isReference ? /429 passed/ : /425 passed/));
assert.doesNotMatch(output, /\b[1-9]\d* (?:failed|skipped)\b/);
fs.writeFileSync(path.join(directory, mode + '-tested.json'), JSON.stringify({at: new Date().toISOString(),
  passed: action === 'receiver' ? 15 : (isReference ? 429 : 425), image, user, network: 'none', productionMounts: false,
  productionChanged: false, modelCalls: 0, providerCalls: 0,
  files: [...new Set([...files, ...scriptFiles])].map(name => ({path: name, sha256: hash(fs.readFileSync(path.join(root, name)))})),
}, null, 2), {flag: 'wx'});
