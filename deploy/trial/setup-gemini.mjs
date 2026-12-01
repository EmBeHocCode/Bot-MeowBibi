import fs from 'node:fs';
import { spawnSync } from 'node:child_process';

const mode = process.argv[2];
if (!['inspect', 'configure'].includes(mode)) throw Error('Use inspect or configure');
const input = { mode, model: process.argv[3] };
if (mode === 'configure') {
  const credentials = JSON.parse(fs.readFileSync(new URL('../../.trial-login.local', import.meta.url), 'utf8'));
  input.admin = { email: credentials.email, password: credentials.password };
}
const source = `const input = ${JSON.stringify(input)};\n` + fs.readFileSync(new URL('./internal-gemini.bun.mjs', import.meta.url), 'utf8');
const result = spawnSync('ssh', ['-o', 'BatchMode=yes', '-o', 'ConnectTimeout=15', 'meow-aws',
  "sudo -n -u meow-ai /bin/sh -c 'cd /var/www/Meow-AI/apps/bot && exec /opt/meow-ai/bin/bun run -'"],
{ input: source, encoding: 'utf8', timeout: 180000, maxBuffer: 4 * 1024 * 1024 });
let report;
try { report = JSON.parse(result.stdout.trim()); }
catch { throw Error('Internal B2 helper failed; raw output suppressed to protect credentials'); }
if (!report.ok || result.status !== 0) throw Error(`B2 ${mode} failed: ${report.code || 'INTERNAL_OPERATION_FAILED'}`);
const dir = new URL('./artifacts/b2-20261201/', import.meta.url);
fs.mkdirSync(dir, { recursive: true });
fs.writeFileSync(new URL(`${mode}.json`, dir), JSON.stringify({ at: new Date().toISOString(), ...report }, null, 2));
console.log(JSON.stringify(report));
