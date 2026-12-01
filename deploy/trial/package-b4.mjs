import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const output = path.join(root, 'deploy/trial/artifacts/b4-20261201');
const ready = path.join(output, 'ready');
const hash = file => createHash('sha256').update(fs.readFileSync(file)).digest('hex');
const base = path.join(root, 'deploy/trial/artifacts/timezone-20261201/basjoo-time-20261201.tgz');
assert.equal(hash(base), '83d05a9ee6a4e057abb715efde72c3942125c91b506c9a974b600d75ed4a8127');
assert.ok(!fs.existsSync(ready), 'Candidate source already exists; inspect it instead of overwriting');
fs.mkdirSync(ready, { recursive: true });
function run(command, args, cwd) {
  const result = spawnSync(command, args, { cwd, encoding: 'utf8', maxBuffer: 2 ** 20 });
  assert.equal(result.status, 0, command + ' failed');
}
run('tar', ['-xzf', base, '-C', ready]);
const runtime = [
  'backend/api/v1/endpoints.py', 'backend/services/reply_guidance.py', 'backend/i18n/core.py',
  'backend/i18n/locales/vi_VN/LC_MESSAGES/messages.po', 'backend/i18n/locales/vi_VN/LC_MESSAGES/messages.mo',
  'backend/static/sdk.js', 'frontend-nextjs/index.html',
  'frontend-nextjs/src/components/AdminLayout.tsx', 'frontend-nextjs/src/components/AuthLanguageSwitcher.tsx',
  'frontend-nextjs/src/components/ConsoleLanguageSelect.tsx', 'frontend-nextjs/src/context/AuthContext.tsx',
  'frontend-nextjs/src/i18n/config.ts', 'frontend-nextjs/src/i18n/language.ts',
  'frontend-nextjs/src/locales/en-US/common.json', 'frontend-nextjs/src/locales/vi-VN/common.json',
  'frontend-nextjs/src/locales/vi-VN/auth.json', 'frontend-nextjs/src/services/api.ts',
  'frontend-nextjs/src/views/AccountSettings.tsx', 'widget/src/BasjooWidget.tsx', 'widget/src/locales/vi.ts',
];
const tests = [
  'backend/tests/test_fixed_facts_prompt.py', 'backend/tests/test_i18n_catalog.py',
  'backend/tests/test_qa_items.py', 'backend/tests/test_reply_guidance_prompt.py',
  'frontend-nextjs/tests/unit/AuthLanguageSwitcher.test.tsx',
  'frontend-nextjs/tests/unit/vietnameseLocale.test.tsx', 'frontend-nextjs/tests/unit/citationPresentation.test.ts',
  'widget/tests/unit/vietnamese.test.ts', 'deploy/trial/test_reply_guidance.py',
  'deploy/trial/test_vynx_knowledge.py', 'deploy/trial/vynx_knowledge.py',
];
function enumerate(directory, prefix = '') {
  return fs.readdirSync(directory, { withFileTypes: true }).flatMap(entry => entry.isDirectory()
    ? enumerate(path.join(directory, entry.name), prefix + entry.name + '/') : [prefix + entry.name]);
}
const normalized = file => fs.readFileSync(file, 'utf8').replace(/\r\n/g, '\n');
for (const directory of ['frontend-nextjs/src', 'widget/src', 'backend']) {
  for (const file of enumerate(path.join(ready, directory))) {
    const name = directory + '/' + file;
    if (!runtime.includes(name) && !tests.includes(name)) {
      assert.equal(normalized(path.join(ready, name)), normalized(path.join(root, name)), 'Unrelated source drift: ' + name);
    }
  }
}
for (const directory of ['frontend-nextjs', 'widget']) {
  for (const file of ['package.json', 'package-lock.json']) {
    const name = directory + '/' + file;
    assert.equal(normalized(path.join(ready, name)), normalized(path.join(root, name)), 'Dependency drift');
  }
}
for (const name of [...runtime, ...tests]) {
  fs.mkdirSync(path.dirname(path.join(ready, name)), { recursive: true });
  fs.copyFileSync(path.join(root, name), path.join(ready, name));
}
let compose = fs.readFileSync(path.join(ready, 'deploy/trial/compose.yaml'), 'utf8');
for (const [oldTag, newTag] of [
  ['basjoo-trial-web:time-20261201', 'basjoo-trial-web:b4-20261201'],
  ['basjoo-trial-backend:b1-20261201', 'basjoo-trial-backend:b4-20261201'],
]) {
  assert.equal(compose.split('image: ' + oldTag).length, 2);
  compose = compose.replace('image: ' + oldTag, 'image: ' + newTag);
}
fs.writeFileSync(path.join(ready, 'deploy/trial/compose.yaml'), compose);
fs.cpSync(path.join(output, 'dist'), path.join(ready, 'deploy/trial/web/dist'), { recursive: true });
fs.writeFileSync(path.join(ready, 'deploy/trial/b4-backend.Dockerfile'),
  'FROM basjoo-trial-backend:b1-20261201\n' + runtime.filter(name => name.startsWith('backend/')).map(name =>
    `COPY --chown=basjoo:basjoo ${name} /app/${name.slice('backend/'.length)}\n`).join(''));
fs.writeFileSync(path.join(ready, 'deploy/trial/b4-web.Dockerfile'),
  'FROM basjoo-trial-web:time-20261201\nCOPY deploy/trial/web/dist /usr/share/nginx/html\n');
const files = enumerate(ready).map(name => ({ path: name, sha256: hash(path.join(ready, name)), bytes: fs.statSync(path.join(ready, name)).size }));
assert.ok(!files.some(file => /(?:^|\/)(?:\.env$|\.trial-login|node_modules|data|\.git)(?:\/|$)/.test(file.path)));
fs.writeFileSync(path.join(output, 'manifest.json'), JSON.stringify({ runtime, tests, files }, null, 2));
const archive = path.join(output, 'basjoo-b4-20261201.tgz');
run('tar', ['-czf', archive, '.'], ready);
console.log(JSON.stringify({ archive, bytes: fs.statSync(archive).size, sha256: hash(archive), files: files.length,
  runtimeFiles: runtime.length, testsAndTrialConfig: tests.length }));
