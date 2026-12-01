import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const iteration = process.argv[2];
assert.ok(/^pass[1-3]$/.test(iteration || ''), 'Choose a bounded candidate iteration');
const directory = path.join(root, 'deploy/trial/artifacts/quality-20261201', iteration);
const overlay = path.join(directory, 'overlay');
assert.ok(!fs.existsSync(overlay), 'Do not overwrite tested source');
fs.mkdirSync(overlay, { recursive: true });
const files = ['backend/config.py', 'backend/api/v1/endpoints.py', 'backend/services/llm_service.py',
  'backend/services/vynx_navigation.py', 'backend/services/vynx_navigation.json',
  'backend/tests/test_vynx_navigation.py', 'backend/tests/test_vynx_navigation_chat.py', 'backend/tests/test_llm_service.py'];
const hash = file => createHash('sha256').update(fs.readFileSync(file)).digest('hex');
for (const file of files) {
  const target = path.join(overlay, file);
  fs.mkdirSync(path.dirname(target), { recursive: true });
  fs.copyFileSync(path.join(root, file), target);
}
const archive = path.join(directory, 'quality-check.tgz');
assert.equal(spawnSync('tar', ['-czf', archive, '.'], { cwd: overlay }).status, 0);
fs.writeFileSync(path.join(directory, 'manifest.json'), JSON.stringify({ files: files.map(file => ({ path: file,
  sha256: hash(path.join(overlay, file)) })), sha256: hash(archive), bytes: fs.statSync(archive).size }, null, 2));
console.log(JSON.stringify({ iteration, archive, bytes: fs.statSync(archive).size, sha256: hash(archive), sourceAndTestFiles: files.length }));
