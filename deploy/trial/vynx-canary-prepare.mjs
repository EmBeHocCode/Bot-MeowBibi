import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const directory = path.join(root, 'deploy/trial/artifacts/vynx-canary-20261201');
assert.ok(!fs.existsSync(directory), 'Backup already exists; do not overwrite');
const files = ['backend/services/support_ai.php', 'backend/controllers/public/support_chat.php',
  'frontend/public/assets/js/landing-support-chat.js'];
const expected = ['3c4af29ce6e4b06c4b428bd7971aefd8c1d8f2b87c46c954f938f9f201d1206e',
  '45299220eeb043e21588b5c23c3b6bfbd851000c0e384cb474202e323fa62072',
  '29b70a186cbc9f6189cae6ce84f65a81ddc7bebb93fa1c5b8f4adeb01e234baf'];
for (const [index, file] of files.entries()) {
  const target = path.join(directory, 'before', file);
  fs.mkdirSync(path.dirname(target), { recursive: true });
  const copy = spawnSync('scp', ['-o', 'BatchMode=yes', `vynx-azure:C:/Sites/VynxCloud/${file}`, target],
    { encoding: 'utf8', timeout: 30000, windowsHide: true });
  assert.equal(copy.status, 0, 'Source backup failed');
  assert.equal(createHash('sha256').update(fs.readFileSync(target)).digest('hex'), expected[index], 'Live source changed; re-review');
}
fs.writeFileSync(path.join(directory, 'before.json'), JSON.stringify({ at: new Date().toISOString(),
  files: files.map((file, index) => ({ file, sha256: expected[index] })),
  scope: 'Only support canary; no secrets, DB or customer data backed up' }, null, 2));
console.log(JSON.stringify({ backedUpSourceFiles: files.length, directory }));
