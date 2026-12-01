import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const dir = path.join(root, 'deploy/trial/artifacts/quality-release-20261201');
const manifest = JSON.parse(fs.readFileSync(path.join(dir, 'manifest.json'), 'utf8'));
const base = '/home/ubuntu/basjoo-trial';
const ready = base + '/releases/quality-20261201/ready';
const d = 'sudo -n docker --host unix:///var/run/docker.sock';
const mode = process.argv[2];
assert.ok(['stage', 'test', 'switch', 'verify', 'rollback'].includes(mode));
const ssh = (script, timeout = 120000) => {
  const result = spawnSync('ssh', ['-o', 'BatchMode=yes', '-o', 'ConnectTimeout=15', 'meow-aws', 'bash -se'],
    { input: 'set -euo pipefail\n' + script + '\n', encoding: 'utf8', timeout, windowsHide: true, maxBuffer: 4 * 1024 * 1024 });
  assert.equal(result.status, 0, 'Remote scoped command failed: ' + (result.stderr || '').slice(-1600));
  return result.stdout.trim();
};
const save = (name, data) => fs.writeFileSync(path.join(dir, name), JSON.stringify(data, null, 2));
function snapshot() {
  const names = ['backend', 'web', 'redis', 'qdrant', 'local-embed', 'crawler'].map(name => 'basjoo-trial-' + name + '-1');
  const format = '{"name":{{json .Name}},"id":{{json .Id}},"image":{{json .Config.Image}},"health":{{json .State.Health.Status}},"mounts":{{json .Mounts}}}';
  const containers = ssh(`${d} inspect ${names.join(' ')} --format '${format}'`).split('\n').map(JSON.parse);
  assert.ok(containers.every(c => c.health === 'healthy'), 'An existing trial container is unhealthy');
  return { containers, meowService: ssh('systemctl show meow-ai-bot.service -p MainPID -p ActiveState'),
    timer: ssh('systemctl show basjoo-vynx-guides.timer -p ActiveState -p SubState'),
    unrelated: ssh(`${d} ps --filter label=com.docker.compose.project!=basjoo-trial --format '{{.ID}} {{.Image}}'`),
    current: ssh(`readlink ${base}/current`) };
}
async function agentFingerprint() {
  const credentials = JSON.parse(fs.readFileSync(path.join(root, '.trial-login.local'), 'utf8'));
  const origin = 'http://100.116.247.49:8085';
  assert.equal(new URL(credentials.url).origin, origin);
  const login = await fetch(origin + '/api/admin/login', { method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email: credentials.email, password: credentials.password }), signal: AbortSignal.timeout(15000) });
  assert.equal(login.status, 200, 'Trial login failed');
  const token = (await login.json()).access_token;
  assert.ok(token);
  const response = await fetch(origin + '/api/v1/agents/' + manifest.agent,
    { headers: { Authorization: 'Bearer ' + token }, signal: AbortSignal.timeout(15000) });
  assert.equal(response.status, 200);
  const agent = await response.json();
  assert.equal(agent.api_key_set, true);
  assert.equal(agent.model, 'gemini-3.5-flash-lite');
  assert.equal(agent.kb_id, '3ff794bc-23af-4c8d-9f8d-9084d901fc8b');
  assert.equal(agent.enable_auto_fetch, false);
  assert.equal(agent.enable_context, true);
  assert.equal(agent.fallback_mode, 'off');
  const fields = ['id', 'name', 'description', 'model', 'provider_type', 'kb_id', 'api_key_set', 'enable_context',
    'enable_auto_fetch', 'fallback_mode', 'fixed_facts', 'system_prompt', 'temperature', 'restricted_reply', 'procedure'] ;
  return createHash('sha256').update(JSON.stringify(Object.fromEntries(fields.map(key => [key, agent[key]])))).digest('hex');
}
function imageCheck() {
  const hashes = JSON.stringify(manifest.runtime);
  const python = `import hashlib,json,pathlib; files=json.loads(${JSON.stringify(hashes)}); `
    + 'assert all(hashlib.sha256(pathlib.Path("/app/"+f["path"][8:]).read_bytes()).hexdigest()==f["sha256"] for f in files); '
    + 'from services.vynx_navigation import enabled_for_agent,finalize_reply; '
    + 'assert enabled_for_agent("agt_bf652d192eb5","agt_bf652d192eb5"); '
    + 'assert not enabled_for_agent("agt_bf652d192eb5","agt_000000000000"); '
    + 'assert "https://vynxcloud.me/policies/payment-refund" in finalize_reply("[[vynx:payment-refund]]","en-US").text; '
    + 'print("5 runtime hashes and pure navigation import passed")';
  return ssh(`${d} run --rm --network none --read-only --memory 128m --pids-limit 64 -e PYTHONDONTWRITEBYTECODE=1 --entrypoint python basjoo-trial-backend:quality-20261201 -c '${python}'`);
}
if (mode === 'stage') {
  assert.ok(!fs.existsSync(path.join(dir, 'staged.json')), 'Already staged; inspect evidence instead of overwriting');
  save('before.json', { ...snapshot(), agentFingerprint: await agentFingerprint() });
  assert.equal(ssh(`readlink ${base}/current`), base + '/releases/b4p2-20261201/ready');
  const archive = path.join(dir, manifest.archive);
  assert.equal(createHash('sha256').update(fs.readFileSync(archive)).digest('hex'), manifest.sha256);
  ssh(`[ "$(df -B1 --output=avail / | tail -1 | tr -d ' ')" -gt 2147483648 ]
[ "$(awk '/MemAvailable/{print $2}' /proc/meminfo)" -gt 786432 ]
[ ! -e ${base}/releases/quality-20261201 ]
[ ! -e ${base}/${manifest.archive} ]
[ "$(${d} image inspect basjoo-trial-backend:b4p2-20261201 --format '{{.Id}}')" = ${manifest.baseImage} ]`);
  const copy = spawnSync('scp', ['-o', 'BatchMode=yes', archive, `meow-aws:${base}/${manifest.archive}`],
    { encoding: 'utf8', timeout: 120000, windowsHide: true });
  assert.equal(copy.status, 0, 'Scoped archive transfer failed');
  const output = ssh(`[ "$(sha256sum ${base}/${manifest.archive} | cut -d' ' -f1)" = ${manifest.sha256} ]
mkdir -p ${ready}
tar -xzf ${base}/${manifest.archive} -C ${ready}
cd ${ready}
${d} build --network none --pull=false -f deploy/trial/quality-backend.Dockerfile -t basjoo-trial-backend:quality-20261201 .
chmod u+x deploy/trial/switch-quality-release.sh
df -B1 /`, 240000);
  const verification = imageCheck();
  save('staged.json', { at: new Date().toISOString(), output, verification });
  console.log(output + '\n' + verification);
}
if (mode === 'test') {
  assert.ok(fs.existsSync(path.join(dir, 'staged.json')));
  const output = ssh(`timeout 600 bash ${ready}/deploy/trial/test-b4.sh quality-release`, 660000);
  fs.writeFileSync(path.join(dir, 'backend-tests.txt'), output);
  assert.match(output, /269 passed/);
  console.log(output);
}
if (mode === 'switch') {
  assert.match(fs.readFileSync(path.join(dir, 'backend-tests.txt'), 'utf8'), /269 passed/);
  const before = JSON.parse(fs.readFileSync(path.join(dir, 'before.json'), 'utf8'));
  assert.deepEqual(snapshot().containers, before.containers, 'Runtime changed since preflight');
  assert.equal(await agentFingerprint(), before.agentFingerprint);
  imageCheck();
  console.log(ssh(`bash ${ready}/deploy/trial/switch-quality-release.sh apply`, 180000));
  try {
    assert.equal(await agentFingerprint(), before.agentFingerprint, 'Agent configuration changed');
  } catch {
    console.log(ssh(`bash ${ready}/deploy/trial/switch-quality-release.sh rollback`, 180000));
    throw Error('Post-switch agent verification failed; previous backend restored');
  }
  save('switched.json', { at: new Date().toISOString(), imageCheck: imageCheck(), paidCalls: 0 });
}
if (mode === 'verify') {
  const before = JSON.parse(fs.readFileSync(path.join(dir, 'before.json'), 'utf8'));
  const after = snapshot();
  for (const c of before.containers.filter(c => c.name !== '/basjoo-trial-backend-1')) {
    assert.deepEqual(after.containers.find(other => other.name === c.name), c, 'An unrelated trial service changed');
  }
  const backend = after.containers.find(c => c.name === '/basjoo-trial-backend-1');
  assert.equal(backend.image, 'basjoo-trial-backend:quality-20261201');
  assert.deepEqual(backend.mounts, before.containers.find(c => c.name === backend.name).mounts);
  for (const key of ['timer', 'meowService', 'unrelated']) assert.equal(after[key], before[key], key + ' changed');
  assert.equal(after.current, ready);
  assert.equal(await agentFingerprint(), before.agentFingerprint);
  const guard = ssh(`${d} exec basjoo-trial-backend-1 python -c 'import os; assert os.environ.get("VYNX_CUSTOMER_NAVIGATION_AGENT_IDS")=="agt_bf652d192eb5"; print("exact Gemini Demo opt-in verified")'`);
  const health = await fetch('http://100.116.247.49:8085/health', { signal: AbortSignal.timeout(10000) });
  assert.equal(health.status, 200);
  const capacity = ssh('df -B1 /\nfree -m');
  save('verification.json', { at: new Date().toISOString(), after, guard, agentUnchanged: true, health: 200,
    capacity, runtimeHashes: imageCheck(), modelCallsMadeByThisVerification: 0,
    acceptanceEvidence: fs.existsSync(path.join(dir, 'live-acceptance.json')) ? 'live-acceptance.json' : null });
  console.log(JSON.stringify({ healthyServices: after.containers.length, guard, agentUnchanged: true, health: 200, capacity }));
}
if (mode === 'rollback') console.log(ssh(`bash ${ready}/deploy/trial/switch-quality-release.sh rollback`, 180000));
