import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import test from 'node:test';

const scanner = fileURLToPath(new URL('./check-publication.mjs', import.meta.url));
function fixture(t) {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'meowbibi-publication-'));
  const initialized = spawnSync('git', ['init', '-q', directory], {windowsHide: true});
  assert.equal(initialized.status, 0);
  t.after(() => {
    const actual = fs.realpathSync(directory);
    assert.equal(path.dirname(actual).toLowerCase(), fs.realpathSync(os.tmpdir()).toLowerCase());
    assert.ok(path.basename(actual).startsWith('meowbibi-publication-'));
    fs.rmSync(actual, {recursive: true, force: false});
  });
  return directory;
}
function scan(directory, ...args) {
  const r = spawnSync(process.execPath, [scanner, ...args], {cwd: directory, encoding: 'utf8', windowsHide: true});
  assert.ok(r.status === 0 || r.status === 1, 'Scanner failed unexpectedly');
  return {status: r.status, report: JSON.parse(r.stdout), output: r.stdout};
}
const fakeKey = ['AI', 'za', '0'.repeat(35)].join('');

test('clean source passes', t => {
  const dir = fixture(t);
  fs.writeFileSync(path.join(dir, 'README.md'), 'Synthetic documentation\n');
  assert.equal(scan(dir).status, 0);
});
test('credential-shaped fixture is rejected without exposing its value', t => {
  const dir = fixture(t);
  fs.writeFileSync(path.join(dir, 'source.js'), 'const synthetic = "' + fakeKey + '";');
  const result = scan(dir);
  assert.equal(result.status, 1);
  assert.equal(result.report.findings[0].rule, 'google-api-key');
  assert.ok(!result.output.includes(fakeKey));
});
test('runtime paths are rejected even without recognizable credentials', t => {
  const dir = fixture(t);
  for (const name of ['.env', 'synthetic.db', 'synthetic.private.json']) {
    fs.writeFileSync(path.join(dir, name), 'synthetic only');
  }
  const result = scan(dir);
  assert.equal(result.status, 1);
  assert.equal(result.report.findings.length, 3);
});
test('ignored runtime file is not included', t => {
  const dir = fixture(t);
  fs.writeFileSync(path.join(dir, '.gitignore'), '.env\n');
  fs.writeFileSync(path.join(dir, '.env'), fakeKey);
  const result = scan(dir);
  assert.equal(result.status, 0);
  assert.equal(result.report.files, 1);
});
test('staged scan checks index bytes, not later working-tree edits', t => {
  const dir = fixture(t);
  const file = path.join(dir, 'source.js');
  fs.writeFileSync(file, 'export const synthetic = true;\n');
  assert.equal(spawnSync('git', ['add', 'source.js'], {cwd: dir, windowsHide: true}).status, 0);
  fs.writeFileSync(file, fakeKey);
  assert.equal(scan(dir, '--staged').status, 0);
  assert.equal(scan(dir).status, 1);
});
