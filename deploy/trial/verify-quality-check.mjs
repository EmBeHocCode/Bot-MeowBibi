import fs from 'node:fs';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const iteration = process.argv[2] || 'pass2';
assert.match(iteration, /^pass[1-3]$/);
const dir = path.join(root, 'deploy/trial/artifacts/quality-20261201', iteration);
const manifest = JSON.parse(fs.readFileSync(path.join(dir, 'manifest.json'), 'utf8'));
for (const file of manifest.files) {
  assert.equal(createHash('sha256').update(fs.readFileSync(path.join(root, file.path))).digest('hex'), file.sha256,
    'Current source differs from tested candidate: ' + file.path);
}
assert.match(fs.readFileSync(path.join(dir, 'backend-tests.txt'), 'utf8'), /269 passed/);
const expected = JSON.parse(fs.readFileSync(path.join(root, 'deploy/trial/artifacts/b5-20261201/live.json'), 'utf8')).after;
const names = ['backend', 'web', 'redis', 'qdrant', 'local-embed', 'crawler'].map(name => 'basjoo-trial-' + name + '-1');
const format = '{"name":{{json .Name}},"id":{{json .Id}},"image":{{json .Config.Image}},"health":{{json .State.Health.Status}},"mounts":{{json .Mounts}}}';
const current = spawnSync('ssh', ['-o', 'BatchMode=yes', '-o', 'ConnectTimeout=15', 'meow-aws',
  `sudo -n docker --host unix:///var/run/docker.sock inspect ${names.join(' ')} --format '${format}'`],
  { encoding: 'utf8', timeout: 60000 });
assert.equal(current.status, 0);
assert.deepEqual(current.stdout.trim().split('\n').map(line => JSON.parse(line)), expected, 'Runtime changed during offline tests');
const temps = spawnSync('ssh', ['-o', 'BatchMode=yes', 'meow-aws',
  "sudo -n docker --host unix:///var/run/docker.sock ps --filter name=basjoo-b4-test --format '{{.Names}}'"], { encoding: 'utf8', timeout: 30000 });
assert.equal(temps.status, 0);
assert.equal(temps.stdout.trim(), '', 'A disposable test service is still running');
const nav = JSON.parse(fs.readFileSync(path.join(root, 'backend/services/vynx_navigation.json'), 'utf8'));
const source = JSON.parse(fs.readFileSync(path.join(root, 'deploy/trial/artifacts/b3-20261201/seed.json'), 'utf8'));
assert.deepEqual([...new Set(nav.paths)].sort(), [...new Set([...source.records.map(record => record.path), '/policies/payment-refund'])].sort());
for (const item of Object.values(nav.shortcuts)) {
  assert.ok(nav.paths.includes(item.path));
  for (const label of [item.vi, item.en]) {
    assert.equal(label.normalize('NFC'), label);
    assert.ok(!/\uFFFD|[\p{L}]\?[\p{L}]/u.test(label));
  }
}
const report = { at: new Date().toISOString(), backendTests: 269, verifiedRuntimeSourceAndTestFiles: manifest.files.length,
  unchangedHealthyContainers: expected.length, disposableTestServicesRemaining: 0,
  registryPaths: nav.paths.length, noNewModelCallsMade: true, deployed: false,
  guardDefault: 'disabled; explicit server agent selection required',
  remainingAcceptance: 'Real Gemini/browser acceptance after an explicitly approved trial deployment; model quality is not fully accepted.' };
fs.writeFileSync(path.join(dir, 'verification.json'), JSON.stringify(report, null, 2));
console.log(JSON.stringify(report));
