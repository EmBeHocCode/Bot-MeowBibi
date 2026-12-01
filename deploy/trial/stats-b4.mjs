import fs from 'node:fs';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
const phase = process.argv[2];
assert.ok(['initial', 'final'].includes(phase));
const python = `import sys,re,json; s=sys.stdin.read(); print(json.dumps({"providerPosts":len(re.findall("HTTP Request: POST https://generativelanguage.googleapis.com",s)),"retryEvents":len(re.findall("Retrying request",s)),"errorEvents":len(re.findall("ERROR|Traceback",s))}))`;
const result = spawnSync('ssh', ['-o', 'BatchMode=yes', 'meow-aws',
  `sudo -n docker --host unix:///var/run/docker.sock logs basjoo-trial-backend-1 2>&1 | python3 -c '${python}'`], { encoding: 'utf8' });
assert.equal(result.status, 0, 'Could not count runtime events');
const report = { at: new Date().toISOString(), phase, ...JSON.parse(result.stdout) };
fs.writeFileSync(new URL('./artifacts/b4-20261201/log-counts-' + phase + '.json', import.meta.url), JSON.stringify(report, null, 2));
console.log(JSON.stringify(report));
