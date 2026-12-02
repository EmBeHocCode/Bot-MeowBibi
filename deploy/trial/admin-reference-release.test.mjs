import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {spawnSync} from 'node:child_process';
import test from 'node:test';
import {fileURLToPath} from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const source = fs.readFileSync(path.join(here, 'admin-reference-release.ps1'), 'utf8');
const driver = fs.readFileSync(path.join(here, 'admin-reference-release.mjs'), 'utf8');
const powershell = 'C:/Windows/System32/WindowsPowerShell/v1.0/powershell.exe';
const psEnvironment = {...process.env, PSModulePath: 'C:/Windows/System32/WindowsPowerShell/v1.0/Modules'};

test('operator source parses on Windows PowerShell without executing deployment', () => {
  const file = path.join(here, 'admin-reference-release.ps1').replaceAll("'", "''");
  const script = `$t=$null;$e=$null;[void][Management.Automation.Language.Parser]::ParseFile('${file}',[ref]$t,[ref]$e);if($e.Count){exit 1}`;
  const run = spawnSync(powershell, ['-NoProfile', '-NonInteractive', '-EncodedCommand', Buffer.from(script, 'utf16le').toString('base64')], {env: psEnvironment});
  assert.equal(run.status, 0);
});

test('hash guards preserve source bytes and ACL, reject overwrite and drift', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'admin-release-guards-'));
  const functions = source.slice(source.indexOf('function Hash'), source.indexOf('function Pids'));
  const file = path.join(dir, 'fixture.php');
  const script = `$ErrorActionPreference='Stop';$ReleaseId='test';${functions}\n` + `
    $f='${file.replaceAll("'", "''")}';$u=New-Object Text.UTF8Encoding($false)
    NewBytes $f ($u.GetBytes('original'))
    $original=Hash $f;$acl=(Get-Acl $f).Sddl
    $rejected=$false;try{NewBytes $f ($u.GetBytes('overwrite'))}catch{$rejected=$true}
    if(!$rejected -or (Hash $f) -ne $original){throw 'Overwrite not rejected'}
    $rejected=$false;try{ReplaceBytes $f ($u.GetBytes('wrong')) ('0'*64)}catch{$rejected=$true}
    if(!$rejected -or (Hash $f) -ne $original){throw 'Drift not rejected'}
    ReplaceBytes $f ($u.GetBytes('candidate')) $original
    if([IO.File]::ReadAllText($f) -ne 'candidate' -or (Get-Acl $f).Sddl -ne $acl){throw 'Replacement unsafe'}
    $new=Hash $f;ReplaceBytes $f ($u.GetBytes('original')) $new
    if((Hash $f) -ne $original){throw 'Rollback mismatch'}
  `;
  const run = spawnSync(powershell, ['-NoProfile', '-NonInteractive', '-EncodedCommand', Buffer.from(script, 'utf16le').toString('base64')], {encoding: 'utf8', env: psEnvironment});
  assert.equal(run.status, 0, run.stderr);
});

test('audit and source-only backup must precede apply', () => {
  assert.match(driver, /\['apply', 'resume'\]\.includes\(mode\)[\s\S]*source-backup[\s\S]*Audit and verified local source backup/);
  assert.match(source, /if\(\$Mode -in @\('audit','preflight'\)\)[\s\S]*writes=0[\s\S]*exit 0/);
  assert.match(source, /freeRamKiB -lt 65536/);
});

test('preflight remains read-only while resume alone selects apply', () => {
  const selection = source.slice(source.indexOf('$RequestedMode=$Mode'), source.indexOf('function Hash'));
  const script = `$ErrorActionPreference='Stop';
    $Mode='preflight';${selection};if($Mode -ne 'preflight' -or !$Resume){throw 'Dry run selected apply'}
    $Mode='resume';${selection};if($Mode -ne 'apply' -or !$Resume){throw 'Resume selection wrong'}
    $Mode='verify';${selection};if($Mode -ne 'verify' -or $Resume){throw 'Verify selection wrong'}
  `;
  const run = spawnSync(powershell, ['-NoProfile', '-NonInteractive', '-EncodedCommand', Buffer.from(script, 'utf16le').toString('base64')], {encoding: 'utf8', env: psEnvironment});
  assert.equal(run.status, 0, run.stderr);
  assert.match(source, /\$Mode -eq 'apply' -and \$RequestedMode -in @\('apply','resume'\)/);
  assert.match(driver, /Requested and executed modes differ/);
  assert.match(driver, /record.writes, 0/);
});

test('process guard watches web servers and excludes synthetic CLI refresh jobs', () => {
  const fn = source.slice(source.indexOf('function Pids'), source.indexOf('function Capacity'));
  const script = `$ErrorActionPreference='Stop';${fn}
    function Get-CimInstance {
      [pscustomobject]@{ProcessId=1;Name='php.exe';CommandLine='php -S127.0.0.1:8080 router.php'}
      [pscustomobject]@{ProcessId=2;Name='php82.exe';CommandLine='php -S 127.0.0.1:8081 router.php'}
      [pscustomobject]@{ProcessId=3;Name='php.exe';CommandLine='php -n refresh-reference.php'}
      [pscustomobject]@{ProcessId=4;Name='php.exe';CommandLine='php -r synthetic_probe'}
      [pscustomobject]@{ProcessId=5;Name='node.exe';CommandLine='node server.js'}
    }
    if(((Pids) -join ',') -ne '1,2,5'){throw 'Process classification wrong'}
  `;
  const run = spawnSync(powershell, ['-NoProfile', '-NonInteractive', '-EncodedCommand', Buffer.from(script, 'utf16le').toString('base64')], {env: psEnvironment, encoding: 'utf8'});
  assert.equal(run.status, 0, run.stderr);
});

test('exact post-release PHP probe succeeds on a private synthetic source-only layout', () => {
  const root = path.resolve(here, '../..');
  const base = fs.mkdtempSync(path.join(os.tmpdir(), 'admin-probe-layout-'));
  const site = path.join(base, 'VynxCloud');
  const store = path.join(base, 'VynxCloud-secrets/admin-reference');
  const candidate = path.join(here, 'p3-production-vynx/safety-prep/artifacts/candidate-s7');
  const release = path.join(here, 'p3-production-vynx/knowledge-prep/artifacts/release-r2');
  const metadata = JSON.parse(fs.readFileSync(path.join(release, 'release.json')));
  fs.mkdirSync(path.join(site, 'backend/services'), {recursive: true});
  fs.mkdirSync(store, {recursive: true});
  for (const name of ['admin_permissions', 'meow_readonly', 'financial-boundary', 'admin-reference']) {
    fs.copyFileSync(path.join(candidate, `backend/services/${name}.php`), path.join(site, `backend/services/${name}.php`));
  }
  const bundleName = `bundle-${metadata.bundleSha256}.json`;
  fs.copyFileSync(path.join(release, bundleName), path.join(store, bundleName));
  fs.writeFileSync(path.join(store, 'config.json'), JSON.stringify({enabled: true, appRoot: fs.realpathSync.native(site),
    storeRoot: fs.realpathSync.native(store), approvedContentDigest: metadata.bundleSha256, bundleName, receiptName: ''}));
  const probe = source.replaceAll('\r\n', '\n').split("$probe=@'\n")[1].split("\n'@")[0].replaceAll('C:/Sites/VynxCloud', site.replaceAll('\\', '/'));
  const run = spawnSync('C:/xampp/php/php.exe', ['-n', '-d', 'extension_dir=C:/xampp/php/ext', '-d', 'extension=mbstring',
    '-d', 'memory_limit=16M', '-r', probe], {encoding: 'utf8', cwd: root});
  assert.equal(run.status, 0, run.stdout + run.stderr);
  const result = JSON.parse(run.stdout);
  assert.equal(result.passed, true);
  assert.equal(result.realDbQueries, 0);
  assert.equal(result.records, 35);
});

test('release excludes permissions fixture and preserves unrelated production files', () => {
  assert.match(driver, /spawnSync\('scp'/);
  assert.doesNotMatch(driver, /input: script|Console\]::(?:ReadLine|In\.ReadToEnd)/);
  assert.match(driver, /Operator hash mismatch/);
  assert.match(source, /Untrusted release packet/);
  assert.match(driver, /filter\(row => !row.fixture_only\)/);
  assert.match(source, /Protected source changed/);
  assert.match(source, /Helpers first/);
  assert.match(source, /if\(\$activated\)[\s\S]*enabled=\$false[\s\S]*for\(\$i=\$installed.Count-1/);
  assert.doesNotMatch(source, /Restart-Service|Stop-Service|Start-Service|Remove-Item|schtasks|Invoke-Sqlcmd|MYSQL_PWD/);
});

test('daily refresh uses pinned local PHP only and bounded singleton scheduling', () => {
  const file = path.join(here, 'admin-reference-schedule.ps1').replaceAll("'", "''");
  const script = `$t=$null;$e=$null;[void][Management.Automation.Language.Parser]::ParseFile('${file}',[ref]$t,[ref]$e);if($e.Count){exit 1}`;
  const run = spawnSync(powershell, ['-NoProfile', '-NonInteractive', '-EncodedCommand', Buffer.from(script, 'utf16le').toString('base64')], {env: psEnvironment});
  assert.equal(run.status, 0);
  const schedule = fs.readFileSync(path.join(here, 'admin-reference-schedule.ps1'), 'utf8');
  assert.match(schedule, /memory_limit=16M/);
  assert.match(schedule, /New-ScheduledTaskTrigger -Daily -At '20:15'/);
  assert.match(schedule, /Local.Id -ne 'UTC'/);
  assert.match(schedule, /ExecutionTimeLimit \(New-TimeSpan -Seconds 60\) -MultipleInstances IgnoreNew/);
  assert.match(schedule, /Existing task is not owned/);
  assert.match(schedule, /Approved publisher artifacts changed/);
  assert.match(schedule, /if\(\$Mode -eq 'preflight'\)[\s\S]*writes=0[\s\S]*exit 0/);
  assert.doesNotMatch(schedule, /Invoke-WebRequest|HttpClient|Invoke-Sqlcmd|Register-ScheduledTask[^\n]*-Force|\.env|API_KEY|Restart-Service/);
});
