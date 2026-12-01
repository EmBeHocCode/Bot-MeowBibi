import fs from 'node:fs';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';

function ssh(command) {
  const r = spawnSync('ssh', ['-o', 'BatchMode=yes', '-o', 'ConnectTimeout=12', 'meow-aws', command], { encoding: 'utf8', timeout: 90000 });
  assert.equal(r.status, 0, 'AWS_VERIFICATION_COMMAND_FAILED');
  return r.stdout;
}
const directory = new URL('./artifacts/timezone-20261201/', import.meta.url);
const mode = process.argv[2];
assert.ok(['before', 'after'].includes(mode));
const names = ['backend', 'web', 'redis', 'qdrant', 'local-embed', 'crawler'].map(s => 'basjoo-trial-' + s + '-1');
const format = '{"name":{{json .Name}},"id":{{json .Id}},"image":{{json .Config.Image}},"health":{{json .State.Health.Status}},"mounts":{{json .Mounts}}}';
const containers = ssh(`sudo -n docker --host unix:///var/run/docker.sock inspect ${names.join(' ')} --format '${format}'`)
  .trim().split('\n').map(line => JSON.parse(line));
assert.ok(containers.every(c => c.health === 'healthy'));
const report = { at: new Date().toISOString(), containers };
if (mode === 'after') {
  const before = JSON.parse(fs.readFileSync(new URL('before.json', directory), 'utf8'));
  for (const prior of before.containers.filter(c => !c.name.endsWith('-web-1'))) {
    const current = containers.find(c => c.name === prior.name);
    assert.equal(current.id, prior.id, 'Non-web container restarted');
    assert.deepEqual(current.mounts, prior.mounts);
  }
  assert.equal(containers.find(c => c.name.endsWith('-web-1')).image, 'basjoo-trial-web:time-20261201');
  const base = 'http://100.116.247.49:8085';
  assert.equal((await fetch(base + '/health')).status, 200);
  const html = await (await fetch(base + '/agents/agt_bf652d192eb5/sessions')).text();
  const asset = html.match(/src="([^"]+\.js)"/)?.[1];
  assert.ok(asset);
  const js = await (await fetch(new URL(asset, base))).text();
  assert.ok(js.includes('Asia/Ho_Chi_Minh'));
  const localJS = fs.readFileSync(new URL('dist/' + asset.replace(/^\//, ''), directory), 'utf8');
  assert.equal(createHash('sha256').update(js).digest('hex'), createHash('sha256').update(localJS).digest('hex'), 'Served bundle differs from tested build');
  const credentials = JSON.parse(fs.readFileSync(new URL('../../.trial-login.local', import.meta.url), 'utf8'));
  const login = await fetch(base + '/api/admin/login', { method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email: credentials.email, password: credentials.password }) });
  assert.equal(login.status, 200);
  const token = (await login.json()).access_token;
  const agent = await (await fetch(base + '/api/v1/agents/agt_bf652d192eb5', { headers: { Authorization: 'Bearer ' + token } })).json();
  assert.equal(agent.kb_id, '3ff794bc-23af-4c8d-9f8d-9084d901fc8b');
  assert.equal(agent.api_key_set, true);
  report.publicBundleVerified = true;
  report.agentKnowledgeAndKeyPreserved = true;
  report.nonWebContainersUnchanged = true;
  report.modelCalls = 0;
}
fs.writeFileSync(new URL(mode + '.json', directory), JSON.stringify(report, null, 2));
console.log(JSON.stringify({ mode, healthyContainers: containers.length, nonWebContainersUnchanged: report.nonWebContainersUnchanged,
  bundleVerified: report.publicBundleVerified, knowledgePreserved: report.agentKnowledgeAndKeyPreserved, modelCalls: 0 }));
