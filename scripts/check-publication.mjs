// Report paths/rules only, never matched credentials or file contents.
import fs from 'node:fs';
import path from 'node:path';
import {spawnSync} from 'node:child_process';

const staged = process.argv.includes('--staged');
const args = staged ? ['ls-files', '--cached', '-z']
  : ['ls-files', '--cached', '--others', '--exclude-standard', '-z'];
const result = spawnSync('git', args, {encoding: 'buffer', windowsHide: true, maxBuffer: 8 * 1024 ** 2});
if (result.status !== 0) throw new Error('Cannot enumerate publication files');
const files = [...new Set(result.stdout.toString('utf8').split('\0').filter(Boolean))];
const findings = [];
const credentialRules = [
  ['private-key', /-----BEGIN (?:RSA |EC |OPENSSH |DSA )?PRIVATE KEY-----/g],
  ['google-api-key', /AIza[0-9A-Za-z_-]{30,50}/g],
  ['github-token', /\b(?:gh[pousr]_[A-Za-z0-9]{30,}|github_pat_[A-Za-z0-9_]{40,})\b/g],
  ['aws-access-id', /\b(?:AKIA|ASIA)[A-Z0-9]{16}\b/g],
  ['provider-secret', /\bsk-(?:proj-|ant-)?[A-Za-z0-9_-]{24,}\b/g],
  ['groq-secret', /\bgsk_[A-Za-z0-9]{30,}\b/g],
  ['credential-url', /https?:\/\/[^\s/:@]+:[^\s/@]{8,}@/g],
];
let bytes = 0;
for (const file of files) {
  const name = path.posix.basename(file);
  if ((/^\.env(?:\.|$)/.test(name) && name !== '.env.example')
      || /\.(?:pem|key|p12|pfx|db|sqlite|sqlite3|tgz|tar|zip)$|\.private\.json$|\.db-(?:wal|shm|journal)$/i.test(name)
      || /(?:^|\/)(?:\.trial-login[^/]*|node_modules|\.venv|\.pytest_dbs|\.pytest_uploads)(?:\/|$)/.test(file)
      || /^(?:backups|deploy\/trial\/(?:artifacts|private))\//.test(file)) {
    findings.push({path: file, rule: 'runtime-or-private-path'});
    continue;
  }
  const data = staged ? spawnSync('git', ['show', ':' + file], {
    windowsHide: true, maxBuffer: 16 * 1024 ** 2,
  }) : {status: 0, stdout: fs.readFileSync(file)};
  if (data.status !== 0) throw new Error('Cannot inspect publication file: ' + file);
  const raw = data.stdout;
  bytes += raw.length;
  if (raw.length > 10 * 1024 ** 2) findings.push({path: file, rule: 'large-file'});
  if (raw.includes(0)) continue;
  const text = raw.toString('utf8');
  for (const [rule, pattern] of credentialRules) {
    pattern.lastIndex = 0;
    for (const match of text.matchAll(pattern)) {
      findings.push({path: file, rule, line: text.slice(0, match.index).split('\n').length});
    }
  }
}
console.log(JSON.stringify({scope: staged ? 'Git index' : 'tracked and non-ignored files', files: files.length,
  bytes, findings, limitations: 'Pattern checks do not prove absence of every secret; manual diff/path review required.'}, null, 2));
if (findings.length) process.exitCode = 1;
