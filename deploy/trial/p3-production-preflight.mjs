// Metadata-only capacity gate. Never installs, starts, reloads or reads credentials.
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
export const MIN_AZURE_FREE_KIB = 256 * 1024;
const STABILITY_MS = 300000;
const INTERVAL_MS = 25000;

export function evaluateCapacity(aws, azure) {
  const blockers = [];
  const positiveInt = value => Number.isSafeInteger(value) && value > 0;
  if (!positiveInt(aws?.disk_available_bytes) || aws.disk_available_bytes < 2 * 1024 ** 3)
    blockers.push('AWS_DISK_HEADROOM');
  if (!positiveInt(aws?.mem_available_kib) || aws.mem_available_kib < 768 * 1024)
    blockers.push('AWS_RAM_HEADROOM');
  if (!positiveInt(azure?.free_physical_kib) || azure.free_physical_kib < MIN_AZURE_FREE_KIB)
    blockers.push('AZURE_RAM_HEADROOM');
  if (!positiveInt(azure?.disk_available_bytes) || azure.disk_available_bytes < 2 * 1024 ** 3)
    blockers.push('AZURE_DISK_HEADROOM');
  return {passed: blockers.length === 0, blockers};
}

export function stableCapacity(samples) {
  if (!Array.isArray(samples) || samples.length < 13) return false;
  const first = samples[0].monotonic_ms;
  return Number.isFinite(first) && samples.every((sample, i) =>
    Number.isFinite(sample.monotonic_ms) && sample.passed === true
    && sample.monotonic_ms >= first
    && (i === 0 || sample.monotonic_ms - samples[i - 1].monotonic_ms >= INTERVAL_MS
        && sample.monotonic_ms - samples[i - 1].monotonic_ms <= INTERVAL_MS + 10000))
    && samples.at(-1).monotonic_ms - first >= STABILITY_MS;
}

function ssh(alias, command, label) {
  const result = spawnSync('ssh', ['-o', 'BatchMode=yes', '-o', 'StrictHostKeyChecking=yes',
    '-o', 'ConnectTimeout=10', alias, command], {
    encoding: 'utf8', windowsHide: true, timeout: 30000, maxBuffer: 65536,
  });
  if (result.status !== 0) throw Error(label + '_METADATA_UNAVAILABLE');
  try { return JSON.parse(result.stdout.trim().replace(/^\uFEFF/, '')); }
  catch { throw Error(label + '_INVALID_METADATA'); }
}

function sample() {
  const linux = `import json,os,pathlib
d=os.statvfs('/');m=dict(line.split(':',1) for line in pathlib.Path('/proc/meminfo').read_text().splitlines())
print(json.dumps({'disk_available_bytes':d.f_bavail*d.f_frsize,'mem_available_kib':int(m['MemAvailable'].split()[0]),'cpu_count':os.cpu_count(),'load':os.getloadavg()}))`;
  const windows = `$ErrorActionPreference='Stop'
[Console]::OutputEncoding=[System.Text.UTF8Encoding]::new($false)
$os=Get-CimInstance Win32_OperatingSystem
$disk=Get-CimInstance Win32_LogicalDisk -Filter "DeviceID='C:'"
$procs=@(Get-Process | Where-Object {$_.ProcessName -in @('php82','php','php-cgi','caddy','mariadb','mysqld')} | ForEach-Object {
  [ordered]@{name=$_.ProcessName;pid=$_.Id;working_set_bytes=$_.WorkingSet64;private_bytes=$_.PrivateMemorySize64;peak_working_set_bytes=$_.PeakWorkingSet64}
})
[ordered]@{free_physical_kib=[long]$os.FreePhysicalMemory;total_physical_kib=[long]$os.TotalVisibleMemorySize;disk_available_bytes=[long]$disk.FreeSpace;processes=$procs} | ConvertTo-Json -Depth 4 -Compress`;
  const aws = ssh('meow-aws', `python3 -c "exec(__import__('base64').b64decode('${Buffer.from(linux).toString('base64')}'))"`, 'AWS');
  const azure = ssh('vynx-azure', 'powershell.exe -NoLogo -NoProfile -NonInteractive -EncodedCommand '
    + Buffer.from(windows, 'utf16le').toString('base64'), 'AZURE');
  return {at: new Date().toISOString(), monotonic_ms: performance.now(), aws, azure,
    ...evaluateCapacity(aws, azure)};
}

async function main() {
  const mode = process.argv[2];
  assert.ok(['capacity', 'watch-capacity'].includes(mode));
  const directory = path.join(root, 'deploy/trial/artifacts/p3-production-20261202');
  fs.mkdirSync(directory, {recursive: true});
  const samples = [];
  let errorCode;
  try {
    for (let count = 0; count < (mode === 'capacity' ? 1 : 13); count++) {
      if (count) await new Promise(resolve => setTimeout(resolve, INTERVAL_MS));
      const observation = sample();
      samples.push(observation);
      if (!observation.passed) break;
    }
  } catch (error) { errorCode = error.message; }
  const report = {at: new Date().toISOString(), mode, samples, errorCode,
    capacity_passed: !errorCode && samples.length > 0 && samples.every(s => s.passed),
    sustained_gate_passed: !errorCode && stableCapacity(samples),
    production_mutations: false, customer_queries: 0, model_calls: 0,
    limitations: 'Resource preflight only; not worker load, TLS, DB grants or production acceptance.'};
  fs.writeFileSync(path.join(directory, 'capacity-' + Date.now() + '.json'), JSON.stringify(report, null, 2), {flag: 'wx'});
  console.log(JSON.stringify(report));
  if (!report.capacity_passed || mode === 'watch-capacity' && !report.sustained_gate_passed) process.exitCode = 2;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) await main();
