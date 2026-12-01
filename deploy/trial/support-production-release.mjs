import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'../..');
const directory=path.join(root,'deploy/trial/artifacts/support-production-20261201');
const oldDir=path.join(root,'deploy/trial/artifacts/vynx-canary-20261201');
const source='C:/Users/Meow/.codex/visualizations/2026/10/26/vynx-catalog-release';
const ready=path.join(directory,'ready');
const base='C:\\ProgramData\\VynxBasjooTrial';
const release=base+'\\support-20261201';
const web='C:\\Sites\\VynxCloud';
const runtime=['backend/services/basjoo_trial.php','backend/controllers/public/support_chat.php','frontend/public/assets/js/landing-support-chat.js'];
const protectedFiles=['backend/services/support_ai.php','backend/services/meow_ai.php','backend/services/ai_account.php','backend/services/support_chat_lifecycle.php','backend/services/basjoo_navigation.json'];
const hash=file=>createHash('sha256').update(fs.readFileSync(file)).digest('hex');
const save=(name,data)=>fs.writeFileSync(path.join(directory,name),JSON.stringify({at:new Date().toISOString(),...data},null,2));
const mode=process.argv[2];
assert.ok(['prepare','tests-light','stage','apply','verify','rollback'].includes(mode));
fs.mkdirSync(directory,{recursive:true});
function remote(script,timeout=90000){
 const text="$ErrorActionPreference='Stop'\n$ProgressPreference='SilentlyContinue'\n"+script;
 const result=spawnSync('ssh',['-o','BatchMode=yes','-o','ConnectTimeout=15','vynx-azure','powershell.exe -NoProfile -NonInteractive -EncodedCommand '+Buffer.from(text,'utf16le').toString('base64')],{encoding:'utf8',timeout,windowsHide:true,maxBuffer:2*1024*1024});
 assert.equal(result.status,0,'Scoped release operation failed: '+(result.stderr||'').slice(-1800));
 return result.stdout.trim();
}
const vars=`$base='${base}'\n$release='${release}'\n$web='${web}'\n`;
function once(text,before,after){assert.equal(text.split(before).length,2,'Live hook not unique');return text.replace(before,after);}
if(mode==='prepare'){
 assert.ok(!fs.existsSync(ready),'Immutable candidate already exists');
 const old=JSON.parse(fs.readFileSync(path.join(oldDir,'retarget-manifest.json'),'utf8'));
 const before=[];
 for(const file of runtime){
  const target=path.join(directory,'before',file);
  fs.mkdirSync(path.dirname(target),{recursive:true});
  const copy=spawnSync('scp',['-o','BatchMode=yes','vynx-azure:C:/Sites/VynxCloud/'+file,target],{encoding:'utf8',timeout:30000,windowsHide:true});
  assert.equal(copy.status,0,'Source backup failed');
  assert.equal(hash(target),old.files.find(row=>row.file===file).sha256,'Live source changed; stop and re-review');
  before.push({file,sha256:hash(target)});
  let content=fs.readFileSync(target,'utf8');
  if(file.endsWith('support_chat.php')){
   content=once(content,"$job['basjoo_trial_actor'] = $isAuthenticated ? array_intersect_key($data_user, array_flip(['id', 'username', 'level', 'banned'])) : [];",
    "$job['basjoo_trial_actor'] = $isAuthenticated ? array_intersect_key($data_user, array_flip(['id', 'username', 'level', 'banned'])) : ['id'=>0, 'is_guest'=>true, 'guest_key'=>$guestTokenHash];");
   content=once(content,"        'basjoo_trial' => vynx_basjoo_trial_selected($isAuthenticated ? $data_user : [], vynx_basjoo_trial_config()),",
    "        'basjoo_trial' => false,\n        'ai_navigation' => vynx_basjoo_trial_selected($isAuthenticated ? $data_user : ['id'=>0, 'is_guest'=>true, 'guest_key'=>$guestTokenHash], vynx_basjoo_trial_config()),");
  }else content=fs.readFileSync(path.join(source,file),'utf8');
  fs.mkdirSync(path.dirname(path.join(ready,file)),{recursive:true});fs.writeFileSync(path.join(ready,file),content);
 }
 for(const file of ['backend/services/basjoo_navigation.json','tests/basjoo-trial.php','tests/basjoo-support.php']){
  fs.mkdirSync(path.dirname(path.join(ready,file)),{recursive:true});fs.copyFileSync(path.join(source,file),path.join(ready,file));
 }
 const uploaded=[...runtime,'backend/services/basjoo_navigation.json','tests/basjoo-trial.php','tests/basjoo-support.php'];
 const files=uploaded.map(file=>({file,sha256:hash(path.join(ready,file)),bytes:fs.statSync(path.join(ready,file)).size}));
 save('manifest.json',{before,files,runtime,dailyLimit:200,customerDailyLimit:20,bytes:files.reduce((n,f)=>n+f.bytes,0)});
 console.log(JSON.stringify({runtimeFiles:runtime.length,bytes:files.reduce((n,f)=>n+f.bytes,0),dailyLimit:200,customerDailyLimit:20}));
}
if(mode==='prepare')process.exit(0);
const manifest=JSON.parse(fs.readFileSync(path.join(directory,'manifest.json'),'utf8'));
if(mode==='tests-light'){
 assert.ok(!fs.existsSync(path.join(directory,'staged.json')),'Cannot alter a staged candidate');
 for(const file of manifest.files.filter(f=>runtime.includes(f.file)))assert.equal(hash(path.join(ready,file.file)),file.sha256);
 fs.copyFileSync(path.join(directory,'manifest.json'),path.join(directory,'manifest.before-resource-adjustment.json'),fs.constants.COPYFILE_EXCL);
 const file='tests/basjoo-support.php';
 fs.copyFileSync(path.join(source,file),path.join(ready,file));
 const entry=manifest.files.find(f=>f.file===file);entry.sha256=hash(path.join(ready,file));entry.bytes=fs.statSync(path.join(ready,file)).size;
 manifest.bytes=manifest.files.reduce((n,f)=>n+f.bytes,0);
 save('manifest.json',manifest);console.log('Only fixture test updated: local parallel checks, sequential low-memory server checks');process.exit(0);
}
const rollback=vars+`
if(!(Test-Path -LiteralPath "$release/before/config.json")){throw 'Original configuration backup missing'}
$before=ConvertFrom-Json '${JSON.stringify(manifest.before)}'
$after=ConvertFrom-Json '${JSON.stringify(manifest.files)}'
foreach($f in $before){
 $dest=Join-Path $web $f.file
 $h=(Get-FileHash -LiteralPath $dest -Algorithm SHA256).Hash.ToLower()
 $expected=($after|Where-Object {$_.file -eq $f.file}).sha256
 if($h -ne $f.sha256 -and $h -ne $expected){throw 'Concurrent source change; refusing rollback overwrite'}
}
Copy-Item -LiteralPath "$release/before/config.json" -Destination "$base/config.json.rollback-support"
[IO.File]::Replace("$base/config.json.rollback-support","$base/config.json",[NullString]::Value)
foreach($f in $before){
 $dest=Join-Path $web $f.file
 Copy-Item -LiteralPath (Join-Path "$release/before" $f.file) -Destination ($dest+'.support-rollback')
 [IO.File]::Replace(($dest+'.support-rollback'),$dest,[NullString]::Value)
}
Write-Output 'Previous restricted support source/config restored; all usage ledgers retained; DB untouched'
`;
if(mode==='stage'){
 assert.ok(!fs.existsSync(path.join(directory,'staged.json')),'Release already staged');
 const metadata=remote(vars+`
if(Test-Path -LiteralPath $release){throw 'Release directory exists'}
if((Get-PSDrive C).Free -lt 104857600){throw 'Insufficient disk for rollback'}
$before=ConvertFrom-Json '${JSON.stringify(manifest.before)}'
foreach($f in $before){if((Get-FileHash -LiteralPath (Join-Path $web $f.file) -Algorithm SHA256).Hash.ToLower() -ne $f.sha256){throw 'Live source changed'}}
New-Item -ItemType Directory -Path "$release/before" | Out-Null
foreach($f in $before){$dest=Join-Path "$release/before" $f.file;New-Item -ItemType Directory -Force -Path (Split-Path $dest) | Out-Null;Copy-Item -LiteralPath (Join-Path $web $f.file) -Destination $dest}
Copy-Item -LiteralPath "$base/config.json" -Destination "$release/before/config.json"
$protected=@()
foreach($file in @('${protectedFiles.join("','")}')){$protected+=@{file=$file;sha256=(Get-FileHash -LiteralPath (Join-Path $web $file) -Algorithm SHA256).Hash.ToLower()}}
ConvertTo-Json -InputObject $protected -Compress
`);
 save('protected.json',{files:JSON.parse(metadata)});
 const copy=spawnSync('scp',['-o','BatchMode=yes','-r',ready,'vynx-azure:C:/ProgramData/VynxBasjooTrial/support-20261201/'],{encoding:'utf8',timeout:60000,windowsHide:true});
 assert.equal(copy.status,0,'Candidate upload failed');
 fs.writeFileSync(path.join(directory,'rollback.ps1'),"$ErrorActionPreference='Stop'\n"+rollback);
 const rb=spawnSync('scp',['-o','BatchMode=yes',path.join(directory,'rollback.ps1'),'vynx-azure:C:/ProgramData/VynxBasjooTrial/support-20261201/rollback.ps1'],{encoding:'utf8',timeout:30000,windowsHide:true});
 assert.equal(rb.status,0,'Rollback script upload failed');
 const output=remote(vars+`
$files=ConvertFrom-Json '${JSON.stringify(manifest.files)}'
foreach($f in $files){if((Get-FileHash -LiteralPath (Join-Path "$release/ready" $f.file) -Algorithm SHA256).Hash.ToLower() -ne $f.sha256){throw 'Uploaded hash mismatch'}}
$php='C:\\Tools\\php82\\php.exe'
foreach($f in @('backend/services/basjoo_trial.php','backend/controllers/public/support_chat.php')){& $php -n -l (Join-Path "$release/ready" $f);if($LASTEXITCODE -ne 0){throw 'PHP lint failed'}}
$env:BASJOO_TEST_SKIP_PARALLEL='1'
foreach($test in @('basjoo-trial.php','basjoo-support.php')){& $php -n -d memory_limit=24M -d extension_dir=C:\\Tools\\php82\\ext -d extension=php_mbstring.dll "$release/ready/tests/$test";if($LASTEXITCODE -ne 0){throw 'Isolated fixture test failed'}}
`,120000);
 assert.match(output,/58\/58 passed/);assert.match(output,/266\/266 passed/);assert.match(output,/parallel=skipped-low-memory/);
 save('staged.json',{output,providerCalls:0});console.log(output);
}
if(mode==='apply'){
 const staged=JSON.parse(fs.readFileSync(path.join(directory,'staged.json'),'utf8'));
 assert.match(staged.output,/266\/266 passed/);
 try{
  const output=remote(vars+`
if(Test-Path -LiteralPath "$base/support-usage.json"){throw 'Operational ledger exists; never reset it'}
$before=ConvertFrom-Json '${JSON.stringify(manifest.before)}'
foreach($f in $before){if((Get-FileHash -LiteralPath (Join-Path $web $f.file) -Algorithm SHA256).Hash.ToLower() -ne $f.sha256){throw 'Live source drift'}}
$c=Get-Content -LiteralPath "$base/config.json" -Raw | ConvertFrom-Json
if(!$c.enabled -or $c.username -ne 'meowadmin' -or $c.mode -eq 'support'){throw 'Configuration changed'}
# Refresh backup immediately before switch; never expose private configuration.
Copy-Item -LiteralPath "$base/config.json" -Destination "$release/before/config.json"
$reserved=0
if(Test-Path -LiteralPath "$base/usage.json"){
 $previous=Get-Content -LiteralPath "$base/usage.json" -Raw | ConvertFrom-Json
 if($previous.run_id -ne $c.run_id -or $previous.used -lt 0 -or $previous.used -gt 10){throw 'Legacy budget mismatch'}
 $reserved=[int]$previous.used
}
$day=[TimeZoneInfo]::ConvertTimeBySystemTimeZoneId([DateTime]::UtcNow,'SE Asia Standard Time').ToString('yyyy-MM-dd')
$usage=@{run_id=$c.run_id;day=$day;used=$reserved;customers=@{}}
[IO.File]::WriteAllText("$base/support-usage.json.new",($usage|ConvertTo-Json -Compress),(New-Object Text.UTF8Encoding($false)))
[IO.File]::Move("$base/support-usage.json.new","$base/support-usage.json")
foreach($file in @('${runtime.join("','")}')){
 $dest=Join-Path $web $file
 Copy-Item -LiteralPath (Join-Path "$release/ready" $file) -Destination ($dest+'.support-new')
 [IO.File]::Replace(($dest+'.support-new'),$dest,[NullString]::Value)
}
$c | Add-Member -NotePropertyName mode -NotePropertyValue support -Force
$c | Add-Member -NotePropertyName daily_limit -NotePropertyValue 200 -Force
$c | Add-Member -NotePropertyName customer_daily_limit -NotePropertyValue 20 -Force
[IO.File]::WriteAllText("$base/config.json.support",($c|ConvertTo-Json -Compress),(New-Object Text.UTF8Encoding($false)))
[IO.File]::Replace("$base/config.json.support","$base/config.json",[NullString]::Value)
[ordered]@{mode='support';dailyLimit=200;customerDailyLimit=20;reservedCarriedForward=$reserved;identityPreserved=$true;restarted=$false} | ConvertTo-Json -Compress
`);
  save('applied.json',{output,providerCalls:0});console.log(output);
 }catch(error){console.log(remote(rollback));throw error;}
}
if(mode==='verify'){
 const protectedState=JSON.parse(fs.readFileSync(path.join(directory,'protected.json'),'utf8')).files;
 const output=remote(vars+`
$files=ConvertFrom-Json '${JSON.stringify(manifest.files.filter(f=>runtime.includes(f.file)))}'
foreach($f in $files){if((Get-FileHash -LiteralPath (Join-Path $web $f.file) -Algorithm SHA256).Hash.ToLower() -ne $f.sha256){throw 'Active source mismatch'}}
$protected=ConvertFrom-Json '${JSON.stringify(protectedState)}'
foreach($f in $protected){if((Get-FileHash -LiteralPath (Join-Path $web $f.file) -Algorithm SHA256).Hash.ToLower() -ne $f.sha256){throw 'Protected source changed'}}
$code='require "C:/Sites/VynxCloud/backend/services/basjoo_trial.php"; $c=vynx_basjoo_trial_config(); if(($c["mode"]??"")!=="support"||$c["daily_limit"]!==200||$c["customer_daily_limit"]!==20)exit(91); foreach([["id"=>101,"level"=>"member"],["id"=>102,"level"=>"admin"],["id"=>0,"is_guest"=>true,"guest_key"=>str_repeat("c",64)]] as $a)if(!vynx_basjoo_trial_selected($a,$c))exit(92); if(vynx_basjoo_trial_selected(["id"=>0],$c)||vynx_basjoo_trial_selected(["id"=>101,"banned"=>1],$c)||vynx_basjoo_trial_selected(["id"=>101,"level"=>"ai_bot"],$c))exit(93); echo "Operational member/guest selection and exclusion verified";'
$encoded=[Convert]::ToBase64String([Text.Encoding]::UTF8.GetBytes($code))
$arg='eval(base64_decode('+[char]39+$encoded+[char]39+'));'
& C:\\Tools\\php82\\php.exe -n -r $arg
if($LASTEXITCODE -ne 0){throw 'Runtime selection verification failed'}
Write-Output ''
$r=Invoke-WebRequest -Uri 'http://100.116.247.49:8085/health' -UseBasicParsing -TimeoutSec 12
if([int]$r.StatusCode -ne 200){throw 'Basjoo health failed'}
$usage=Get-Content -LiteralPath "$base/support-usage.json" -Raw | ConvertFrom-Json
[ordered]@{runtimeHashes=3;protectedHashes=5;health=200;reserved=$usage.used;day=$usage.day;limits=@(200,20);rollbackReady=(Test-Path -LiteralPath "$release/rollback.ps1")} | ConvertTo-Json -Compress
`);
 save('verification.json',{output,modelCallsMadeByThisVerification:0});console.log(output);
}
if(mode==='rollback')console.log(remote(rollback));
