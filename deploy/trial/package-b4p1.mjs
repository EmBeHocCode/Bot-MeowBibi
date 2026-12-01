import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const output = path.join(root, 'deploy/trial/artifacts/b4p1-20261201');
const ready = path.join(output, 'ready');
const hash = file => createHash('sha256').update(fs.readFileSync(file)).digest('hex');
const base = path.join(root, 'deploy/trial/artifacts/b4-20261201/basjoo-b4-20261201.tgz');
assert.equal(hash(base), 'a58c70e3e1eaf6c37428b60b960512c9c88f1c8abf47ecbcfcffde250568ca24');
const refresh = process.argv.includes('--refresh-local-candidate');
if (refresh) {
  const previousManifest = JSON.parse(fs.readFileSync(path.join(output, 'manifest.json'), 'utf8'));
  assert.equal(hash(path.join(output, 'basjoo-b4p1-20261201.tgz')), previousManifest.archiveHash);
  for (const file of previousManifest.files) assert.equal(hash(path.join(ready, file.path)), file.sha256);
} else {
  assert.ok(!fs.existsSync(ready), 'Candidate already exists; do not overwrite');
  fs.mkdirSync(ready, { recursive: true });
  assert.equal(spawnSync('tar', ['-xzf', base, '-C', ready]).status, 0);
}
const changed = ['backend/api/v1/endpoints.py', 'backend/services/reply_guidance.py', 'backend/tests/test_reply_guidance_prompt.py'];
for (const file of changed) fs.copyFileSync(path.join(root, file), path.join(ready, file));
const compose = path.join(ready, 'deploy/trial/compose.yaml');
const previous = fs.readFileSync(compose, 'utf8');
if (!refresh) {
  assert.equal(previous.split('image: basjoo-trial-backend:b4-20261201').length, 2);
  fs.writeFileSync(compose, previous.replace('image: basjoo-trial-backend:b4-20261201', 'image: basjoo-trial-backend:b4p1-20261201'));
} else assert.equal(previous.split('image: basjoo-trial-backend:b4p1-20261201').length, 2);
fs.writeFileSync(path.join(ready, 'deploy/trial/b4p1-backend.Dockerfile'),
  'FROM basjoo-trial-backend:b4-20261201\nCOPY --chown=basjoo:basjoo backend/api/v1/endpoints.py /app/api/v1/endpoints.py\n' +
  'COPY --chown=basjoo:basjoo backend/services/reply_guidance.py /app/services/reply_guidance.py\n');
const archive = path.join(output, 'basjoo-b4p1-20261201.tgz');
assert.equal(spawnSync('tar', ['-czf', archive, '.'], { cwd: ready }).status, 0);
fs.writeFileSync(path.join(output, 'manifest.json'), JSON.stringify({ changed, files: changed.map(name => ({path: name,
  sha256: hash(path.join(ready, name))})), archiveHash: hash(archive) }, null, 2));
console.log(JSON.stringify({ archive, bytes: fs.statSync(archive).size, sha256: hash(archive), changed }));
