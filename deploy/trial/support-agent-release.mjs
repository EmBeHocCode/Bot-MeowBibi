import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {fileURLToPath} from 'node:url';
const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'../..');
const directory=path.join(root,'deploy/trial/artifacts/support-production-20261201');
fs.mkdirSync(directory,{recursive:true});
const mode=process.argv[2];
assert.ok(['plan','apply','verify','rollback'].includes(mode));
const origin='http://100.116.247.49:8085';
const id='agt_bf652d192eb5';
const credentials=JSON.parse(fs.readFileSync(path.join(root,'.trial-login.local'),'utf8'));
assert.equal(new URL(credentials.url).origin,origin);
let token;
async function api(route,method='GET',body){
 const result=await fetch(origin+route,{method,headers:{'Content-Type':'application/json',...(token?{Authorization:'Bearer '+token}:{})},
  ...(body?{body:JSON.stringify(body)}:{}),signal:AbortSignal.timeout(15000)});
 assert.equal(result.status,200,'Agent configuration request failed; no retry');
 return result.json();
}
token=(await api('/api/admin/login','POST',{email:credentials.email,password:credentials.password})).access_token;
assert.ok(token);
const current=await api('/api/v1/agents/'+id);
assert.equal(current.api_key_set,true);assert.equal(current.model,'gemini-3.5-flash-lite');
assert.equal(current.enable_context,true);assert.equal(current.enable_auto_fetch,false);assert.equal(current.fallback_mode,'off');
assert.equal(current.kb_id,'3ff794bc-23af-4c8d-9f8d-9084d901fc8b');
const editable=['name','description','system_prompt','fixed_facts','ai_disclosure'];
const projection=agent=>Object.fromEntries(editable.map(key=>[key,agent[key]??null]));
const protectedFields=['model','provider_type','api_key_set','kb_id','enable_context','enable_auto_fetch','fallback_mode','temperature','api_base_url'];
const fingerprint=agent=>createHash('sha256').update(JSON.stringify(Object.fromEntries(protectedFields.map(key=>[key,agent[key]])))).digest('hex');
const file=path.join(directory,'agent-support-plan.json');
if(mode==='plan'){
 assert.ok(!fs.existsSync(file),'Plan already exists; do not replace rollback metadata');
 const before=projection(current);
 // Keep the internal name: the existing daily knowledge publisher checks it.
 const after={...before,description:'Vynx customer support; reviewed knowledge only; no realtime integration or actions'};
 const old='Đây là bản thử riêng, không phải widget đang hoạt động trên Vynx.';
 const replacement='Bạn đang hỗ trợ khách hàng Vynx qua khung chat của website.';
 let replacements=0;
 for(const field of ['system_prompt','fixed_facts'])if(typeof after[field]==='string'){
  replacements+=after[field].split(old).length-1;
  after[field]=after[field].replaceAll(old,replacement);
 }
 if(typeof after.ai_disclosure==='string')after.ai_disclosure=after.ai_disclosure.replace('Trợ lý AI thử nghiệm với hướng dẫn Vynx.','Trợ lý AI hỗ trợ sử dụng Vynx.');
 assert.ok(replacements>=1,'Expected trial disclaimer not found; inspect source rather than rewrite prompt');
 const patches=editable.filter(key=>before[key]!==after[key]);
 fs.writeFileSync(file,JSON.stringify({at:new Date().toISOString(),before,after,protectedFingerprint:fingerprint(current),patches},null,2),{flag:'wx'});
 console.log(JSON.stringify({agent:id,fields:patches,trialDisclaimerReplacements:replacements,modelCalls:0,keysOrKbChanged:false}));
}else{
 const plan=JSON.parse(fs.readFileSync(file,'utf8'));
 assert.equal(fingerprint(current),plan.protectedFingerprint,'Protected agent setting changed');
 if(mode==='apply'){
  assert.deepEqual(projection(current),plan.before,'Agent prompt changed since review');
  await api('/api/v1/agent?agent_id='+id,'PUT',Object.fromEntries(plan.patches.map(key=>[key,plan.after[key]])));
 }
 if(mode==='rollback'){
  assert.deepEqual(projection(current),plan.after,'Agent changed after release; refusing overwrite');
  await api('/api/v1/agent?agent_id='+id,'PUT',Object.fromEntries(plan.patches.map(key=>[key,plan.before[key]])));
 }
 const checked=await api('/api/v1/agents/'+id);
 assert.equal(fingerprint(checked),plan.protectedFingerprint,'Protected agent settings changed');
 assert.deepEqual(projection(checked),mode==='rollback'?plan.before:plan.after);
 const evidence={at:new Date().toISOString(),agent:id,action:mode,protectedSettingsUnchanged:true,modelCalls:0};
 fs.writeFileSync(path.join(directory,'agent-'+mode+'.json'),JSON.stringify(evidence,null,2));
 console.log(JSON.stringify(evidence));
}
