import fs from 'node:fs';
import assert from 'node:assert/strict';
import {randomBytes} from 'node:crypto';
const origin='https://vynxcloud.me';
const cookies=new Map();
async function request(url,options={}){
 const response=await fetch(url,{...options,redirect:'error',headers:{'User-Agent':'VynxSupportReadiness/1.0 (synthetic; no messages)',
  ...(cookies.size?{Cookie:[...cookies].map(([k,v])=>k+'='+v).join('; ')}:{}),...options.headers},signal:AbortSignal.timeout(20000)});
 for(const raw of response.headers.getSetCookie()){
  const pair=raw.split(';',1)[0],split=pair.indexOf('=');if(split>0)cookies.set(pair.slice(0,split),pair.slice(split+1));
 }
 assert.equal(response.status,200,'Guest readiness HTTP failure; no retry');
 return response;
}
const report={at:new Date().toISOString(),syntheticGuest:true,validChatMessagesSent:0,modelCalls:0};
const html=await(await request(origin+'/')).text();
const match=html.match(/window\.vynxSupportChatConfig\s*=\s*(\{[^\r\n]*\});/);
assert.ok(match,'Public support configuration not found');
const config=JSON.parse(match[1]);
assert.equal(config.isAuthenticated,false,'Expected a separate anonymous HTTP session');
assert.ok(typeof config.csrfToken==='string'&&config.csrfToken.length>16);
const endpoint=new URL(config.endpoint,origin);
assert.equal(endpoint.origin,origin);assert.equal(endpoint.pathname,'/model/support-chat');
const guest=randomBytes(32).toString('hex'),visit=randomBytes(32).toString('hex');
let cleanupAllowed=false;
async function action(name){
 const body=new URLSearchParams({action:name,csrf_token:config.csrfToken,guest_token:guest,visit_token:visit});
 const result=await(await request(endpoint,{method:'POST',headers:{Origin:origin,'Content-Type':'application/x-www-form-urlencoded'},body})).json();
 assert.equal(result.status,'success','Guest readiness application failure');
 return result;
}
try{
 const result=await action('bootstrap');
 assert.equal(result.is_authenticated,false);assert.equal(result.user_id,null);
 assert.equal(result.ticket_id,null,'Never touch an existing ticket');
 assert.deepEqual(result.replies,[],'Never inspect an existing conversation');
 cleanupAllowed=true;
 assert.equal(result.ai_navigation,true,'Operational support not selected for guest');
 assert.equal(result.basjoo_trial,false,'Old trial flag must be off');
 assert.ok(['ai','human'].includes(result.support_mode));
 Object.assign(report,{guestBootstrap:'pass',operationalNavigation:true,trialFlag:false,supportMode:result.support_mode,
  emptyConversation:true,existingCustomerDataRead:false});
}finally{
 if(cleanupAllowed){const ended=await action('end');assert.equal(ended.ended,true);report.emptySyntheticVisitEnded=true;}
}
fs.writeFileSync(new URL('./artifacts/support-production-20261201/guest-verification.json',import.meta.url),JSON.stringify(report,null,2),{flag:'wx'});
console.log(JSON.stringify(report));
