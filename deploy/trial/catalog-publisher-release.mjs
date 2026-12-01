// Scoped Azure rollout: three approved source files, no provider/model calls.
import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const directory = path.join(root, 'deploy/trial/artifacts/catalog-publisher-20261202');
const candidate = JSON.parse(fs.readFileSync(path.join(directory, 'candidate.json'), 'utf8'));
const source = 'C:/Users/Meow/.codex/visualizations/2026/10/26/vynx-catalog-release';
const web = 'C:\\Sites\\VynxCloud';
const release = 'C:\\ProgramData\\VynxBasjooTrial\\catalog-publisher-20261202';
const mode = process.argv[2];
assert.ok(['prepare', 'stage', 'apply', 'dry-run', 'verify', 'rollback', 'bandwidth-fix', 'bandwidth-verify', 'bandwidth-rollback'].includes(mode));
const existing = 'backend/services/vps_api.php';
const added = candidate.files.map(f => f.path).filter(f => f !== existing);
const hash = bytes => createHash('sha256').update(bytes).digest('hex');
const save = (name, value) => fs.writeFileSync(path.join(directory, name), JSON.stringify({at: new Date().toISOString(), ...value}, null, 2), {flag: 'wx'});
const dependencies = {
  'backend/services/vps_api.php': '32aea1a73e6903afde9ae981bee7eae6806d302fb2fae1072e76faf5d258ce58',
  'backend/services/sales_mode.php': '88a1a134c566a66160815e6d642f9c301cd4cfaa6b6af8db43bb1f9054292ab9',
  'backend/services/hosting_mode.php': '9fc3bafb3641f18215ad5edd92bc18dde88346bba4c34017cf3cb774ec12c45f',
  'backend/services/commerce_stock.php': 'a3317400793cb2366483e7221ca0169bf952fdff02d357f1b3e606bcfa79cc0f',
  'backend/services/meow_readonly.php': '793ca275265da8b5a2a1b4dce0d159f31240c6871844d40a2dde89bddf508f82',
};
const protectedFiles = ['backend/controllers/public/support_chat.php', 'backend/services/support_ai.php',
  'backend/services/basjoo_trial.php', 'backend/services/basjoo_navigation.json', 'frontend/public/assets/js/landing-support-chat.js'];
function remote(script, timeout = 60000) {
  const header = `$ErrorActionPreference='Stop'\n$ProgressPreference='SilentlyContinue'\n$web='${web}'\n$release='${release}'\n`;
  const code = Buffer.from(header + script, 'utf16le').toString('base64');
  const result = spawnSync('ssh', ['-o', 'BatchMode=yes', '-o', 'StrictHostKeyChecking=yes', '-o', 'ConnectTimeout=15',
    'vynx-azure', 'powershell.exe -NoProfile -NonInteractive -EncodedCommand ' + code],
  {encoding: 'utf8', timeout, windowsHide: true, maxBuffer: 1024 * 1024});
  assert.equal(result.status, 0, 'Scoped Azure step failed: ' + String(result.stderr).slice(-1500));
  return result.stdout.trim();
}
function copy(args) {
  const result = spawnSync('scp', ['-o', 'BatchMode=yes', '-o', 'StrictHostKeyChecking=yes', ...args],
    {encoding: 'utf8', timeout: 60000, windowsHide: true});
  assert.equal(result.status, 0, 'Source-only copy failed');
}
const identity = '$agent=\'agt_bf652d192eb5\'\n$workspace=1\n';
// Workspace 1 is a preview placeholder ONLY. No snapshot is written or activated.
if (mode === 'prepare') {
  assert.ok(!fs.existsSync(path.join(directory, 'prepared.json')), 'Backup already prepared');
  const result = JSON.parse(remote(`
if(Test-Path -LiteralPath $release){throw 'Release directory exists; inspect instead of overwriting'}
if((Get-PSDrive C).Free -lt 104857600){throw 'Insufficient disk for source backup'}
foreach($dir in @($web,(Join-Path $web 'backend/services'),(Join-Path $web 'scripts'))){
 if((Get-Item -LiteralPath $dir).Attributes -band [IO.FileAttributes]::ReparsePoint){throw 'Unexpected source reparse point'}
}
$expected=ConvertFrom-Json '${JSON.stringify(dependencies)}'
$sha=[Security.Cryptography.SHA256]::Create()
foreach($prop in $expected.PSObject.Properties){
 $text=[IO.File]::ReadAllText((Join-Path $web $prop.Name)).Replace(([string][char]13+[char]10),[string][char]10)
 $hash=([BitConverter]::ToString($sha.ComputeHash([Text.Encoding]::UTF8.GetBytes($text)))).Replace('-','').ToLowerInvariant()
 if($hash -ne $prop.Value){throw 'Dependency drift; refusing source overwrite'}
}
foreach($file in @('${added.join("','")}')){if(Test-Path -LiteralPath (Join-Path $web $file)){throw 'New source destination already exists'}}
if(!(Test-Path -LiteralPath 'C:\\Tools\\php82\\php.exe' -PathType Leaf)){throw 'Expected PHP runtime unavailable'}
$protected=@()
foreach($file in @('${protectedFiles.join("','")}')){
 $protected+=@{file=$file;sha256=(Get-FileHash -LiteralPath (Join-Path $web $file) -Algorithm SHA256).Hash.ToLowerInvariant()}
}
New-Item -ItemType Directory -Path "$release/before","$release/ready" | Out-Null
Copy-Item -LiteralPath (Join-Path $web '${existing}') -Destination "$release/before/vps_api.php"
$before=(Get-FileHash -LiteralPath "$release/before/vps_api.php" -Algorithm SHA256).Hash.ToLowerInvariant()
@{beforeSha256=$before;protectedFiles=$protected;diskFree=(Get-PSDrive C).Free;newFilesAbsent=$true} | ConvertTo-Json -Depth 4 -Compress
`));
  const backup = path.join(directory, 'before-vps_api.php');
  assert.ok(!fs.existsSync(backup), 'Local source backup already exists');
  copy(['vynx-azure:C:/ProgramData/VynxBasjooTrial/catalog-publisher-20261202/before/vps_api.php', backup]);
  assert.equal(hash(fs.readFileSync(backup)), result.beforeSha256, 'Local rollback backup hash mismatch');
  save('prepared.json', result);
  console.log(JSON.stringify({sourceBackupVerified: true, protectedFiles: result.protectedFiles.length, diskFree: result.diskFree}));
  process.exit(0);
}
const prepared = JSON.parse(fs.readFileSync(path.join(directory, 'prepared.json'), 'utf8'));
if (mode === 'bandwidth-fix') {
  const fix = JSON.parse(fs.readFileSync(path.join(directory, 'bandwidth-fix.json'), 'utf8'));
  assert.equal(fix.file, 'backend/services/bot_public_catalog.php');
  assert.equal(hash(fs.readFileSync(path.join(source, fix.file))), fix.afterSha256, 'Approved fix source drift');
  assert.ok(!fs.existsSync(path.join(directory, 'bandwidth-applied.json')), 'Fix already applied');
  const archive = path.join(directory, 'bandwidth-fix-candidate.tgz');
  assert.equal(fs.statSync(archive).size, fix.archiveBytes);
  const listing = spawnSync('tar', ['-tzf', archive], {encoding: 'utf8', windowsHide: true});
  assert.equal(listing.status, 0);
  assert.deepEqual(listing.stdout.trim().split(/\r?\n/), [fix.file]);
  const output = remote(`
if(Test-Path -LiteralPath "$release/bandwidth-fix"){throw 'Fix directory exists; inspect before retry'}
$files=ConvertFrom-Json '${JSON.stringify(candidate.files)}'
foreach($file in $files){if((Get-FileHash -LiteralPath (Join-Path $web $file.path) -Algorithm SHA256).Hash.ToLowerInvariant() -ne $file.sha256){throw 'Active source drift before fix'}}
$protected=ConvertFrom-Json '${JSON.stringify(prepared.protectedFiles)}'
foreach($file in $protected){if((Get-FileHash -LiteralPath (Join-Path $web $file.file) -Algorithm SHA256).Hash.ToLowerInvariant() -ne $file.sha256){throw 'Protected source drift'}}
New-Item -ItemType Directory -Path "$release/bandwidth-fix/ready" | Out-Null
Copy-Item -LiteralPath (Join-Path $web '${fix.file}') -Destination "$release/bandwidth-fix/before-bot_public_catalog.php"
if((Get-FileHash -LiteralPath "$release/bandwidth-fix/before-bot_public_catalog.php" -Algorithm SHA256).Hash.ToLowerInvariant() -ne '${fix.beforeSha256}'){throw 'Fix backup hash mismatch'}
Write-Output 'Single-file rollback backup verified'
`);
  const backup = path.join(directory, 'before-bandwidth-bot_public_catalog.php');
  assert.ok(!fs.existsSync(backup), 'Fix local backup exists');
  copy(['vynx-azure:C:/ProgramData/VynxBasjooTrial/catalog-publisher-20261202/bandwidth-fix/before-bot_public_catalog.php', backup]);
  assert.equal(hash(fs.readFileSync(backup)), fix.beforeSha256);
  save('bandwidth-prepared.json', {output, rollbackSha256: fix.beforeSha256});
  copy([archive, 'vynx-azure:C:/ProgramData/VynxBasjooTrial/catalog-publisher-20261202/bandwidth-fix/candidate.tgz']);
  const applied = remote(`
& tar.exe -xzf "$release/bandwidth-fix/candidate.tgz" -C "$release/bandwidth-fix/ready"
if($LASTEXITCODE -ne 0){throw 'Fix extraction failed'}
$staged=Join-Path "$release/bandwidth-fix/ready" '${fix.file}'
if((Get-FileHash -LiteralPath $staged -Algorithm SHA256).Hash.ToLowerInvariant() -ne '${fix.afterSha256}'){throw 'Fix staged hash mismatch'}
& C:\\Tools\\php82\\php.exe -n -l $staged
if($LASTEXITCODE -ne 0){throw 'Fix PHP lint failed'}
$dest=Join-Path $web '${fix.file}'
if((Get-FileHash -LiteralPath $dest -Algorithm SHA256).Hash.ToLowerInvariant() -ne '${fix.beforeSha256}'){throw 'Concurrent source change; stopping'}
$temporary=$dest+'.bandwidth-new'
if(Test-Path -LiteralPath $temporary){throw 'Unexpected fix temporary path'}
Copy-Item -LiteralPath $staged -Destination $temporary
[IO.File]::Replace($temporary,$dest,[NullString]::Value)
if((Get-FileHash -LiteralPath $dest -Algorithm SHA256).Hash.ToLowerInvariant() -ne '${fix.afterSha256}'){throw 'Applied fix hash mismatch'}
Write-Output 'Applied one approved bandwidth normalization file; no DB/config/restart/provider/model change'
`);
  save('bandwidth-applied.json', {output: applied, file: fix.file, sha256: fix.afterSha256, bytes: fix.archiveBytes, providerCalls: 0, modelCalls: 0});
  console.log(applied);
}
if (mode === 'stage') {
  assert.ok(!fs.existsSync(path.join(directory, 'staged.json')), 'Candidate already staged');
  for (const file of candidate.files) assert.equal(hash(fs.readFileSync(path.join(source, file.path))), file.sha256, 'Frozen source drift');
  assert.equal(fs.statSync(path.join(directory, 'vynx-publisher-candidate.tgz')).size, candidate.archiveBytes);
  const listing = spawnSync('tar', ['-tzf', path.join(directory, 'vynx-publisher-candidate.tgz')], {encoding: 'utf8', windowsHide: true});
  assert.equal(listing.status, 0, 'Cannot inspect approved archive');
  assert.deepEqual(listing.stdout.trim().split(/\r?\n/).sort(), candidate.files.map(f => f.path).sort(), 'Unexpected archive entry');
  copy([path.join(directory, 'vynx-publisher-candidate.tgz'), 'vynx-azure:C:/ProgramData/VynxBasjooTrial/catalog-publisher-20261202/candidate.tgz']);
  const output = remote(`
& tar.exe -xzf "$release/candidate.tgz" -C "$release/ready"
if($LASTEXITCODE -ne 0){throw 'Source archive extraction failed'}
$files=ConvertFrom-Json '${JSON.stringify(candidate.files)}'
foreach($file in $files){
 $path=Join-Path "$release/ready" $file.path
 if((Get-FileHash -LiteralPath $path -Algorithm SHA256).Hash.ToLowerInvariant() -ne $file.sha256){throw 'Staged source hash mismatch'}
 & C:\\Tools\\php82\\php.exe -n -l $path
 if($LASTEXITCODE -ne 0){throw 'Staged PHP syntax failed'}
}
`);
  save('staged.json', {output, bytes: candidate.archiveBytes, productionSourceChanged: false});
  console.log(output);
}
if (mode === 'apply') {
  assert.ok(fs.existsSync(path.join(directory, 'staged.json')), 'Candidate not tested on server');
  assert.ok(!fs.existsSync(path.join(directory, 'applied.json')), 'Already applied; verify instead');
  const output = remote(`
$dest=Join-Path $web '${existing}'
if((Get-FileHash -LiteralPath $dest -Algorithm SHA256).Hash.ToLowerInvariant() -ne '${prepared.beforeSha256}'){throw 'Active source drift'}
$files=ConvertFrom-Json '${JSON.stringify(candidate.files)}'
foreach($file in @('${added.join("','")}')){if(Test-Path -LiteralPath (Join-Path $web $file)){throw 'Concurrent new file; stopping'}}
foreach($file in $files){if((Get-FileHash -LiteralPath (Join-Path "$release/ready" $file.path) -Algorithm SHA256).Hash.ToLowerInvariant() -ne $file.sha256){throw 'Staged file changed'}}
foreach($file in @('${[...added, existing].join("','")}')){
 $dest=Join-Path $web $file
 $temporary=$dest+'.catalog-new'
 if(Test-Path -LiteralPath $temporary){throw 'Unexpected deployment temporary file'}
 Copy-Item -LiteralPath (Join-Path "$release/ready" $file) -Destination $temporary
 if($file -eq '${existing}'){
  if((Get-FileHash -LiteralPath $dest -Algorithm SHA256).Hash.ToLowerInvariant() -ne '${prepared.beforeSha256}'){throw 'Concurrent adapter change'}
  [IO.File]::Replace($temporary,$dest,[NullString]::Value)
 }else{[IO.File]::Move($temporary,$dest)}
}
Write-Output 'Applied exactly 3 source files; services/config/DB/proxy unchanged'
`);
  save('applied.json', {output, providerCalls: 0, restarted: false});
  console.log(output);
}
if (mode === 'dry-run') {
  assert.ok(fs.existsSync(path.join(directory, 'applied.json')), 'Source not applied');
  assert.ok(!fs.existsSync(path.join(directory, 'dry-run.json')), 'Dry-run evidence exists; do not retry blindly');
  const output = remote(identity + `
# No --output and no --allow-provider-read: no snapshot write or provider request.
$ErrorActionPreference='Continue'
$out=& C:\\Tools\\php82\\php.exe -d display_errors=0 -d log_errors=0 -d memory_limit=64M -d max_execution_time=30 "$web/scripts/export-bot-public-catalog.php" "--agent-id=$agent" "--workspace-id=$workspace" 2>&1
$exit=$LASTEXITCODE
$ErrorActionPreference='Stop'
if($exit -ne 0){
 @{exitCode=$exit;success=$false;providerAllowed=$false;published=$false} | ConvertTo-Json -Compress
}else{
 $result=($out -join [Environment]::NewLine) | ConvertFrom-Json
 if($result.published -ne $false){throw 'Unexpected publish from dry-run'}
 @{exitCode=0;success=$true;providerAllowed=$false;published=$false;plans=$result.plans;revision=$result.revision;valid_until=$result.valid_until} | ConvertTo-Json -Compress
}
`, 60000);
  const result = JSON.parse(output);
  save('dry-run.json', {...result, workspaceIsProvisional: true, actualBindingActivated: false});
  console.log(JSON.stringify(result));
}
if (mode === 'verify' || mode === 'bandwidth-verify') {
  const files = structuredClone(candidate.files);
  if (mode === 'bandwidth-verify') {
    const fix = JSON.parse(fs.readFileSync(path.join(directory, 'bandwidth-fix.json'), 'utf8'));
    files.find(file => file.path === fix.file).sha256 = fix.afterSha256;
  }
  const output = remote(`
$files=ConvertFrom-Json '${JSON.stringify(files)}'
foreach($file in $files){if((Get-FileHash -LiteralPath (Join-Path $web $file.path) -Algorithm SHA256).Hash.ToLowerInvariant() -ne $file.sha256){throw 'Active hash mismatch'}}
$protected=ConvertFrom-Json '${JSON.stringify(prepared.protectedFiles)}'
foreach($file in $protected){if((Get-FileHash -LiteralPath (Join-Path $web $file.file) -Algorithm SHA256).Hash.ToLowerInvariant() -ne $file.sha256){throw 'Protected source drift'}}
@{runtimeHashes=3;protectedHashes=$protected.Count;rollbackReady=(Test-Path -LiteralPath "$release/before/vps_api.php");restarted=$false} | ConvertTo-Json -Compress
`);
  save(mode === 'verify' ? 'verification.json' : 'bandwidth-verification.json', JSON.parse(output));
  console.log(output);
}
if (mode === 'bandwidth-rollback') {
  const fix = JSON.parse(fs.readFileSync(path.join(directory, 'bandwidth-fix.json'), 'utf8'));
  const output = remote(`
$dest=Join-Path $web '${fix.file}'
if((Get-FileHash -LiteralPath $dest -Algorithm SHA256).Hash.ToLowerInvariant() -ne '${fix.afterSha256}'){throw 'Concurrent source change; refusing overwrite'}
$backup="$release/bandwidth-fix/before-bot_public_catalog.php"
if((Get-FileHash -LiteralPath $backup -Algorithm SHA256).Hash.ToLowerInvariant() -ne '${fix.beforeSha256}'){throw 'Fix rollback backup mismatch'}
$temporary=$dest+'.bandwidth-rollback'
if(Test-Path -LiteralPath $temporary){throw 'Unexpected rollback temporary path'}
Copy-Item -LiteralPath $backup -Destination $temporary
[IO.File]::Replace($temporary,$dest,[NullString]::Value)
Write-Output 'Original exporter restored; no DB/config/restart changes'
`);
  save('bandwidth-rollback.json', {output});
  console.log(output);
}
if (mode === 'rollback') {
  const old = candidate.files.find(f => f.path === existing);
  const output = remote(`
$dest=Join-Path $web '${existing}'
if((Get-FileHash -LiteralPath $dest -Algorithm SHA256).Hash.ToLowerInvariant() -ne '${old.sha256}'){throw 'Adapter changed; refusing rollback overwrite'}
if((Get-FileHash -LiteralPath "$release/before/vps_api.php" -Algorithm SHA256).Hash.ToLowerInvariant() -ne '${prepared.beforeSha256}'){throw 'Backup mismatch'}
$temporary=$dest+'.catalog-rollback'
if(Test-Path -LiteralPath $temporary){throw 'Unexpected rollback temporary file'}
Copy-Item -LiteralPath "$release/before/vps_api.php" -Destination $temporary
[IO.File]::Replace($temporary,$dest,[NullString]::Value)
Write-Output 'Original VPS adapter restored; two new inert CLI/helper files retained; DB/config/services unchanged'
`);
  save('rollback.json', {output});
  console.log(output);
}
