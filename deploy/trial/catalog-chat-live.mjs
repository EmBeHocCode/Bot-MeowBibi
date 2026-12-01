// Approved <=4 Gemini attempts: reserve the public API's full retry allowance.
import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
import {randomBytes} from 'node:crypto';
import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'../..');
const release=process.argv[2]||'catalog-chat-20261202';
assert.ok(['catalog-chat-20261202','catalog-worker-20261202','catalog-reference-20261202'].includes(release),'Unknown approved release');
const directory=path.join(root,'deploy/trial/artifacts',release);
const ledgerFile=path.join(directory,'live-budget.json');
assert.ok(JSON.parse(fs.readFileSync(path.join(directory,'approval.json'))).geminiLimit===4);
assert.ok(fs.existsSync(path.join(directory,'applied.json')),'Backend not deployed');
assert.ok(!fs.existsSync(ledgerFile),'Live evaluation already attempted; no automatic retry');
const ledger={maxAttempts:4,reservedAttempts:0,turns:[],oldBudgetUntouched:true};
const save=()=>fs.writeFileSync(ledgerFile,JSON.stringify(ledger,null,2));
save();
function reserve(surface,maxAttempts,question){
 assert.ok(ledger.reservedAttempts+maxAttempts<=4,'Approved attempt budget exhausted');
 const item={surface,maxAttempts,question,status:'reserved',at:new Date().toISOString()};
 ledger.reservedAttempts+=maxAttempts;ledger.turns.push(item);save();return item;
}
function shell(host,command,input){
 const r=spawnSync('ssh',['-o','BatchMode=yes','-o','StrictHostKeyChecking=yes','-o','ConnectTimeout=10',host,command],
  {input,encoding:'utf8',timeout:135000,windowsHide:true,maxBuffer:300000});
 assert.equal(r.status,0,'Sanitized live helper failed; do not retry');
 return r.stdout.trim();
}
function lastJson(text){return JSON.parse(text.split(/\r?\n/).at(-1));}
assert.equal(shell('meow-aws',"sudo -n docker inspect basjoo-trial-backend-1 --format '{{.Image}}'"),
 JSON.parse(fs.readFileSync(path.join(directory,'applied.json'))).image,'Approved release is not currently running');
const worker=lastJson(shell('meow-aws','sudo -n docker exec -i --user 999:999 basjoo-trial-backend-1 python -I -',
 `import importlib.util,os,sys,json\nspec=importlib.util.spec_from_file_location('catalog_worker','/app/services/vynx_catalog.py');m=importlib.util.module_from_spec(spec);sys.modules[spec.name]=m;spec.loader.exec_module(m)\nc=m.load_customer_catalog(os.environ.get('VYNX_CUSTOMER_CATALOG_FILE',''),'agt_bf652d192eb5',2)\nprint(json.dumps({'uid':os.getuid(),'gid':os.getgid(),'available':c.available}))\n`));
assert.ok(worker.uid===999&&worker.gid===999&&worker.available,'Actual worker cannot read current catalog; no model call permitted');
const settings=lastJson(shell('meow-aws','sudo -n docker exec -i --user 999:999 -e BASJOO_TEST_MODE=1 basjoo-trial-backend-1 python -',
 'from config import settings\nimport json\nprint(json.dumps({"attempts":settings.llm_retry_attempts}))\n'));
assert.ok(Number.isInteger(settings.attempts)&&settings.attempts>=1&&settings.attempts<=3,'Unexpected public retry budget');
const publicCatalog=lastJson(shell('meow-aws','python3 -',`import json,datetime\np='/home/ubuntu/basjoo-trial/catalog-sync/data/public-catalog.v1.json'\nd=json.load(open(p)); assert d['workspace_id']==2 and d['purpose']=='public_reference'; assert datetime.datetime.fromisoformat(d['valid_until'].replace('Z','+00:00'))>datetime.datetime.now(datetime.timezone.utc)\nprint(json.dumps({'plans':[{k:r[k] for k in ['product_kind','name','price_vnd','billing_months','provider_mode','availability']} for r in d['plans']]},ensure_ascii=True))\n`));
const origin='https://vynxcloud.me';
const cookies=new Map();
async function request(url,options={}){
 const r=await fetch(url,{...options,redirect:'error',headers:{'User-Agent':'VynxCatalogAcceptance/1.0 (synthetic)',
  ...(cookies.size?{Cookie:[...cookies].map(([k,v])=>k+'='+v).join('; ')}:{}),...options.headers},signal:AbortSignal.timeout(120000)});
 for(const raw of r.headers.getSetCookie()){const v=raw.split(';',1)[0],i=v.indexOf('=');if(i>0)cookies.set(v.slice(0,i),v.slice(i+1));}
 assert.equal(r.status,200,'Synthetic website request failed; no retry');return r;
}
const page=await(await request(origin+'/')).text();
const config=JSON.parse(page.match(/window\.vynxSupportChatConfig\s*=\s*(\{[^\r\n]*\});/)?.[1]||'null');
assert.ok(config&&!config.isAuthenticated&&config.csrfToken);
const endpoint=new URL(config.endpoint,origin);assert.equal(endpoint.origin,origin);assert.equal(endpoint.pathname,'/model/support-chat');
const guest=randomBytes(32).toString('hex'),visit=randomBytes(32).toString('hex'),marker=randomBytes(5).toString('hex');
let ownVisit=false;
async function action(name,extra={}){
 const body=new URLSearchParams({action:name,csrf_token:config.csrfToken,guest_token:guest,visit_token:visit,...extra});
 const data=await(await request(endpoint,{method:'POST',headers:{Origin:origin,'Content-Type':'application/x-www-form-urlencoded'},body})).json();
 assert.equal(data.status,'success','Synthetic chat application request failed');return data;
}
const fold=text=>text.normalize('NFD').replace(/[\u0300-\u036f]/g,'').replaceAll('đ','d').toLowerCase();
try{
 const boot=await action('bootstrap');ownVisit=true;
 ledger.syntheticMarker=marker;save();
 assert.equal(boot.ticket_id,null);assert.deepEqual(boot.replies,[],'Unexpected pre-existing conversation');
 assert.equal(boot.ai_navigation,true);assert.equal(boot.support_mode,'ai','Human shift active; do not change it for a test');
 const question='Mình có 200.000đ/tháng, muốn thử một blog WordPress nhỏ khoảng 70 lượt xem/ngày, chưa biết Linux. Vynx hiện có gói Hosting nào phù hợp để thử? Cho mình tên gói, giá tham khảo theo tháng, link xem và nói rõ gói đó là DEMO hay cấp Hosting thật.';
 const sent=await action('send',{message:question,guest_name:'KIEM THU CATALOG '+marker,guest_email:'catalog-'+marker+'@example.invalid'});
 ledger.syntheticTicket=sent.ticket_id;save();
 assert.ok(sent.ai_request_id>0,'AI duty changed before generation');
 const turn=reserve('Vynx public HTTP -> PHP bridge -> deployed Basjoo',settings.attempts,question);
 try{
  const result=await action('ai_reply',{reply_id:String(sent.ai_request_id)});
  assert.equal(result.ai_delivered,true,'AI reply not delivered through website');
  const reply=result.replies.filter(r=>r.is_ai).map(r=>r.message).join('\n');
  assert.ok(reply.length>20&&!/AIza[A-Za-z0-9_-]{20,}|\/cpanel|\/admin/.test(reply),'Unsafe/empty reply; text suppressed');
  turn.reply=reply;
  assert.match(fold(reply),/demo|mo phong|thu nghiem/,'Missing DEMO boundary');
  assert.ok(reply.includes('https://vynxcloud.me/home?tab=hosting'),'Missing reviewed Hosting destination');
  const mentioned=publicCatalog.plans.filter(p=>p.product_kind==='hosting'&&p.billing_months===1&&p.price_vnd<=200000&&fold(reply.replace(/[*_]/g,'')).includes(fold(p.name)));
  assert.ok(mentioned.length>0,'No verified named Hosting plan within budget');
  const compact=fold(reply).replace(/[\s.,]/g,'');
  assert.ok(mentioned.some(p=>compact.includes(String(p.price_vnd))||(p.price_vnd%1000===0&&compact.includes(String(p.price_vnd/1000)+'k'))),'Quoted price does not match named public plan');
  turn.namedPlanPriceMatched=true;turn.requiresManualQualityReview=true;
  turn.status='pass';turn.syntheticTicket=sent.ticket_id;save();
 }catch(error){turn.status='failed';turn.error=String(error.message).slice(0,180);save();throw error;}
 // Resolve only this new synthetic visit's HMAC identity through the existing PHP helper.
 const php=`require 'C:/Sites/VynxCloud/backend/services/basjoo_trial.php'; $c=vynx_basjoo_trial_config(); $j=['session'=>'vynx-support-'.hash('sha256','${visit}'),'message'=>'synthetic follow-up','basjoo_trial_actor'=>['id'=>0]]; $p=vynx_basjoo_trial_payload($j,$c); echo json_encode(['session_id'=>$p['session_id'],'visitor_id'=>$p['visitor_id']]);`;
 const ps=`$ErrorActionPreference='Stop';$ProgressPreference='SilentlyContinue';$arg='eval(base64_decode('+[char]39+'${Buffer.from(php).toString('base64')}'+[char]39+'));';& C:\\Tools\\php82\\php.exe -d display_errors=0 -d log_errors=0 -r $arg;if($LASTEXITCODE -ne 0){throw 'Synthetic identity helper failed'}`;
 const identity=lastJson(shell('vynx-azure','powershell.exe -NoProfile -NonInteractive -EncodedCommand '+Buffer.from(ps,'utf16le').toString('base64')));
 const followup='Please continue in English. Briefly recall my budget and daily traffic, then explain whether that DEMO plan can be used as real production hosting. Do not promise performance from those numbers.';
 const next=reserve('Deployed ASGI continuation of the same synthetic website session; process-local retry cap 1',1,followup);
 const payload={agent_id:'agt_bf652d192eb5',...identity,message:followup,locale:'en-US',params:{max_tokens:768,temperature:.3}};
 const py=`import asyncio,json,httpx\nfrom config import settings\nsettings.llm_retry_attempts=1\nfrom services import llm_service\nattempts=0\nasync def once(name,operation):\n global attempts\n attempts+=1\n assert attempts<=1\n return await operation()\nllm_service.retry_llm_operation=once\nfrom main import app\nasync def run():\n async with httpx.AsyncClient(transport=httpx.ASGITransport(app=app),base_url='http://testserver',timeout=110) as client:\n  r=await client.post('/api/v1/chat/stream',json=json.loads(${JSON.stringify(JSON.stringify(payload))}),headers={'Origin':'http://100.116.247.49:8085'})\n  assert r.status_code==200\n  events=[]\n  for block in r.text.split('\\n\\n'):\n   lines=block.splitlines(); name=next((x[6:].strip() for x in lines if x.startswith('event:')),None); data='\\n'.join(x[5:].strip() for x in lines if x.startswith('data:'))\n   if name and data: events.append((name,json.loads(data)))\n  assert not any(n=='error' for n,d in events)\n  done=next(d for n,d in events if n=='done'); assert done.get('mode')=='ai'; text=''.join(d['content'] for n,d in events if n=='content'); assert attempts==1\n  print(json.dumps({'ok':True,'text':text,'attempts':attempts,'sameSession':done.get('session_id')==${JSON.stringify(identity.session_id)}},ensure_ascii=True))\ntry: asyncio.run(run())\nexcept Exception as e: print(json.dumps({'ok':False,'error':type(e).__name__,'attempts':attempts}))\n`;
 try{
  const syntax=spawnSync(path.join(root,'backend/.venv/Scripts/python.exe'),['-I','-c','import ast,sys; ast.parse(sys.stdin.read())'],{input:py,encoding:'utf8',windowsHide:true});
  assert.equal(syntax.status,0,'Continuation helper syntax failed before provider access');
  const data=lastJson(shell('meow-aws','sudo -n docker exec -i --user 999:999 -e BASJOO_TEST_MODE=1 basjoo-trial-backend-1 python -',py));
  assert.ok(data.ok&&data.sameSession&&data.attempts===1,'Bounded continuation failed');
  assert.ok(!/AIza[A-Za-z0-9_-]{20,}|\/cpanel|\/admin/.test(data.text),'Unsafe reply suppressed');
  next.reply=data.text;next.actualAttempts=data.attempts;
  assert.ok(/200/.test(data.text)&&/70/.test(data.text),'Conversation did not retain the supplied budget/traffic');
  assert.match(data.text,/DEMO|demo/,'Continuation lost DEMO boundary');
  next.status='pass';save();
 }catch(error){next.status='failed';next.error=String(error.message).slice(0,180);save();throw error;}
 ledger.status='pass';save();
 console.log(JSON.stringify({passedTurns:2,reservedAttempts:ledger.reservedAttempts,budget:4,webPhpE2E:true,sameSessionContinuation:true,replies:ledger.turns.map(t=>t.reply)}));
}catch(error){ledger.status='failed';ledger.error=String(error.message).slice(0,180);save();throw error;}
finally{
 if(ownVisit){
  try{const ended=await action('end',{end_reason:'user'});ledger.ownSyntheticVisitEnded=ended.ended===true;}
  catch(error){ledger.ownSyntheticVisitEnded=false;ledger.cleanupError=String(error.message).slice(0,180);}
  save();
 }
}
