import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const directory = path.join(root, 'deploy/trial/artifacts/quality-release-20261201');
const ready = path.join(directory, 'ready');
const hash = file => createHash('sha256').update(fs.readFileSync(file)).digest('hex');
const tested = JSON.parse(fs.readFileSync(path.join(root, 'deploy/trial/artifacts/quality-20261201/pass3/manifest.json'), 'utf8'));
const base = path.join(root, 'deploy/trial/artifacts/b4p2-20261201/basjoo-b4p2-20261201.tgz');
assert.equal(hash(base), 'eee27efccbfd69a40109a75280bb81921cdeaa169fdb0d9c06867bc7ccce8406');
assert.match(fs.readFileSync(path.join(root, 'deploy/trial/artifacts/quality-20261201/pass3/backend-tests.txt'), 'utf8'), /269 passed/);
assert.ok(!fs.existsSync(ready), 'Immutable release directory already exists');
fs.mkdirSync(ready, { recursive: true });
assert.equal(spawnSync('tar', ['-xzf', base, '-C', ready]).status, 0);
for (const file of tested.files) {
  assert.equal(hash(path.join(root, file.path)), file.sha256, 'Tested source drift: ' + file.path);
  fs.mkdirSync(path.dirname(path.join(ready, file.path)), { recursive: true });
  fs.copyFileSync(path.join(root, file.path), path.join(ready, file.path));
}
const runtime = tested.files.filter(file => !file.path.startsWith('backend/tests/'));
assert.equal(runtime.length, 5);
const compose = path.join(ready, 'deploy/trial/compose.yaml');
let yaml = fs.readFileSync(compose, 'utf8');
assert.equal(yaml.split('image: basjoo-trial-backend:b4p2-20261201').length, 2);
assert.equal(yaml.split('      LOG_LEVEL: INFO').length, 2);
yaml = yaml.replace('image: basjoo-trial-backend:b4p2-20261201', 'image: basjoo-trial-backend:quality-20261201')
  .replace('      LOG_LEVEL: INFO', '      VYNX_CUSTOMER_NAVIGATION_AGENT_IDS: agt_bf652d192eb5\n      LOG_LEVEL: INFO');
fs.writeFileSync(compose, yaml);
fs.copyFileSync(path.join(root, 'deploy/trial/test-b4.sh'), path.join(ready, 'deploy/trial/test-b4.sh'));
fs.copyFileSync(path.join(root, 'deploy/trial/switch-quality-release.sh'), path.join(ready, 'deploy/trial/switch-quality-release.sh'));
fs.writeFileSync(path.join(ready, 'deploy/trial/quality-backend.Dockerfile'),
  'FROM basjoo-trial-backend:b4p2-20261201\n' + runtime.map(file =>
    `COPY --chown=basjoo:basjoo ${file.path} /app/${file.path.slice('backend/'.length)}\n`).join(''));
fs.writeFileSync(path.join(ready, 'deploy/trial/quality-runtime-hashes.json'), JSON.stringify(runtime));
const archive = path.join(directory, 'basjoo-quality-20261201.tgz');
assert.equal(spawnSync('tar', ['-czf', archive, '.'], { cwd: ready }).status, 0);
assert.ok(fs.statSync(archive).size < 6 * 1024 * 1024);
const manifest = { at: new Date().toISOString(), archive: path.basename(archive), sha256: hash(archive),
  bytes: fs.statSync(archive).size, runtime, files: tested.files,
  baseImage: 'sha256:7deea5e240751e6220f23321c06a7e7deb80a27d213bc8c3fd2ebff0feb36451',
  agent: 'agt_bf652d192eb5', tests: 269 };
fs.writeFileSync(path.join(directory, 'manifest.json'), JSON.stringify(manifest, null, 2));
console.log(JSON.stringify(manifest));
