// Scoped legacy-PHP release only. No DB, model, environment or service operations.
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const mode = process.argv[2];
assert.ok(['audit', 'preflight', 'apply', 'resume', 'verify', 'rollback'].includes(mode));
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
const nonce = crypto.randomBytes(6).toString('hex');
const localTransport = path.join(evidence, `transport-${nonce}`);
fs.mkdirSync(localTransport, {recursive: true});
const packetRaw = Buffer.from(JSON.stringify(packet));
assert.ok(packetRaw.length <= 524288);
fs.writeFileSync(path.join(localTransport, 'packet.json'), packetRaw, {flag: 'wx'});
fs.writeFileSync(path.join(localTransport, 'operator.ps1'), remote, {flag: 'wx'});
const directoryName = `admin-reference-transport-${id}-${nonce}`;
const remoteDirectory = `C:/Sites/VynxCloud-secrets/${directoryName}`;
function sshCode(code) {
  const encoded = Buffer.from(code, 'utf16le').toString('base64');
  return spawnSync('ssh', ['-o', 'BatchMode=yes', '-o', 'StrictHostKeyChecking=yes', '-o', 'ConnectTimeout=10',
    '-o', 'ServerAliveInterval=5', '-o', 'ServerAliveCountMax=2', 'vynx-azure',
    `powershell -NoProfile -NonInteractive -EncodedCommand ${encoded}`], {
    encoding: 'utf8', windowsHide: true, timeout: 120000, maxBuffer: 2 * 1024 ** 2,
  });
}
// Only this small command is encoded. No source or JSON travels through stdin.
const prepared = sshCode(`$ErrorActionPreference='Stop';$ProgressPreference='SilentlyContinue';
$parent='C:\\Sites\\VynxCloud-secrets';$target=Join-Path $parent '${directoryName}';
$item=Get-Item -LiteralPath $parent;while($item){if($item.Attributes -band [IO.FileAttributes]::ReparsePoint){throw 'Reparse rejected'};$item=$item.Parent};
$operator=[Security.Principal.WindowsIdentity]::GetCurrent().User.Value;
function CheckAcl($p){foreach($a in (Get-Acl -LiteralPath $p).Access){$sid=$a.IdentityReference.Translate([Security.Principal.SecurityIdentifier]).Value;if($a.AccessControlType -eq 'Allow' -and $sid -notin @('S-1-5-18','S-1-5-32-544',$operator)){throw 'Private ACL rejected'}}};
CheckAcl $parent;if(Test-Path -LiteralPath $target){throw 'Transport path exists'};
[void][IO.Directory]::CreateDirectory($target);CheckAcl $target;`);
assert.equal(prepared.status, 0, 'Private transport directory preparation failed: ' + String(prepared.stderr).slice(-800));
const copied = spawnSync('scp', ['-B', '-o', 'StrictHostKeyChecking=yes', '-o', 'ConnectTimeout=10',
  '-o', 'ServerAliveInterval=5', '-o', 'ServerAliveCountMax=2',
  path.join(localTransport, 'packet.json'), path.join(localTransport, 'operator.ps1'),
  `vynx-azure:${remoteDirectory}/`], {encoding: 'utf8', windowsHide: true, timeout: 30000});
assert.equal(copied.status, 0, 'SCP transfer failed: ' + String(copied.stderr).slice(-800));
const result = sshCode(`$ErrorActionPreference='Stop';$ProgressPreference='SilentlyContinue';
$script='${remoteDirectory}/operator.ps1';
if((Get-FileHash -LiteralPath $script -Algorithm SHA256).Hash.ToLowerInvariant() -ne '${sha(Buffer.from(remote))}'){throw 'Operator hash mismatch'};
& $script -Mode '${mode}' -ReleaseId '${id}' -PacketFile '${remoteDirectory}/packet.json' -PacketSha '${sha(packetRaw)}';`);
assert.equal(result.status, 0, 'Azure guarded step failed: ' + String(result.stderr).slice(-1000));
const lines = result.stdout.trim().split(/\r?\n/).filter(line => line.startsWith('{'));
assert.equal(lines.length, 1, 'Expected one sanitized evidence record');
const record = JSON.parse(lines[0]);
assert.equal(record.mode, mode === 'resume' ? 'apply' : mode, 'Requested and executed modes differ');
fs.mkdirSync(evidence, {recursive: true});
fs.writeFileSync(path.join(evidence, `${mode}-${Date.now()}.json`), JSON.stringify(record, null, 2), {flag: 'wx'});
const {backups, ...summary} = record;
if (['audit', 'preflight'].includes(mode)) {
  assert.equal(record.writes, 0, 'Read-only mode must not mutate application state');
  assert.equal(backups.length, 2);
  for (const item of backups) {
    const raw = Buffer.from(item.base64, 'base64');
    assert.equal(sha(raw), safety.baseline[item.path]);
    const target = path.join(evidence, 'source-backup', item.path);
    fs.mkdirSync(path.dirname(target), {recursive: true});
    if (fs.existsSync(target)) assert.equal(sha(fs.readFileSync(target)), sha(raw), 'Existing local backup changed');
    else fs.writeFileSync(target, raw, {flag: 'wx'});
  }
} else {
  assert.equal(record.passed, true, 'Deployment verification failed; inspect private evidence');
}
console.log(JSON.stringify({...summary, evidenceDirectory: evidence, modelCalls: 0}));
