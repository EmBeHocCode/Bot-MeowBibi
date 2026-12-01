import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const source = 'C:/Users/Meow/.codex/visualizations/2026/10/26/vynx-catalog-release';
const dir = path.join(root,'deploy/trial/artifacts/vynx-canary-20261201');
const ready = path.join(dir,'ready');
assert.ok(!fs.existsSync(ready),'Candidate already exists');
const backup = JSON.parse(fs.readFileSync(path.join(dir,'before.json'),'utf8'));
const hash = file => createHash('sha256').update(fs.readFileSync(file)).digest('hex');
function replaceOnce(text, before, after) {
  assert.equal(text.split(before).length,2,'Scoped source hook not unique');
  return text.replace(before,after);
}
for (const {file,sha256} of backup.files) {
  const old = path.join(dir,'before',file);
  assert.equal(hash(old),sha256);
  let content = fs.readFileSync(old,'utf8');
  if (file.endsWith('support_ai.php')) {
    content = replaceOnce(content,"require_once __DIR__ . '/admin_permissions.php';", "require_once __DIR__ . '/admin_permissions.php';\nrequire_once __DIR__ . '/basjoo_trial.php';");
    content = replaceOnce(content,'    $config = vynx_ai_bridge_config();',
      '    $trialReply = vynx_basjoo_trial_reply($job, $settings);\n    if ($trialReply !== null) return $trialReply;\n    $config = vynx_ai_bridge_config();');
  } else if (file.endsWith('support_chat.php')) {
    content = replaceOnce(content,"        $job = $result['job'];", "        $job = $result['job'];\n        $job['basjoo_trial_actor'] = $isAuthenticated ? array_intersect_key($data_user, array_flip(['id', 'username', 'level', 'banned'])) : [];");
    content = replaceOnce(content,"        'support_profile' => vynx_ai_account_public_profile($db),",
      "        'support_profile' => vynx_ai_account_public_profile($db),\n        'basjoo_trial' => vynx_basjoo_trial_selected($isAuthenticated ? $data_user : [], vynx_basjoo_trial_config()),");
  } else content = fs.readFileSync(path.join(source,file),'utf8');
  fs.mkdirSync(path.dirname(path.join(ready,file)),{recursive:true});
  fs.writeFileSync(path.join(ready,file),content);
}
const additions = ['backend/services/basjoo_trial.php','backend/services/basjoo_navigation.json','tests/basjoo-trial.php'];
for (const file of additions) {
  fs.mkdirSync(path.dirname(path.join(ready,file)),{recursive:true});
  fs.copyFileSync(path.join(source,file),path.join(ready,file));
}
assert.equal(hash(path.join(source,'backend/services/basjoo_navigation.json')),hash(path.join(root,'backend/services/vynx_navigation.json')));
const files = [...backup.files.map(row=>row.file),...additions].map(file=>({file,sha256:hash(path.join(ready,file)),bytes:fs.statSync(path.join(ready,file)).size}));
const manifest={at:new Date().toISOString(),files,runtimeFiles:5,bytes:files.reduce((n,f)=>n+f.bytes,0),
  account:'meowbso',requiredRole:'admin',botIdentity:'existing meow-ai',maxManualRequests:10,expiresAfterHours:24,
  changes:'Three existing support files and two new helper assets; no admin code/settings/DB/schema/restart'};
fs.writeFileSync(path.join(dir,'manifest.json'),JSON.stringify(manifest,null,2));
console.log(JSON.stringify(manifest));
