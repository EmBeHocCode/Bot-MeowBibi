import fs from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { TRIAL_BASE, TRIAL_AGENT } from './bridge.mjs';
import { checkReplyPresentation } from './checks.mjs';
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
const directory = path.join(root, 'deploy/trial/artifacts/b5-20261201');
const read = name => JSON.parse(fs.readFileSync(path.join(directory, name), 'utf8'));
const original = read('initial-policy-failure.json');
const intermediate = read('query-string-test-false-positive.json');
const current = read('live.json');
assert.equal(original.turns.length, 1);
assert.equal(intermediate.turns.length, 2);
assert.equal(current.turns.length, 4);
assert.equal(current.status, 'partial-failed-original-policy');
const all = [...original.turns, ...intermediate.turns, ...current.turns];
assert.equal(all.length, 7);
assert.equal(new Set(all.map(turn => turn.id)).size, 7, 'A test case was generated twice');
assert.equal(original.turns[0].failure, 'Unreviewed customer destination');
checkReplyPresentation(intermediate.turns[1].reply);
assert.equal(current.foreignHistoryChecks, 3);
const hash = file => createHash('sha256').update(fs.readFileSync(file)).digest('hex');
const vynx = 'C:/Users/Meow/.codex/visualizations/2026/10/26/vynx-catalog-release';
for (const [file, expected] of Object.entries(current.vynxSource)) assert.equal(hash(path.join(vynx, file)), expected);
for (const [file, expected] of Object.entries(current.inputs)) assert.equal(hash(path.join(root, file)), expected);
const countProgram = 'import sys,json; s=sys.stdin.read(); print(json.dumps({"providerPosts":s.count("HTTP Request: POST https://generativelanguage.googleapis.com"),"retryEvents":s.count("Retrying request"),"errorEvents":s.count("ERROR")+s.count("Traceback")}))';
const result = spawnSync('ssh', ['-o', 'BatchMode=yes', '-o', 'ConnectTimeout=15', 'meow-aws',
  `sudo -n docker --host unix:///var/run/docker.sock logs --since '${original.at}' basjoo-trial-backend-1 2>&1 | python3 -c '${countProgram}'`],
  { encoding: 'utf8', timeout: 60000 });
assert.equal(result.status, 0, 'Could not count provider requests');
const counts = JSON.parse(result.stdout);
assert.equal(counts.providerPosts, all.length, 'Observed provider call count differs from evaluation ledger');
assert.equal(counts.retryEvents, 0);
assert.equal(counts.errorEvents, 0);
const credentials = JSON.parse(fs.readFileSync(path.join(root, '.trial-login.local'), 'utf8'));
const login = await fetch(TRIAL_BASE + '/api/admin/login', { method: 'POST', headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify({ email: credentials.email, password: credentials.password }), signal: AbortSignal.timeout(15000) });
assert.equal(login.status, 200);
const token = (await login.json()).access_token;
const response = await fetch(TRIAL_BASE + '/api/v1/agents/' + TRIAL_AGENT,
  { headers: { Authorization: 'Bearer ' + token }, signal: AbortSignal.timeout(15000) });
assert.equal(response.status, 200);
const agent = await response.json();
assert.equal(agent.api_key_set, true);
assert.equal(agent.kb_id, original.preflight.kb);
assert.equal(agent.model, original.preflight.model);
assert.equal(agent.enable_auto_fetch, false);
assert.equal(agent.enable_context, true);
assert.equal(agent.fallback_mode, 'off');
assert.ok(agent.fixed_facts.includes('không cần đăng nhập để đọc'));
assert.deepEqual(current.before, current.after);
assert.deepEqual(original.before, current.after);
const report = { at: new Date().toISOString(), stage: 'B5', technicalBridge: 'pass', contentAcceptance: 'NOT_ACCEPTED',
  modelTurns: all.length, contentPass: 6, contentFail: 1, correctedTestFalsePositives: 1,
  foreignHistoryDenied: 3, ...counts, unchangedRuntimeContainers: current.after.length,
  unchangedVynxTransportFiles: Object.keys(current.vynxSource).length, agentProtectedMetadataPreserved: true,
  customerDataUsed: false, productionChanged: false, webUiIntegrationTested: false,
  blocker: 'Gemini fabricated payment-payment-refund URL. Trial link guard rejects it, but playground/runtime has not been updated with that guard.',
  remainingApprovedCallsUnused: 1 };
fs.writeFileSync(path.join(directory, 'verification.json'), JSON.stringify(report, null, 2));
console.log(JSON.stringify(report));
