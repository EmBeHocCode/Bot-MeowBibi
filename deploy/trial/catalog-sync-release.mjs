// Public snapshot transport only. Does not activate catalog in the chat backend.
import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const directory = path.join(root, 'deploy/trial/artifacts/catalog-sync-20261202');
fs.mkdirSync(directory, {recursive: true});
const image = 'sha256:2d5330c89594a9e6ef016dc659a7711ed37b45d8393247b8e5364a3684e39094';
const aws = '/home/ubuntu/basjoo-trial/catalog-sync';
const azure = 'C:\\ProgramData\\VynxCatalogSync';
const binding = {agent_id: 'agt_bf652d192eb5', workspace_id: 2};
const mode = process.argv[2];
const hash = data => createHash('sha256').update(data).digest('hex');
const save = (name, value) => fs.writeFileSync(path.join(directory, name), JSON.stringify({at: new Date().toISOString(), ...value}, null, 2), {flag: 'wx'});
function command(executable, args, options = {}) {
  const r = spawnSync(executable, args, {encoding: 'utf8', windowsHide: true, timeout: 90000, maxBuffer: 4 * 1024 * 1024, ...options});
  assert.equal(r.status, 0, 'Scoped sync step failed: ' + String(r.stderr || '').slice(-1400));
  return r.stdout.trim();
}
function linux(script, options = {}) {
  return command('ssh', ['-o', 'BatchMode=yes', '-o', 'StrictHostKeyChecking=yes', '-o', 'ConnectTimeout=10', 'meow-aws', 'bash -se'],
    {input: 'set -euo pipefail\n' + script.replaceAll('\r\n', '\n') + '\n', ...options});
}
function windows(script, options = {}) {
  const text = "$ErrorActionPreference='Stop'\n$ProgressPreference='SilentlyContinue'\n" + script;
  return command('ssh', ['-o', 'BatchMode=yes', '-o', 'StrictHostKeyChecking=yes', '-o', 'ConnectTimeout=10', 'vynx-azure',
    'powershell.exe -NoProfile -NonInteractive -EncodedCommand ' + Buffer.from(text, 'utf16le').toString('base64')], options);
}
const receiver = fs.readFileSync(path.join(root, 'deploy/trial/catalog_receiver.py'));
const schema = fs.readFileSync(path.join(root, 'backend/services/vynx_catalog.py'));
const producer = fs.readFileSync(path.join(root, 'deploy/trial/catalog_producer.php'));
const sender = fs.readFileSync(path.join(root, 'deploy/trial/catalog_push.ps1'));
const wrapper = fs.readFileSync(path.join(root, 'deploy/trial/receive_catalog.sh'), 'utf8').replaceAll('\r\n', '\n');
if (mode === 'test') {
  const files = {
    'catalog_receiver.py': receiver.toString('base64'), 'vynx_catalog.py': schema.toString('base64'),
    'catalog_receiver_checks.py': fs.readFileSync(path.join(root, 'deploy/trial/catalog_receiver_checks.py')).toString('base64'),
  };
  const bootstrap = `import base64,json,pathlib,sys,tempfile,runpy\np=pathlib.Path(tempfile.mkdtemp(prefix='catalog-unit-'))\nfor name,data in json.load(sys.stdin).items(): (p/name).write_bytes(base64.b64decode(data))\nsys.path.insert(0,str(p)); sys.argv=[str(p/'catalog_receiver_checks.py')]; runpy.run_path(sys.argv[0],run_name='__main__')`;
  const remote = `sudo -n docker run --rm -i --network none --read-only --log-driver none --cpus .5 --memory 192m --pids-limit 64 --tmpfs /tmp:rw,nosuid,size=16m --entrypoint python ${image} -c ${JSON.stringify(bootstrap)}`;
  // JSON.stringify escapes newlines in a shell double quote; use base64 for Python source.
  const code = `exec(__import__('base64').b64decode('${Buffer.from(bootstrap).toString('base64')}'))`;
  const actual = remote.slice(0, remote.indexOf(' -c ')) + ' -c "' + code + '"';
  const result = spawnSync('ssh', ['-o', 'BatchMode=yes', '-o', 'StrictHostKeyChecking=yes', '-o', 'ConnectTimeout=10', 'meow-aws', actual],
    {input: JSON.stringify(files), encoding: 'utf8', windowsHide: true, timeout: 90000, maxBuffer: 1024 * 1024});
  fs.writeFileSync(path.join(directory, 'linux-receiver-tests.txt'), (result.stdout || '') + (result.stderr || ''), {flag: 'wx'});
  console.log((result.stdout || '') + (result.stderr || ''));
  assert.equal(result.status, 0, 'Isolated receiver tests failed');
  save('tested.json', {exitCode: result.status, network: 'none', productionMounts: false, image,
    files: {receiver: hash(receiver), schema: hash(schema), producer: hash(producer), sender: hash(sender)}});
}
if (mode === 'package') {
  const tested = JSON.parse(fs.readFileSync(path.join(directory, 'tested.json')));
  assert.equal(tested.files.receiver, hash(receiver));
  assert.equal(tested.files.schema, hash(schema));
  assert.equal(tested.files.producer, hash(producer));
  assert.equal(tested.files.sender, hash(sender));
  const bundles = {
    aws: {'catalog_receiver.py': receiver, 'vynx_catalog.py': schema, 'receive.sh': Buffer.from(wrapper)},
    azure: {'catalog_producer.php': producer, 'catalog_push.ps1': sender,
      'binding.json': Buffer.from(JSON.stringify(binding)), 'empty.conf': Buffer.from('# Dedicated catalog SSH client only\n'),
      'known_hosts': Buffer.from('100.116.247.49 ssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAAIDQzqug8wt0TRzQKFjTc4yayc/+LtxnqnPT/AC7z1VI0\n')},
  };
  const manifest = {binding, image, files: {}, archives: {}, providerCalls: 0, modelCalls: 0};
  for (const [host, files] of Object.entries(bundles)) {
    const folder = path.join(directory, host);
    assert.ok(!fs.existsSync(folder), 'Package exists; inspect rather than overwrite');
    fs.mkdirSync(folder);
    for (const [name, bytes] of Object.entries(files)) fs.writeFileSync(path.join(folder, name), bytes, {flag: 'wx'});
    manifest.files[host] = Object.entries(files).map(([name, bytes]) => ({name, bytes: bytes.length, sha256: hash(bytes)}));
    const archive = path.join(directory, host + '.tgz');
    command('tar', ['-czf', archive, '-C', folder, ...Object.keys(files)]);
    manifest.archives[host] = {bytes: fs.statSync(archive).size, sha256: hash(fs.readFileSync(archive))};
  }
  save('manifest.json', manifest);
  console.log(JSON.stringify({archives: manifest.archives, files: Object.fromEntries(Object.entries(manifest.files).map(([host, files]) => [host, files.length])), binding}));
}
function manifest() {return JSON.parse(fs.readFileSync(path.join(directory, 'manifest.json')));}
function scp(args) {return command('scp', ['-o', 'BatchMode=yes', '-o', 'StrictHostKeyChecking=yes', ...args]);}
if (mode === 'limit-receiver') {
  const m = manifest();
  const oldHash = m.files.aws.find(f => f.name === 'receive.sh').sha256;
  const file = path.join(directory, 'receive-with-host-lock.sh');
  fs.writeFileSync(file, wrapper, {flag: 'wx'});
  linux(`test -x /usr/bin/flock\ntest ! -e '${aws}/receive.sh.before-host-lock'\necho '${oldHash}  ${aws}/receive.sh' | sha256sum -c -`);
  scp([file, `meow-aws:${aws}/receive-host-lock.new`]);
  const output = linux(`
echo '${hash(Buffer.from(wrapper))}  ${aws}/receive-host-lock.new' | sha256sum -c -
sh -n '${aws}/receive-host-lock.new'
echo '${oldHash}  ${aws}/receive.sh' | sha256sum -c -
cp -p '${aws}/receive.sh' '${aws}/receive.sh.before-host-lock'
chmod 700 '${aws}/receive-host-lock.new'
mv '${aws}/receive-host-lock.new' '${aws}/receive.sh'
echo '${hash(Buffer.from(wrapper))}  ${aws}/receive.sh' | sha256sum -c -
`);
  save('receiver-limit.json', {oldHash, newHash: hash(Buffer.from(wrapper)), oneContainerAtATime: true, output});
  console.log('Private receiver limited to one concurrent bounded container; backend unchanged');
}
if (mode === 'setup-aws') {
  const m = manifest();
  const out = linux(`
test "$(id -u)" = 1000
test "$(id -g)" = 1000
test ! -e '${aws}'
test "$(df -PB1 / | awk 'NR==2 {print $4}')" -ge 104857600
test "$(awk '/MemAvailable/ {print $2}' /proc/meminfo)" -ge 262144
umask 077
mkdir '${aws}'
mkdir '${aws}/data'
sudo -n docker image inspect '${image}' --format '{{.Id}}'
`);
  scp([path.join(directory, 'aws.tgz'), `meow-aws:${aws}/candidate.tgz`]);
  const verified = linux(`
echo '${m.archives.aws.sha256}  ${aws}/candidate.tgz' | sha256sum -c -
tar -xzf '${aws}/candidate.tgz' -C '${aws}'
${m.files.aws.map(f => `echo '${f.sha256}  ${aws}/${f.name}' | sha256sum -c -`).join('\n')}
chmod 700 '${aws}/receive.sh'
sh -n '${aws}/receive.sh'
sudo -n docker inspect basjoo-trial-backend-1 --format '{{.Id}}'
`);
  save('aws-prepared.json', {out, verified, backendContainerId: verified.trim().split('\n').at(-1)});
  console.log('AWS private receiver staged; no SSH grants or backend changes');
}
if (mode === 'setup-azure') {
  const m = manifest();
  windows(`
$base='${azure}'
if(Test-Path -LiteralPath $base){throw 'Sync directory already exists'}
if(Get-ScheduledTask -TaskName VynxPublicCatalogSync -ErrorAction SilentlyContinue){throw 'Sync task exists'}
$identity=[Security.Principal.WindowsIdentity]::GetCurrent()
if(!([Security.Principal.WindowsPrincipal]::new($identity)).IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)){throw 'Administrative setup rights unavailable'}
New-Item -ItemType Directory -Path $base|Out-Null
$acl=[Security.AccessControl.DirectorySecurity]::new()
$acl.SetAccessRuleProtection($true,$false)
foreach($sid in @('S-1-5-18','S-1-5-32-544')){
 $id=[Security.Principal.SecurityIdentifier]::new($sid)
 $rule=[Security.AccessControl.FileSystemAccessRule]::new($id,'FullControl','ContainerInherit,ObjectInherit','None','Allow')
 $acl.AddAccessRule($rule)
}
$acl.SetOwner([Security.Principal.SecurityIdentifier]::new('S-1-5-18'))
Set-Acl -LiteralPath $base -AclObject $acl
`);
  scp([path.join(directory, 'azure.tgz'), 'vynx-azure:C:/ProgramData/VynxCatalogSync/candidate.tgz']);
  const output = windows(`
$base='${azure}'
if((Get-FileHash -LiteralPath "$base/candidate.tgz" -Algorithm SHA256).Hash.ToLowerInvariant() -ne '${m.archives.azure.sha256}'){throw 'Azure package hash mismatch'}
& tar.exe -xzf "$base/candidate.tgz" -C $base
if($LASTEXITCODE -ne 0){throw 'Azure extraction failed'}
$files=ConvertFrom-Json '${JSON.stringify(m.files.azure)}'
foreach($f in $files){if((Get-FileHash -LiteralPath (Join-Path $base $f.name) -Algorithm SHA256).Hash.ToLowerInvariant() -ne $f.sha256){throw 'Azure source mismatch'}}
& C:\\Tools\\php82\\php.exe -n -l "$base/catalog_producer.php"
if($LASTEXITCODE -ne 0){throw 'Private producer lint failed'}
$e=$null
[void][Management.Automation.Language.Parser]::ParseFile("$base/catalog_push.ps1",[ref]$null,[ref]$e)
if($e){throw 'Private sender syntax failed'}
$p=[Diagnostics.ProcessStartInfo]::new()
$p.FileName='C:\\Windows\\System32\\OpenSSH\\ssh-keygen.exe'
$p.Arguments='-q -t ed25519 -N "" -C vynx-public-catalog-sync-20261202 -f "C:\\ProgramData\\VynxCatalogSync\\catalog_ed25519"'
$p.UseShellExecute=$false
$p.CreateNoWindow=$true
$process=[Diagnostics.Process]::Start($p)
if(!$process.WaitForExit(15000)){$process.Kill();throw 'Dedicated key generation timeout'}
if($process.ExitCode -ne 0){throw 'Dedicated key generation failed'}
$key="$base/catalog_ed25519"
$ka=[Security.AccessControl.FileSecurity]::new()
$ka.SetAccessRuleProtection($true,$false)
$system=[Security.Principal.SecurityIdentifier]::new('S-1-5-18')
$ka.SetOwner($system)
$ka.AddAccessRule([Security.AccessControl.FileSystemAccessRule]::new($system,'FullControl','Allow'))
$ka.AddAccessRule([Security.AccessControl.FileSystemAccessRule]::new([Security.Principal.SecurityIdentifier]::new('S-1-5-32-544'),'FullControl','Allow'))
Set-Acl -LiteralPath $key -AclObject $ka
$pub=[IO.File]::ReadAllText($key+'.pub').Trim()
@{publicKey=$pub;privateKeyExported=$false;keyOwner=(Get-Acl -LiteralPath $key).Owner}|ConvertTo-Json -Compress
`);
  const lines = output.split(/\r?\n/);
  const metadata = JSON.parse(lines.find(line => line.startsWith('{')));
  assert.match(metadata.publicKey, /^ssh-ed25519 [A-Za-z0-9+/=]+ vynx-public-catalog-sync-20261202$/);
  save('azure-prepared.json', metadata);
  console.log('Azure private publisher and dedicated key prepared; no schedule enabled');
}
if (mode === 'authorize') {
  const publicKey = JSON.parse(fs.readFileSync(path.join(directory, 'azure-prepared.json'))).publicKey;
  const line = `restrict,from="100.118.136.32",command="${aws}/receive.sh" ${publicKey}`;
  const script = `import base64,pathlib,fcntl,os,hashlib,json\np=pathlib.Path('/home/ubuntu/.ssh/authorized_keys'); line=base64.b64decode('${Buffer.from(line).toString('base64')}'); backup=pathlib.Path('${aws}/authorized_keys.before')\nwith p.open('r+b') as f:\n fcntl.flock(f,fcntl.LOCK_EX); raw=f.read(); assert line not in raw and b'vynx-public-catalog-sync-20261202' not in raw; assert not backup.exists(); backup.write_bytes(raw); os.chmod(backup,0o600); f.seek(0,2); f.write((b'' if not raw or raw.endswith(b'\\n') else b'\\n')+line+b'\\n'); f.flush(); os.fsync(f.fileno()); print(json.dumps({'beforeSha256':hashlib.sha256(raw).hexdigest(),'afterSha256':hashlib.sha256(p.read_bytes()).hexdigest(),'addedKeys':1}))`;
  const out = linux(`python3 -c "exec(__import__('base64').b64decode('${Buffer.from(script).toString('base64')}'))"`);
  save('authorized.json', JSON.parse(out));
  console.log('Added one source-IP-restricted, forced-command key; existing keys retained; sshd not restarted');
}
if (mode === 'manual') {
  const result = windows(`
$base='${azure}'
if(Get-ScheduledTask -TaskName VynxPublicCatalogSync -ErrorAction SilentlyContinue){throw 'Task already exists'}
$action=New-ScheduledTaskAction -Execute 'C:\\Windows\\System32\\WindowsPowerShell\\v1.0\\powershell.exe' -Argument '-NoProfile -NonInteractive -ExecutionPolicy Bypass -File "C:\\ProgramData\\VynxCatalogSync\\catalog_push.ps1"'
$principal=New-ScheduledTaskPrincipal -UserId SYSTEM -LogonType ServiceAccount -RunLevel Highest
$settings=New-ScheduledTaskSettingsSet -MultipleInstances IgnoreNew -ExecutionTimeLimit (New-TimeSpan -Seconds 90) -StartWhenAvailable
Register-ScheduledTask -TaskName VynxPublicCatalogSync -Action $action -Principal $principal -Settings $settings|Out-Null
Start-ScheduledTask -TaskName VynxPublicCatalogSync
$path="$base/latest-status.json"
for($i=0;$i -lt 60;$i++){if(Test-Path -LiteralPath $path){break};Start-Sleep -Seconds 1}
if(!(Test-Path -LiteralPath $path)){throw 'Manual sync produced no status'}
$status=Get-Content -LiteralPath $path -Raw|ConvertFrom-Json
$status|ConvertTo-Json -Compress
`, {timeout: 90000});
  const status = JSON.parse(result);
  save('manual-sync.json', status);
  assert.equal(status.success, true, 'Real sync failed; schedule not enabled');
  console.log(result);
}
if (mode === 'enable') {
  assert.equal(JSON.parse(fs.readFileSync(path.join(directory, 'manual-sync.json'))).success, true);
  const boundary = JSON.parse(fs.readFileSync(path.join(directory, 'boundary-probe.json')));
  assert.equal(boundary.passed, true);
  assert.equal(boundary.snapshotUnchanged, true);
  const output = windows(`
$task=Get-ScheduledTask -TaskName VynxPublicCatalogSync
if($task.Triggers.Count -ne 0){throw 'Unexpected existing trigger'}
$trigger=New-ScheduledTaskTrigger -Once -At (Get-Date).AddSeconds(20) -RepetitionInterval (New-TimeSpan -Minutes 2)
Set-ScheduledTask -TaskName VynxPublicCatalogSync -Trigger $trigger|Out-Null
@{task='VynxPublicCatalogSync';interval='PT2M';principal=$task.Principal.UserId;backendRestarted=$false}|ConvertTo-Json -Compress
`);
  save('enabled.json', JSON.parse(output));
  console.log(output);
}
if (mode === 'probe') {
  const before = linux(`sha256sum '${aws}/data/public-catalog.v1.json'`).split(/\s+/)[0];
  const probe = `
$ErrorActionPreference='Stop'
$ProgressPreference='SilentlyContinue'
$base='C:\\ProgramData\\VynxCatalogSync'
function Probe([string]$RemoteCommand,[string]$Body,[int]$Expected){
 $p=[Diagnostics.ProcessStartInfo]::new()
 $p.FileName='C:\\Windows\\System32\\OpenSSH\\ssh.exe'
 $p.Arguments='-F "'+$base+'\\empty.conf" -T -o BatchMode=yes -o IdentitiesOnly=yes -o IdentityAgent=none -o StrictHostKeyChecking=yes -o ConnectTimeout=10 -o ServerAliveInterval=5 -o ServerAliveCountMax=2 -o UserKnownHostsFile="'+$base+'\\known_hosts" -o GlobalKnownHostsFile="'+$base+'\\empty.conf" -i "'+$base+'\\catalog_ed25519" ubuntu@100.116.247.49 '+$RemoteCommand
 $p.UseShellExecute=$false;$p.CreateNoWindow=$true
 $p.RedirectStandardInput=$true;$p.RedirectStandardOutput=$true;$p.RedirectStandardError=$true
 $child=[Diagnostics.Process]::new();$child.StartInfo=$p
 try{
  [void]$child.Start();$o=$child.StandardOutput.ReadToEndAsync();$e=$child.StandardError.ReadToEndAsync()
  if($Body){$b=[Text.Encoding]::UTF8.GetBytes($Body);$child.StandardInput.BaseStream.Write($b,0,$b.Length)}
  $child.StandardInput.Close()
  if(!$child.WaitForExit(45000)){$child.Kill();throw 'Boundary probe timeout'}
  [void]$o.GetAwaiter().GetResult();[void]$e.GetAwaiter().GetResult()
  if($child.ExitCode -ne $Expected){throw 'Unexpected boundary response'}
 }finally{$child.Dispose()}
}
try{
 Probe 'whoami' '' 126
 Probe 'catalog-v1' '{}' 1
 $result=@{passed=$true;shellDenied=$true;invalidCatalogDenied=$true}
}catch{$result=@{passed=$false;error='BOUNDARY_PROBE_FAILED'}}
[IO.File]::WriteAllText("$base/boundary-probe.json",($result|ConvertTo-Json -Compress),[Text.UTF8Encoding]::new($false))
`;
  const probeFile = path.join(directory, 'boundary-probe.ps1');
  fs.writeFileSync(probeFile, probe, {flag: 'wx'});
  windows(`if(Test-Path -LiteralPath '${azure}/boundary-probe.ps1'){throw 'Probe script already exists'}`);
  scp([probeFile, 'vynx-azure:C:/ProgramData/VynxCatalogSync/boundary-probe.ps1']);
  const output = windows(`
$name='VynxPublicCatalogSyncBoundaryProbe'
if(Get-ScheduledTask -TaskName $name -ErrorAction SilentlyContinue){throw 'Probe task already exists'}
if(Test-Path -LiteralPath '${azure}/boundary-probe.json'){throw 'Probe evidence already exists'}
$a=New-ScheduledTaskAction -Execute 'C:\\Windows\\System32\\WindowsPowerShell\\v1.0\\powershell.exe' -Argument '-NoProfile -NonInteractive -ExecutionPolicy Bypass -File "C:\\ProgramData\\VynxCatalogSync\\boundary-probe.ps1"'
$p=New-ScheduledTaskPrincipal -UserId SYSTEM -LogonType ServiceAccount -RunLevel Highest
$s=New-ScheduledTaskSettingsSet -MultipleInstances IgnoreNew -ExecutionTimeLimit (New-TimeSpan -Seconds 90)
Register-ScheduledTask -TaskName $name -Action $a -Principal $p -Settings $s|Out-Null
Start-ScheduledTask -TaskName $name
$file='${azure}/boundary-probe.json'
for($i=0;$i -lt 70;$i++){if(Test-Path -LiteralPath $file){break};Start-Sleep -Seconds 1}
if(!(Test-Path -LiteralPath $file)){throw 'Probe produced no evidence'}
$result=Get-Content -LiteralPath $file -Raw|ConvertFrom-Json
if(!$result.passed){throw 'Boundary rejection not verified'}
Unregister-ScheduledTask -TaskName $name -Confirm:$false
$result|ConvertTo-Json -Compress
`, {timeout: 90000});
  const after = linux(`sha256sum '${aws}/data/public-catalog.v1.json'`).split(/\s+/)[0];
  assert.equal(after, before, 'Invalid transport request changed snapshot');
  save('boundary-probe.json', {...JSON.parse(output), snapshotUnchanged: true});
  console.log(output);
}
if (mode === 'verify') {
  const code = `import json,pathlib,datetime,hashlib; p=pathlib.Path('${aws}/data/public-catalog.v1.json'); d=json.loads(p.read_text(encoding='utf8')); now=datetime.datetime.now(datetime.timezone.utc); observed=datetime.datetime.fromisoformat(d['observed_at'].replace('Z','+00:00')); until=datetime.datetime.fromisoformat(d['valid_until'].replace('Z','+00:00')); assert d['agent_id']=='${binding.agent_id}' and d['workspace_id']==${binding.workspace_id} and observed<=now<until; print(json.dumps({'plans':len(d['plans']),'revision':d['revision'],'observed_at':d['observed_at'],'valid_until':d['valid_until'],'ageSeconds':(now-observed).total_seconds(),'sha256':hashlib.sha256(p.read_bytes()).hexdigest(),'providerModes':sorted(set(r['provider_mode'] for r in d['plans']))}))`;
  const state = JSON.parse(linux(`python3 -c "exec(__import__('base64').b64decode('${Buffer.from(code).toString('base64')}'))"`));
  const container = linux('sudo -n docker inspect basjoo-trial-backend-1 --format \'{{.Id}}\'');
  const before = JSON.parse(fs.readFileSync(path.join(directory, 'aws-prepared.json'))).backendContainerId;
  assert.equal(container, before, 'Backend container changed during sync setup');
  const task = JSON.parse(windows(`$t=Get-ScheduledTask -TaskName VynxPublicCatalogSync;$s=Get-ScheduledTaskInfo -TaskName VynxPublicCatalogSync;@{state=$t.State.ToString();lastResult=$s.LastTaskResult;interval=$t.Triggers[0].Repetition.Interval;lastRunUtc=$s.LastRunTime.ToUniversalTime().ToString('o')}|ConvertTo-Json -Compress`));
  const old = path.join(root, 'deploy/trial/artifacts/catalog-publisher-20261202');
  const previous = JSON.parse(fs.readFileSync(path.join(old, 'candidate.json')));
  const fix = JSON.parse(fs.readFileSync(path.join(old, 'bandwidth-fix.json')));
  const protectedState = JSON.parse(fs.readFileSync(path.join(old, 'prepared.json')));
  const files = previous.files.map(f => ({file: f.path, sha256: f.path === fix.file ? fix.afterSha256 : f.sha256})).concat(protectedState.protectedFiles);
  const sourceCheck = windows(`
$root='C:\\Sites\\VynxCloud'
$files=ConvertFrom-Json '${JSON.stringify(files)}'
foreach($f in $files){if((Get-FileHash -LiteralPath (Join-Path $root $f.file) -Algorithm SHA256).Hash.ToLowerInvariant() -ne $f.sha256){throw 'Protected Vynx source changed'}}
Write-Output '8 Vynx source hashes unchanged'
`);
  assert.match(sourceCheck, /8 Vynx source hashes unchanged/);
  save('verified-' + Date.now() + '.json', {state, task, vynxSourceHashes: 8, backendContainerUnchanged: true, chatCatalogActivated: false});
  console.log(JSON.stringify({state, task, vynxSourceHashes: 8, backendContainerUnchanged: true, chatCatalogActivated: false}));
}
if (mode === 'wait-auto') {
  const label = process.argv[3];
  assert.ok(['first', 'second'].includes(label));
  const previousFile = label === 'first' ? 'manual-sync.json' : 'automatic-first.json';
  const previous = JSON.parse(fs.readFileSync(path.join(directory, previousFile))).at;
  const result = JSON.parse(windows(`
$path='${azure}/latest-status.json'
$previous=[DateTimeOffset]::Parse('${previous}')
$done=$false
for($i=0;$i -lt 85;$i++){
 $status=Get-Content -LiteralPath $path -Raw|ConvertFrom-Json
 if([DateTimeOffset]::Parse($status.at) -gt $previous){
  if(!$status.success){throw 'Scheduled sync failed'}
  $task=Get-ScheduledTask -TaskName VynxPublicCatalogSync
  if($task.State -ne 'Running'){$done=$true;break}
 }
 Start-Sleep -Seconds 2
}
if(!$done){throw 'No independently scheduled refresh observed'}
$info=Get-ScheduledTaskInfo -TaskName VynxPublicCatalogSync
if($info.LastTaskResult -ne 0){throw 'Scheduled run did not exit cleanly'}
$status|Add-Member -NotePropertyName scheduledExitCode -NotePropertyValue $info.LastTaskResult
$status|ConvertTo-Json -Compress
`, {timeout: 180000}));
  save('automatic-' + label + '.json', result);
  console.log(JSON.stringify(result));
}
if (mode === 'refresh') {
  const output = windows(`
$path='${azure}/latest-status.json'
$previous=[DateTimeOffset]::Parse((Get-Content -LiteralPath $path -Raw|ConvertFrom-Json).at)
$task=Get-ScheduledTask -TaskName VynxPublicCatalogSync
if($task.Actions[0].Arguments -notlike '*C:\\ProgramData\\VynxCatalogSync\\catalog_push.ps1*'){throw 'Unexpected task action'}
Start-ScheduledTask -TaskName VynxPublicCatalogSync
$done=$false
for($i=0;$i -lt 60;$i++){
 $status=Get-Content -LiteralPath $path -Raw|ConvertFrom-Json
 if([DateTimeOffset]::Parse($status.at) -gt $previous -and (Get-ScheduledTask -TaskName VynxPublicCatalogSync).State -ne 'Running'){$done=$true;break}
 Start-Sleep -Seconds 1
}
if(!$done -or !$status.success){throw 'Post-limit refresh failed'}
if((Get-ScheduledTaskInfo -TaskName VynxPublicCatalogSync).LastTaskResult -ne 0){throw 'Post-limit task exit failed'}
$status|ConvertTo-Json -Compress
`, {timeout: 90000});
  save('post-limit-refresh.json', JSON.parse(output));
  console.log(output);
}
if (mode === 'disable') {
  const disabled = windows(`
$t=Get-ScheduledTask -TaskName VynxPublicCatalogSync -ErrorAction SilentlyContinue
if($t){
 if($t.Actions.Count -ne 1 -or $t.Actions[0].Arguments -notlike '*C:\\ProgramData\\VynxCatalogSync\\catalog_push.ps1*'){throw 'Unexpected task owner; refusing disable'}
 Disable-ScheduledTask -TaskName VynxPublicCatalogSync|Out-Null
}
Write-Output 'Only catalog sync schedule disabled; no application service stopped'
`);
  const publicKey = JSON.parse(fs.readFileSync(path.join(directory, 'azure-prepared.json'))).publicKey;
  const line = `restrict,from="100.118.136.32",command="${aws}/receive.sh" ${publicKey}`;
  const script = `import base64,pathlib,tempfile,os,hashlib,fcntl,json\np=pathlib.Path('/home/ubuntu/.ssh/authorized_keys'); line=base64.b64decode('${Buffer.from(line).toString('base64')}')\nwith p.open('rb') as lock:\n fcntl.flock(lock,fcntl.LOCK_EX); before=lock.read(); rows=before.splitlines(keepends=True); matched=[r for r in rows if r.rstrip(b'\\r\\n')==line]; assert len(matched)==1; after=b''.join(r for r in rows if r.rstrip(b'\\r\\n')!=line); fd,name=tempfile.mkstemp(prefix='.catalog-auth-rollback-',dir=p.parent); os.fchmod(fd,0o600)\n with os.fdopen(fd,'wb') as f: f.write(after); f.flush(); os.fsync(f.fileno())\n assert p.read_bytes()==before; os.replace(name,p); print(json.dumps({'removedKeys':1,'otherKeysRetained':True}))`;
  const result = JSON.parse(linux(`python3 -c "exec(__import__('base64').b64decode('${Buffer.from(script).toString('base64')}'))"`));
  save('disabled.json', {disabled, ...result, snapshotsRetained: true, backendUnchanged: true});
  console.log('Catalog-only schedule and key disabled; source/data/backups/application services retained');
}
