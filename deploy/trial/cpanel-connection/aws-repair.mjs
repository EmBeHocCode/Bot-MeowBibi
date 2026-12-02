// Approved two-route Nginx ACL restoration; never reads keys or calls a model.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
const mode = process.argv[2];
assert.ok(['inspect', 'apply', 'rollback'].includes(mode));
const patch = fs.readFileSync(path.join(root, 'deploy/trial/cpanel-connection/nginx-patch.mjs'), 'utf8');
const remote = `import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import http from 'node:http';
import {createHash} from 'node:crypto';
import {spawnSync} from 'node:child_process';
const input=JSON.parse(fs.readFileSync(0,'utf8'));
const {allowAzureAdminBridge}=await import('data:text/javascript;base64,'+Buffer.from(input.patch).toString('base64'));
const hash=b=>createHash('sha256').update(b).digest('hex');
function run(args){const r=spawnSync(args[0],args.slice(1),{encoding:'utf8',timeout:20000,maxBuffer:262144});assert.equal(r.status,0,'COMMAND_FAILED:'+args[0]);return r.stdout;}
const target=fs.realpathSync('/etc/nginx/sites-enabled/vynx-ai');
assert.equal(target,'/etc/nginx/sites-available/vynx-ai');
const original=fs.readFileSync(target),stat=fs.statSync(target);
function otherSites(){return Object.fromEntries(fs.readdirSync('/etc/nginx/sites-enabled').filter(n=>n!=='vynx-ai').sort().map(n=>[n,hash(fs.readFileSync('/etc/nginx/sites-enabled/'+n))]));}
function baseline(){return run(['docker','inspect','basjoo-trial-backend-1','basjoo-trial-web-1','--format','{{.Id}}|{{.Image}}|{{.State.Health.Status}}']).trim().split('\\n');}
const others=otherSites(),containers=baseline();assert.ok(containers.every(n=>n.endsWith('|healthy')));
const base='/var/backups/meow-ai/cpanel-tailscale-20261202';
async function health(){return await new Promise((resolve,reject)=>{const r=http.get('http://127.0.0.1:10001/health',{timeout:3000},s=>{s.resume();s.on('end',()=>resolve(s.statusCode));});r.on('error',reject);r.on('timeout',()=>r.destroy(Error('HEALTH_TIMEOUT')));});}
function writeAtomic(raw){const tmp=target+'.cpanel-next';assert.ok(!fs.existsSync(tmp));fs.writeFileSync(tmp,raw,{flag:'wx',mode:stat.mode&0o777});fs.chownSync(tmp,stat.uid,stat.gid);fs.renameSync(tmp,target);}
let changed=false,phase='health';
try{
 assert.equal(await health(),200);
 phase='candidate';
 if(input.mode==='inspect'){
  const candidate=Buffer.from(allowAzureAdminBridge(original.toString('utf8')));
  console.log(JSON.stringify({mode:input.mode,target,beforeSha256:hash(original),candidateSha256:hash(candidate),addedAllowRules:2,bytesAdded:candidate.length-original.length,modelCalls:0,serverChanges:false}));
 }else if(input.mode==='apply'){
  const candidate=Buffer.from(allowAzureAdminBridge(original.toString('utf8')));
  assert.ok(!fs.existsSync(base),'BACKUP_ALREADY_EXISTS_REVIEW_FIRST');
  fs.mkdirSync(base,{recursive:true,mode:0o700});fs.chmodSync(base,0o700);
  fs.writeFileSync(base+'/nginx-before.conf',original,{flag:'wx',mode:0o600});
  fs.writeFileSync(base+'/manifest.json',JSON.stringify({target,beforeSha256:hash(original),afterSha256:hash(candidate),otherSites:others,containers}),{flag:'wx',mode:0o600});
  writeAtomic(candidate);changed=true;
  run(['nginx','-t']);run(['systemctl','reload','nginx']);
  assert.equal(await health(),200);assert.deepEqual(otherSites(),others);assert.deepEqual(baseline(),containers);
  assert.equal(hash(fs.readFileSync(target)),hash(candidate));
  console.log(JSON.stringify({mode:input.mode,changed:true,backup:base,addedAllowRules:2,nginxConfigTest:true,nginxReloaded:true,apiHealth:200,productionContainersUnchanged:true,otherSitesUnchanged:true,modelCalls:0,beforeSha256:hash(original),afterSha256:hash(candidate)}));
 }else{
  const m=JSON.parse(fs.readFileSync(base+'/manifest.json','utf8')),old=fs.readFileSync(base+'/nginx-before.conf');
  assert.equal(m.target,target);assert.equal(hash(original),m.afterSha256);assert.equal(hash(old),m.beforeSha256);
  writeAtomic(old);changed=true;run(['nginx','-t']);run(['systemctl','reload','nginx']);assert.equal(await health(),200);
  console.log(JSON.stringify({mode:input.mode,restored:true,apiHealth:200,modelCalls:0}));
 }
}catch(e){
 if(changed&&input.mode==='apply'){writeAtomic(original);run(['nginx','-t']);run(['systemctl','reload','nginx']);}
 const known=['Wrong Nginx site','Already allowed; review current state','Missing deny-all boundary','Unexpected upstream','Overbroad ACL','Ambiguous ACL anchor','Allow must precede deny','Expected exactly two protected admin routes','Duplicate location','Patch changes more than two allow directives','Unclosed Nginx block'];
 console.log(JSON.stringify({ok:false,code:'AWS_ACL_REPAIR_STOPPED',phase,reason:known.find(s=>String(e.message).includes(s))||e.name,automaticRestore:changed&&input.mode==='apply',modelCalls:0}));process.exitCode=1;
}`;
const command = `sudo -n node --input-type=module -e "import('data:text/javascript;base64,${Buffer.from(remote).toString('base64')}')"`;
const result = spawnSync('ssh', ['-o','BatchMode=yes','-o','StrictHostKeyChecking=yes','-o','ConnectTimeout=10','meow-aws',command], {
  input:JSON.stringify({mode,patch}),encoding:'utf8',windowsHide:true,timeout:90000,maxBuffer:65536,
});
let report;
try {report=JSON.parse(result.stdout.trim());}
catch {throw Error('NO_SAFE_REPAIR_REPORT_RAW_OUTPUT_SUPPRESSED');}
const directory=path.join(root,'deploy/trial/artifacts/cpanel-connection-20261202');
fs.mkdirSync(directory,{recursive:true});
fs.writeFileSync(path.join(directory,mode+'-'+Date.now()+'.json'),JSON.stringify(report,null,2),{flag:'wx'});
console.log(JSON.stringify(report));
assert.equal(result.status,0,'REPAIR_STOPPED_REVIEW_REPORT');
