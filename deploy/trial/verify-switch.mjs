import fs from 'node:fs';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';

const credentials = JSON.parse(fs.readFileSync(new URL('../../.trial-login.local', import.meta.url), 'utf8'));
assert.equal(new URL(credentials.url).origin, 'http://100.116.247.49:8085');
const base = credentials.url;
const results = [];
let token;

function switchBackend(rollback) {
  const command = [
    'set -eu',
    'd=(sudo -n docker --host unix:///var/run/docker.sock)',
    'base=/home/ubuntu/basjoo-trial/releases/b1-20261201/ready/deploy/trial/compose.yaml',
    'rollback=/home/ubuntu/basjoo-trial/releases/b1-20261201/ready/deploy/trial/compose.rollback.yaml',
    rollback
      ? '"${d[@]}" compose -f "$base" -f "$rollback" up -d --no-deps --no-build --pull never backend'
      : '"${d[@]}" compose -f "$base" up -d --no-deps --no-build --pull never backend',
    'healthy=false',
    'for attempt in {1..40}; do',
    '  if [ "$("${d[@]}" inspect basjoo-trial-backend-1 --format "{{.State.Health.Status}}")" = healthy ]; then healthy=true; break; fi',
    '  sleep 2',
    'done',
    '"$healthy" || { printf "Backend failed readiness\\n"; exit 1; }',
    '"${d[@]}" exec basjoo-trial-web-1 nginx -s reload',
    'curl -fsS --retry 3 --retry-delay 1 http://100.116.247.49:8085/health',
    'printf "\\n"',
  ].join('\n');
  execFileSync('ssh', ['-o', 'BatchMode=yes', 'meow-aws', command], {
    stdio: ['ignore', 'inherit', 'inherit'], timeout: 180000,
  });
}

async function checkPersistentState(phase, expectedImage) {
  const response = await fetch(base + '/api/v1/agents', {
    headers: { Authorization: `Bearer ${token}` }, signal: AbortSignal.timeout(15000),
  });
  assert.equal(response.status, 200, 'The pre-update token must remain valid');
  const data = await response.json();
  assert.ok(data.agents.some(agent => agent.id === 'agt_c5ad682c2dd3'));
  const image = execFileSync('ssh', ['-o', 'BatchMode=yes', 'meow-aws',
    'sudo -n docker --host unix:///var/run/docker.sock inspect basjoo-trial-backend-1 --format "{{.Image}}"'],
  { encoding: 'utf8' }).trim();
  assert.equal(image, expectedImage, 'Backend image identity');
  results.push({ phase, health: true, preUpdateTokenValid: true, trialAgentPreserved: true, image });
  console.log(`PASS ${phase}: health, token, existing agent and expected image`);
}

try {
  const response = await fetch(base + '/api/admin/login', {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email: credentials.email, password: credentials.password }),
    signal: AbortSignal.timeout(15000),
  });
  assert.equal(response.status, 200, 'Pre-update login');
  token = (await response.json()).access_token;
  const b0 = 'sha256:11b364ed5dcbf378ead972e3fd0e6fd99f0413a91af05da75bfa1b1bd7ddd289';
  const b1 = 'sha256:5bf939b149a5a152090cb56e1651116099e5332ac32e77cf3c3bc04ab9a8c212';
  switchBackend(false);
  await checkPersistentState('B1 upgrade', b1);
  switchBackend(true);
  await checkPersistentState('B0 rollback', b0);
  switchBackend(false);
  await checkPersistentState('B1 reapply', b1);
  fs.writeFileSync(new URL('./artifacts/b1-20261201/switch-proof.json', import.meta.url),
    JSON.stringify({ at: new Date().toISOString(), results, realModelCalls: 0 }, null, 2));
} catch (error) {
  console.error(`FAIL switch verification: ${error.message}`);
  try { switchBackend(true); console.error('Restored B0 after failed verification'); }
  catch { console.error('Automatic B0 recovery failed; manual recovery required'); }
  process.exitCode = 1;
}
