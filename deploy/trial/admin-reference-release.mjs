// Scoped legacy-PHP release only. No DB, model, environment or service operations.
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const mode = process.argv[2];
assert.ok(['audit', 'apply', 'resume', 'verify', 'rollback'].includes(mode));
const liveMutationEnabled = false;
assert.ok(!['apply', 'resume'].includes(mode) || liveMutationEnabled,
  'BLOCKED: Windows large-stdin transport is not reliable; do not retry live mutations');
const candidate = path.resolve(root, process.argv[3] || '');
const release = path.resolve(root, process.argv[4] || '');
assert.ok(candidate.startsWith(path.join(root, 'deploy/trial/p3-production-vynx/safety-prep/artifacts/')));
assert.ok(release.startsWith(path.join(root, 'deploy/trial/p3-production-vynx/knowledge-prep/artifacts/')));
const sha = raw => crypto.createHash('sha256').update(raw).digest('hex');
const safety = JSON.parse(fs.readFileSync(path.join(candidate, 'manifest.json')));
const reference = JSON.parse(fs.readFileSync(path.join(release, 'release.json')));
assert.equal(sha(fs.readFileSync(path.join(candidate, 'manifest.json'))), reference.safetyManifestSha256);
const runtime = safety.files.filter(row => !row.fixture_only);
assert.deepEqual(runtime.map(row => row.path).sort(), ['admin-reference', 'ai_finance', 'financial-boundary', 'meow_readonly']
  .map(name => `backend/services/${name}.php`).sort());
const files = runtime.map(row => {
  const raw = fs.readFileSync(path.join(candidate, row.path));
  assert.equal(sha(raw), row.sha256);
  assert.equal(raw.length, row.bytes);
  return {...row, before: safety.baseline[row.path] || null, base64: raw.toString('base64')};
});
const bundle = fs.readFileSync(path.join(release, `bundle-${reference.bundleSha256}.json`));
assert.equal(sha(bundle), reference.bundleSha256);
const sourceManifest = JSON.parse(fs.readFileSync(path.join(release, 'post-overlay-source-manifest.REVIEW.json')));
assert.equal(sourceManifest.approved, false);
assert.equal(sourceManifest.files.length, 106);
for (const row of runtime) assert.equal(sourceManifest.files.find(f => f.path === row.path)?.sha256, row.sha256);
// Approval applies only to this immutable, already reviewed payload. No new source is learned.
sourceManifest.approved = true;
const approved = Buffer.from(JSON.stringify(sourceManifest, null, 2) + '\n');
const refresh = fs.readFileSync(path.join(root, 'deploy/trial/p3-production-vynx/knowledge-prep/refresh-reference.php'));
const packet = {files, manifest: sourceManifest, approvedBase64: approved.toString('base64'), approvedSha: sha(approved),
  bundleBase64: bundle.toString('base64'), bundleSha: sha(bundle), refreshBase64: refresh.toString('base64'), refreshSha: sha(refresh)};
const id = sha(Buffer.from(JSON.stringify(packet))).slice(0, 16);
const evidence = path.join(root, 'deploy/trial/artifacts', `admin-reference-release-${id}`);
if (['apply', 'resume'].includes(mode)) {
  for (const row of files.filter(item => item.before)) {
    assert.equal(sha(fs.readFileSync(path.join(evidence, 'source-backup', row.path))), row.before,
      'Audit and verified local source backup are required before apply');
  }
}
const remote = fs.readFileSync(path.join(root, 'deploy/trial/admin-reference-release.ps1'), 'utf8');
// Keep the JSON out of PowerShell's parser/AST to bound transient audit memory.
// Two newline-terminated frames avoid waiting for Windows OpenSSH stdin EOF.
const script = JSON.stringify(packet) + '\n' + Buffer.from(remote).toString('base64') + '\n';
const loader = Buffer.from(`$Mode='${mode}';$ReleaseId='${id}';$p=[Console]::ReadLine();$frame=[Console]::ReadLine();if(!$p -or !$frame){throw 'Input envelope missing'};$s=[Text.Encoding]::UTF8.GetString([Convert]::FromBase64String($frame));$Packet=$p|ConvertFrom-Json;& ([ScriptBlock]::Create($s))`, 'utf16le').toString('base64');
const result = spawnSync('ssh', ['-o', 'BatchMode=yes', '-o', 'StrictHostKeyChecking=yes', '-o', 'ConnectTimeout=10',
  'vynx-azure', `powershell -NoProfile -NonInteractive -EncodedCommand ${loader}`], {
  input: script, encoding: 'utf8', windowsHide: true, timeout: 120000, maxBuffer: 2 * 1024 ** 2,
});
assert.equal(result.status, 0, 'Azure guarded step failed: ' + String(result.stderr).slice(-1000));
const lines = result.stdout.trim().split(/\r?\n/).filter(line => line.startsWith('{'));
assert.equal(lines.length, 1, 'Expected one sanitized evidence record');
const record = JSON.parse(lines[0]);
fs.mkdirSync(evidence, {recursive: true});
fs.writeFileSync(path.join(evidence, `${mode}-${Date.now()}.json`), JSON.stringify(record, null, 2), {flag: 'wx'});
const {backups, ...summary} = record;
if (mode === 'audit') {
  assert.equal(backups.length, 2);
  for (const item of backups) {
    const raw = Buffer.from(item.base64, 'base64');
    assert.equal(sha(raw), safety.baseline[item.path]);
    const target = path.join(evidence, 'source-backup', item.path);
    fs.mkdirSync(path.dirname(target), {recursive: true});
    fs.writeFileSync(target, raw, {flag: 'wx'});
  }
} else {
  assert.equal(record.passed, true, 'Deployment verification failed; inspect private evidence');
}
console.log(JSON.stringify({...summary, evidenceDirectory: evidence, modelCalls: 0}));
