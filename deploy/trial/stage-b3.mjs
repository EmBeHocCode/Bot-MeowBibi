import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const directory = path.dirname(fileURLToPath(import.meta.url));
const destination = '/home/ubuntu/basjoo-trial/b3';
function run(command, args, input) {
  const result = spawnSync(command, args, { input, encoding: 'utf8', timeout: 600000, maxBuffer: 1024 * 1024 });
  if (result.status !== 0) throw Error(`${command}_FAILED_${result.status}`);
  if (result.stdout) process.stdout.write(result.stdout);
}
try {
  const files = ['vynx_knowledge.py', 'test_vynx_knowledge.py', 'basjoo-vynx-guides.service', 'basjoo-vynx-guides.timer'];
  const seed = path.join(directory, 'artifacts/b3-20261201/seed.json');
  assert.ok(fs.existsSync(seed));
  // Never overwrite an earlier trial or copy any existing Meow-AI credential.
  run('ssh', ['-o', 'BatchMode=yes', 'meow-aws',
    `python3 -c "from pathlib import Path; p=Path('${destination}'); p.mkdir(mode=0o700); (p/'state').mkdir(mode=0o700)"`]);
  run('scp', [...files.map(f => path.join(directory, f)), seed, `meow-aws:${destination}/`]);
  const login = fs.readFileSync(path.join(directory, '../../.trial-login.local'), 'utf8');
  assert.equal(JSON.parse(login).url.replace(/\/$/, ''), 'http://100.116.247.49:8085');
  run('ssh', ['-o', 'BatchMode=yes', 'meow-aws',
    `python3 -c "import os,sys; f=os.open('${destination}/.admin.private.json',os.O_WRONLY|os.O_CREAT|os.O_EXCL,0o600); os.write(f,sys.stdin.buffer.read()); os.close(f)"`], login);
  run('ssh', ['-o', 'BatchMode=yes', 'meow-aws',
    `python3 -m unittest discover -s ${destination} -p test_vynx_knowledge.py -q`]);
  run('ssh', ['-o', 'BatchMode=yes', 'meow-aws',
    `python3 ${destination}/vynx_knowledge.py dry-run --directory ${destination}`]);
  console.log('B3 staged and offline/public-source checks completed; no model calls, no service restart.');
} catch (error) {
  console.error(/^[A-Za-z0-9_ -]+$/.test(error.message) ? error.message : 'B3_STAGE_FAILED');
  process.exitCode = 1;
}
