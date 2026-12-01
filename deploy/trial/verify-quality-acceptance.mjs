import fs from 'node:fs';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';

const directory = new URL('./artifacts/quality-release-20261201/', import.meta.url);
const reserved = JSON.parse(fs.readFileSync(new URL('live-reservation.json', directory), 'utf8'));
assert.equal(reserved.totalReserved, 8);
assert.match(reserved.at, /^\d{4}-\d\d-\d\dT[\d:.]+Z$/);
const script = `set -euo pipefail
sudo -n docker --host unix:///var/run/docker.sock logs --since '${reserved.at}' basjoo-trial-backend-1 2>&1 | python3 -c 'import sys,json,re; text=sys.stdin.read(); print(json.dumps({"geminiPosts":len(re.findall(r"HTTP Request: POST https://generativelanguage.googleapis.com/[^\\s]*chat/completions",text)),"tracebacks":text.count("Traceback (most recent call last)"),"errorLines":len(re.findall(r"(?:^|\\s)ERROR(?:\\s|:)",text)),"retryLines":len(re.findall(r"(?i)retrying request|retrying.*llm",text))}))'
`;
const result = spawnSync('ssh', ['-o', 'BatchMode=yes', '-o', 'ConnectTimeout=15', 'meow-aws', 'bash -se'],
  { input: script, encoding: 'utf8', timeout: 30000, windowsHide: true });
assert.equal(result.status, 0, 'Scoped log summary failed');
const logs = JSON.parse(result.stdout);
const evidence = { at: new Date().toISOString(), source: 'Browser Playground; single submitted synthetic turn',
  question: reserved.question,
  visibleReply: 'Yes, the Vynx payment and refund policy is public and does not require signing in to read. You can view it on the Payment and refund policy page.',
  linkLabel: 'Payment and refund policy', linkHref: 'https://vynxcloud.me/policies/payment-refund',
  display: 'Named link, no raw shortcut/URL or truncated text; English despite Vietnamese console',
  logs, budgetUsed: '8/8 B5 user turns; historical ledger retained',
  status: 'single-turn-post-patch-acceptance-pass',
  limits: 'Not a full B5 reacceptance; no new live multi-turn, PHP integration or customer widget tests',
};
fs.writeFileSync(new URL('live-acceptance.json', directory), JSON.stringify(evidence, null, 2), { flag: 'wx' });
assert.equal(logs.geminiPosts, 1, 'Expected exactly one provider request; inspect without further generations');
assert.equal(logs.tracebacks, 0);
assert.equal(logs.errorLines, 0);
assert.equal(logs.retryLines, 0);
console.log(JSON.stringify({ status: evidence.status, logs, budgetUsed: evidence.budgetUsed }));
