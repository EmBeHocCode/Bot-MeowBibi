import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';
const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'../..');
const dir=path.join(root,'deploy/trial/artifacts/vynx-canary-20261201');
const retargeted=fs.existsSync(path.join(dir,'retarget-manifest.json'));
const manifest=JSON.parse(fs.readFileSync(path.join(dir,retargeted?'retarget-manifest.json':'manifest.json'),'utf8'));
const before=JSON.parse(fs.readFileSync(path.join(dir,'before.json'),'utf8'));
const mode=process.argv[2];
assert.ok(['stage','apply','verify','rollback'].includes(mode));
function remote(script,timeout=60000) {
  const code="$ErrorActionPreference='Stop'\n$ProgressPreference='SilentlyContinue'\n"+script;
  const encoded=Buffer.from(code,'utf16le').toString('base64');
  const result=spawnSync('ssh',['-o','BatchMode=yes','-o','ConnectTimeout=15','vynx-azure',
    'powershell.exe -NoProfile -NonInteractive -EncodedCommand '+encoded],{encoding:'utf8',timeout,windowsHide:true,maxBuffer:1024*1024});
  assert.equal(result.status,0,'Scoped Azure operation failed: '+(result.stderr||'').slice(-1800));
  return result.stdout.trim();
}
const save=(name,data)=>fs.writeFileSync(path.join(dir,name),JSON.stringify({at:new Date().toISOString(),...data},null,2));
const vars="$base='C:\\ProgramData\\VynxBasjooTrial'\n$web='C:\\Sites\\VynxCloud'\n";
const protectedFiles=['backend/services/meow_ai.php','backend/services/ai_account.php','backend/services/support_chat_lifecycle.php'];
if(mode==='stage') {
  assert.ok(!fs.existsSync(path.join(dir,'staged.json')),'Already staged');
  for(const file of manifest.files) assert.equal(createHash('sha256').update(fs.readFileSync(path.join(dir,'ready',file.file))).digest('hex'),file.sha256);
  const output=remote(vars+`
if(Test-Path -LiteralPath $base){throw 'Private trial directory exists; refusing overwrite'}
if((Get-PSDrive C).Free -lt 104857600){throw 'Insufficient disk for source rollback'}
$before=ConvertFrom-Json '${JSON.stringify(before.files)}'
foreach($f in $before){if((Get-FileHash -LiteralPath (Join-Path $web $f.file) -Algorithm SHA256).Hash.ToLower() -ne $f.sha256){throw 'Live source drift'}}
foreach($f in @('backend/services/basjoo_trial.php','backend/services/basjoo_navigation.json')){if(Test-Path -LiteralPath (Join-Path $web $f)){throw 'Existing helper asset'}}
New-Item -ItemType Directory -Path $base | Out-Null
$acl=New-Object Security.AccessControl.DirectorySecurity
$acl.SetAccessRuleProtection($true,$false)
foreach($sid in @('S-1-5-18','S-1-5-32-544',([Security.Principal.WindowsIdentity]::GetCurrent().User.Value))){
 $rule=New-Object Security.AccessControl.FileSystemAccessRule(([Security.Principal.SecurityIdentifier]$sid),'FullControl','ContainerInherit,ObjectInherit','None','Allow')
 $acl.AddAccessRule($rule)
}
Set-Acl -LiteralPath $base -AclObject $acl
$protected=@()
foreach($f in @('${protectedFiles.join("','")}')){$protected+=@{file=$f;sha256=(Get-FileHash -LiteralPath (Join-Path $web $f) -Algorithm SHA256).Hash.ToLower()}}
foreach($f in $before){$dest=Join-Path (Join-Path $base 'before') $f.file;New-Item -ItemType Directory -Force -Path (Split-Path $dest) | Out-Null;Copy-Item -LiteralPath (Join-Path $web $f.file) -Destination $dest}
ConvertTo-Json -InputObject $protected -Compress
`);
  save('protected.json',{files:JSON.parse(output)});
  const copy=spawnSync('scp',['-o','BatchMode=yes','-r',path.join(dir,'ready'),'vynx-azure:C:/ProgramData/VynxBasjooTrial/'],{encoding:'utf8',timeout:120000,windowsHide:true});
  assert.equal(copy.status,0,'Private candidate upload failed');
  const results=remote(vars+`
$files=ConvertFrom-Json '${JSON.stringify(manifest.files)}'
foreach($f in $files){if((Get-FileHash -LiteralPath (Join-Path (Join-Path $base 'ready') $f.file) -Algorithm SHA256).Hash.ToLower() -ne $f.sha256){throw 'Uploaded hash mismatch'}}
$php='C:\\Tools\\php82\\php.exe'
foreach($f in @('backend/services/basjoo_trial.php','backend/services/support_ai.php','backend/controllers/public/support_chat.php')){
 & $php -n -l (Join-Path (Join-Path $base 'ready') $f)
 if($LASTEXITCODE -ne 0){throw 'Candidate PHP lint failed'}
}
& $php -n -d extension_dir=C:\\Tools\\php82\\ext -d extension=php_mbstring.dll (Join-Path $base 'ready/tests/basjoo-trial.php')
if($LASTEXITCODE -ne 0){throw 'Candidate fixture tests failed'}
`);
  assert.match(results,/58\/58 passed/);
  save('staged.json',{results,bytes:manifest.bytes,liveFilesChanged:0,providerCalls:0});
  console.log(results);
}
const rollback=vars+`
if(Test-Path -LiteralPath "$base/config.json"){
 $c=Get-Content -LiteralPath "$base/config.json" -Raw | ConvertFrom-Json
 $c.enabled=$false
 [IO.File]::WriteAllText("$base/config.json",($c|ConvertTo-Json -Compress),(New-Object Text.UTF8Encoding($false)))
}
$old=ConvertFrom-Json '${JSON.stringify(before.files)}'
$new=ConvertFrom-Json '${JSON.stringify(manifest.files)}'
foreach($f in $old){
 $dest=Join-Path $web $f.file
 $hash=(Get-FileHash -LiteralPath $dest -Algorithm SHA256).Hash.ToLower()
 $candidate=($new|Where-Object {$_.file -eq $f.file}).sha256
 if($hash -ne $f.sha256 -and $hash -ne $candidate){throw 'Rollback stopped: concurrent source edits'}
 if($hash -eq $candidate){Copy-Item -LiteralPath (Join-Path (Join-Path $base 'before') $f.file) -Destination ($dest+'.trial-rollback');[IO.File]::Replace(($dest+'.trial-rollback'),$dest,[NullString]::Value)}
}
Write-Output 'Canary disabled; three previous support files restored; DB untouched'
`;
if(mode==='apply') {
  assert.match(JSON.parse(fs.readFileSync(path.join(dir,'staged.json'),'utf8')).results,/58\/58 passed/);
  // Generate an executable rollback without embedding secrets.
  const rollbackLocal=path.join(dir,'rollback.ps1');
  fs.writeFileSync(rollbackLocal,"$ErrorActionPreference='Stop'\n"+rollback);
  const copy=spawnSync('scp',['-o','BatchMode=yes',rollbackLocal,'vynx-azure:C:/ProgramData/VynxBasjooTrial/rollback.ps1'],{encoding:'utf8',timeout:30000,windowsHide:true});
  assert.equal(copy.status,0,'Rollback script upload failed');
  let output;
  try {
    output=remote(vars+`
if(Test-Path -LiteralPath "$base/config.json"){throw 'Canary configuration already exists'}
$before=ConvertFrom-Json '${JSON.stringify(before.files)}'
foreach($f in $before){if((Get-FileHash -LiteralPath (Join-Path $web $f.file) -Algorithm SHA256).Hash.ToLower() -ne $f.sha256){throw 'Live source changed; stopped'}}
$ordered=@('backend/services/basjoo_navigation.json','backend/services/basjoo_trial.php','backend/services/support_ai.php','backend/controllers/public/support_chat.php','frontend/public/assets/js/landing-support-chat.js')
foreach($f in $ordered){
 $dest=Join-Path $web $f
 Copy-Item -LiteralPath (Join-Path (Join-Path $base 'ready') $f) -Destination ($dest+'.basjoo-new')
 if(Test-Path -LiteralPath $dest){[IO.File]::Replace(($dest+'.basjoo-new'),$dest,[NullString]::Value)}else{[IO.File]::Move(($dest+'.basjoo-new'),$dest)}
}
$random=New-Object byte[] 32
$rng=[Security.Cryptography.RandomNumberGenerator]::Create()
$rng.GetBytes($random)
$secret=([BitConverter]::ToString($random)).Replace('-','').ToLower()
$rng.Dispose()
$c=@{enabled=$true;username='meowbso';expires_at=[DateTimeOffset]::UtcNow.AddHours(24).ToUnixTimeSeconds();max_requests=10;identity_secret=$secret;run_id=([Guid]::NewGuid().ToString('N').Substring(0,16))}
[IO.File]::WriteAllText("$base/config.json.new",($c|ConvertTo-Json -Compress),(New-Object Text.UTF8Encoding($false)))
[IO.File]::Move("$base/config.json.new","$base/config.json")
Write-Output 'Support canary enabled for admin meowbso; 24h/10 manual turns; no Gemini call or restart'
`);
  } catch(error) {
    console.log(remote(rollback));
    throw error;
  }
  save('applied.json',{output,providerCalls:0});
  console.log(output);
}
if(mode==='verify') {
  const protectedState=JSON.parse(fs.readFileSync(path.join(dir,'protected.json'),'utf8')).files;
  const output=remote(vars+`
$files=ConvertFrom-Json '${JSON.stringify(manifest.files.filter(f=>!f.file.startsWith('tests/')))}'
foreach($f in $files){if((Get-FileHash -LiteralPath (Join-Path $web $f.file) -Algorithm SHA256).Hash.ToLower() -ne $f.sha256){throw 'Active source hash mismatch'}}
$protected=ConvertFrom-Json '${JSON.stringify(protectedState)}'
foreach($f in $protected){if((Get-FileHash -LiteralPath (Join-Path $web $f.file) -Algorithm SHA256).Hash.ToLower() -ne $f.sha256){throw 'Unrelated source changed'}}
$code='require "C:/Sites/VynxCloud/backend/services/basjoo_trial.php"; $c=vynx_basjoo_trial_config(); if(!vynx_basjoo_trial_selected(["id"=>101,"username"=>"${manifest.account}","level"=>"admin","banned"=>0],$c))exit(92); if(vynx_basjoo_trial_selected(["id"=>102,"username"=>"other","level"=>"admin"],$c))exit(93); echo "Server selection verified; no model call";'
$code64=[Convert]::ToBase64String([Text.Encoding]::UTF8.GetBytes($code))
$arg='eval(base64_decode('+[char]39+$code64+[char]39+'));'
& C:\\Tools\\php82\\php.exe -n -r $arg
if($LASTEXITCODE -ne 0){throw 'Server selection check failed'}
Write-Output ''
$r=Invoke-WebRequest -Uri 'http://100.116.247.49:8085/health' -UseBasicParsing -TimeoutSec 12
if([int]$r.StatusCode -ne 200){throw 'Basjoo health failed'}
$used=0
if(Test-Path -LiteralPath "$base/usage.json"){$used=(Get-Content -LiteralPath "$base/usage.json" -Raw|ConvertFrom-Json).used}
[ordered]@{runtimeFilesVerified=5;protectedFilesVerified=3;basjooHealth=200;manualTurnsUsed=$used;maxManualTurns=10;configPrivate=$true;rollbackReady=(Test-Path -LiteralPath "$base/rollback.ps1")} | ConvertTo-Json -Compress
`);
  save('verification.json',{output});
  console.log(output);
}
if(mode==='rollback') console.log(remote(rollback));
