import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const output = path.join(root, 'deploy/trial/artifacts/timezone-20261201');
const ready = path.join(output, 'ready');
fs.mkdirSync(ready, { recursive: true });
const base = path.join(root, 'deploy/trial/artifacts/b2-20261201/basjoo-b2-20261201-ready.tgz');
function run(command, args, cwd) {
  const r = spawnSync(command, args, { cwd, encoding: 'utf8', maxBuffer: 1024 * 1024 });
  assert.equal(r.status, 0, command + ' failed');
  return r.stdout;
}
run('tar', ['-xzf', base, '-C', ready]);
const changed = ['frontend-nextjs/src/views/Sessions.tsx', 'frontend-nextjs/src/utils/chatTime.ts',
  'frontend-nextjs/tests/unit/chatTime.test.ts', 'frontend-nextjs/tests/unit/Sessions.timestamps.test.tsx'];
function enumerate(dir, prefix = '') {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap(e => e.isDirectory()
    ? enumerate(path.join(dir, e.name), prefix + e.name + '/') : [prefix + e.name]);
}
const normalized = file => fs.readFileSync(file, 'utf8').replace(/\r\n/g, '\n');
for (const file of enumerate(path.join(ready, 'frontend-nextjs/src'))) {
  const name = 'frontend-nextjs/src/' + file;
  if (!changed.includes(name)) assert.equal(normalized(path.join(ready, name)), normalized(path.join(root, name)), 'Unrelated frontend source drift: ' + name);
}
for (const file of ['frontend-nextjs/package.json', 'frontend-nextjs/package-lock.json', 'frontend-nextjs/vite.config.ts']) {
  assert.equal(normalized(path.join(ready, file)), normalized(path.join(root, file)), 'Build inputs drift');
}
for (const file of changed) {
  fs.mkdirSync(path.dirname(path.join(ready, file)), { recursive: true });
  fs.copyFileSync(path.join(root, file), path.join(ready, file));
}
const composeFile = path.join(ready, 'deploy/trial/compose.yaml');
let compose = fs.readFileSync(composeFile, 'utf8');
assert.equal((compose.match(/image: basjoo-trial-web:b2-20261201/g) || []).length, 1);
compose = compose.replace('image: basjoo-trial-web:b2-20261201', 'image: basjoo-trial-web:time-20261201');
fs.writeFileSync(composeFile, compose);
fs.cpSync(path.join(output, 'dist'), path.join(ready, 'deploy/trial/web/dist'), { recursive: true });
fs.writeFileSync(path.join(ready, 'deploy/trial/timezone.Dockerfile'),
  'FROM basjoo-trial-web:b2-20261201\nCOPY deploy/trial/web/dist /usr/share/nginx/html\n');
fs.writeFileSync(path.join(ready, 'deploy/trial/compose.rollback-timezone.yaml'), 'services:\n  web:\n    image: basjoo-trial-web:b2-20261201\n');
const hash = file => createHash('sha256').update(fs.readFileSync(file)).digest('hex');
const files = enumerate(ready).map(name => ({ path: name, sha256: hash(path.join(ready, name)), bytes: fs.statSync(path.join(ready, name)).size }));
assert.ok(!files.some(f => /(?:^|\/)(?:\.env$|\.trial-login|node_modules|data\/|\.git\/)/.test(f.path)), 'Unsafe source archive');
fs.writeFileSync(path.join(output, 'manifest.json'), JSON.stringify({ files, changed }, null, 2));
const archive = path.join(output, 'basjoo-time-20261201.tgz');
run('tar', ['-czf', archive, '.'], ready);
console.log(JSON.stringify({ archive, bytes: fs.statSync(archive).size, sha256: hash(archive), files: files.length, changed }));
