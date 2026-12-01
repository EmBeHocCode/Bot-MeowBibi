import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {fileURLToPath} from 'node:url';
const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'../..');
const dir=path.join(root,'deploy/trial/artifacts/vynx-canary-20261201');
const source='C:/Users/Meow/.codex/visualizations/2026/10/26/vynx-catalog-release';
const manifest=JSON.parse(fs.readFileSync(path.join(dir,'manifest.json'),'utf8'));
assert.ok(!fs.existsSync(path.join(dir,'retarget-manifest.json')),'Retarget already completed');
const prepared=path.join(dir,'retarget/ready');
for(const file of ['backend/services/basjoo_trial.php','backend/services/basjoo_navigation.json','tests/basjoo-trial.php']){
  fs.mkdirSync(path.dirname(path.join(prepared,file)),{recursive:true});
  fs.copyFileSync(path.join(source,file),path.join(prepared,file));
}
const hash=file=>createHash('sha256').update(fs.readFileSync(file)).digest('hex');
const helper='backend/services/basjoo_trial.php';
const expected=manifest.files.find(f=>f.file===helper).sha256;
const updated=hash(path.join(prepared,helper));
const copy=spawnSync('scp',['-o','BatchMode=yes','-r',path.join(dir,'retarget'),'vynx-azure:C:/ProgramData/VynxBasjooTrial/'],{encoding:'utf8',timeout:60000,windowsHide:true});
assert.equal(copy.status,0);
const script=`$ErrorActionPreference='Stop'
$ProgressPreference='SilentlyContinue'
$base='C:\\ProgramData\\VynxBasjooTrial'
$dest='C:\\Sites\\VynxCloud\\backend\\services\\basjoo_trial.php'
if((Get-FileHash -LiteralPath $dest -Algorithm SHA256).Hash.ToLower() -ne '${expected}'){throw 'Helper drift'}
if((Get-FileHash -LiteralPath "$base/retarget/ready/backend/services/basjoo_trial.php" -Algorithm SHA256).Hash.ToLower() -ne '${updated}'){throw 'Uploaded helper mismatch'}
& C:\\Tools\\php82\\php.exe -n -d extension_dir=C:\\Tools\\php82\\ext -d extension=php_mbstring.dll "$base/retarget/ready/tests/basjoo-trial.php"
if($LASTEXITCODE -ne 0){throw 'Retarget fixture tests failed'}
$c=Get-Content -LiteralPath "$base/config.json" -Raw | ConvertFrom-Json
if($c.username -ne 'meowbso'){throw 'Configuration drift'}
Copy-Item -LiteralPath $dest -Destination "$base/retarget/helper-before.php"
Copy-Item -LiteralPath "$base/retarget/ready/backend/services/basjoo_trial.php" -Destination ($dest+'.retarget')
[IO.File]::Replace(($dest+'.retarget'),$dest,[NullString]::Value)
try{
 $c.username='meowadmin'
 [IO.File]::WriteAllText("$base/config.json.retarget",($c|ConvertTo-Json -Compress),(New-Object Text.UTF8Encoding($false)))
 [IO.File]::Replace("$base/config.json.retarget","$base/config.json",[NullString]::Value)
}catch{
 Copy-Item -LiteralPath "$base/retarget/helper-before.php" -Destination ($dest+'.retarget-rollback')
 [IO.File]::Replace(($dest+'.retarget-rollback'),$dest,[NullString]::Value)
 throw
}
Write-Output 'Canary restricted to meowadmin; previous tester excluded; budget/expiry/identity preserved'
`;
const result=spawnSync('ssh',['-o','BatchMode=yes','-o','ConnectTimeout=15','vynx-azure','powershell.exe -NoProfile -NonInteractive -EncodedCommand '+Buffer.from(script,'utf16le').toString('base64')],{encoding:'utf8',timeout:60000,windowsHide:true});
assert.equal(result.status,0,'Retarget failed: '+result.stderr.slice(-1200));
assert.match(result.stdout,/58\/58 passed/);
manifest.account='meowadmin';
manifest.retargetAt=new Date().toISOString();
for(const f of manifest.files)if(f.file===helper||f.file==='tests/basjoo-trial.php'){
 f.sha256=hash(path.join(prepared,f.file));f.bytes=fs.statSync(path.join(prepared,f.file)).size;
}
fs.writeFileSync(path.join(dir,'retarget-manifest.json'),JSON.stringify(manifest,null,2));
fs.writeFileSync(path.join(dir,'retarget/evidence.json'),JSON.stringify({at:new Date().toISOString(),result:result.stdout.trim(),providerCalls:0},null,2));
console.log(result.stdout.trim());
