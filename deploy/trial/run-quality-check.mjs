import fs from 'node:fs';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
const iteration = process.argv[2];
assert.ok(/^pass[1-3]$/.test(iteration || ''));
const directory = new URL('./artifacts/quality-20261201/' + iteration + '/', import.meta.url);
const manifest = JSON.parse(fs.readFileSync(new URL('manifest.json', directory), 'utf8'));
assert.match(manifest.sha256, /^[a-f0-9]{64}$/);
const command = 'cd /home/ubuntu/basjoo-trial/checks/quality-20261201 && '
  + '[ "$(sha256sum quality-check.tgz | head -c 64)" = ' + manifest.sha256 + ' ] && '
  + 'tar -xzf quality-check.tgz -C overlay && timeout 600 bash test-b4.sh quality';
const log = fs.createWriteStream(new URL('backend-tests.txt', directory));
const child = spawn('ssh', ['-o', 'BatchMode=yes', '-o', 'ConnectTimeout=15', 'meow-aws', command], { windowsHide: true });
child.stdout.on('data', data => { process.stdout.write(data); log.write(data); });
child.stderr.on('data', data => { process.stderr.write(data); log.write(data); });
child.on('error', () => { log.end(); process.exitCode = 1; });
child.on('close', code => { log.end(); process.exitCode = code === 0 ? 0 : 1; });
