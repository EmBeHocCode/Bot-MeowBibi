import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const output = path.join(root, 'deploy/trial/artifacts/b4p2-20261201');
const ready = path.join(output, 'ready');
const hash = file => createHash('sha256').update(fs.readFileSync(file)).digest('hex');
const base = path.join(root, 'deploy/trial/artifacts/b4p1-20261201/basjoo-b4p1-20261201.tgz');
assert.equal(hash(base), '14a8e6bb47809fb096eac394f57f89deff1cfa66c090a80b346c72d3ec79ca37');
assert.ok(!fs.existsSync(ready), 'Candidate already exists');
fs.mkdirSync(ready, { recursive: true });
assert.equal(spawnSync('tar', ['-xzf', base, '-C', ready]).status, 0);
const changed = ['backend/static/sdk.js', 'widget/src/BasjooWidget.tsx', 'widget/tests/unit/vietnamese.test.ts'];
for (const file of changed) fs.copyFileSync(path.join(root, file), path.join(ready, file));
for (const file of ['backend/api/v1/endpoints.py', 'backend/services/reply_guidance.py', 'backend/tests/test_reply_guidance_prompt.py']) {
  assert.equal(hash(path.join(ready, file)), hash(path.join(root, file)), 'Reviewed backend drift');
}
const compose = path.join(ready, 'deploy/trial/compose.yaml');
const previous = fs.readFileSync(compose, 'utf8');
assert.equal(previous.split('image: basjoo-trial-backend:b4p1-20261201').length, 2);
fs.writeFileSync(compose, previous.replace('image: basjoo-trial-backend:b4p1-20261201', 'image: basjoo-trial-backend:b4p2-20261201'));
fs.writeFileSync(path.join(ready, 'deploy/trial/b4p2-backend.Dockerfile'),
  'FROM basjoo-trial-backend:b4p1-20261201\nCOPY --chown=basjoo:basjoo backend/static/sdk.js /app/static/sdk.js\n');
const archive = path.join(output, 'basjoo-b4p2-20261201.tgz');
assert.equal(spawnSync('tar', ['-czf', archive, '.'], { cwd: ready }).status, 0);
fs.writeFileSync(path.join(output, 'manifest.json'), JSON.stringify({ changed, archiveHash: hash(archive) }, null, 2));
console.log(JSON.stringify({ archive, bytes: fs.statSync(archive).size, sha256: hash(archive), changed }));
