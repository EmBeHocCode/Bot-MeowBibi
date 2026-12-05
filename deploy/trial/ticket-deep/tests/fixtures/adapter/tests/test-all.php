<?php
declare(strict_types=1);
$root=realpath($argv[1]);require __DIR__.'/test-all-fixture.php';
require $root.'/fixture-dependencies/admin_permissions.php';require $root.'/fixture-dependencies/notifications.php';
require $root.'/backend/services/ticket_auto.php';$checks=0;$now=1796371200;
function check(bool $value,string $label):void{global $checks;$checks++;if(!$value)throw new RuntimeException('FAIL '.$checks.': '.$label);}
function config():array{return ['enabled'=>true,'revision'=>1,'scope'=>'all_new','afterTicketId'=>100,'afterReplyId'=>1000,'claimKey'=>str_repeat('synthetic-all-new-',3)];}
function answer():array{return ['body'=>'Đã tiếp nhận sự cố, ticket vẫn mở để nhân viên hỗ trợ.','requiresHuman'=>true,'keepOpen'=>true,'category'=>'outage','priority'=>'high'];}
function claim(AllTicketFakeDatabase $db,int $ticket=101):VynxTicketAutoPrepared{global $now;$out=vynx_ticket_auto_prepare($db,'config',$ticket,$now);check($out['status']==='claimed','durable dynamic claim');return $out['prepared'];}

$db=new AllTicketFakeDatabase();check(vynx_ticket_auto_prepare($db,fn()=>null,101,$now)['status']==='disabled'&&$db->trace===[],'OFF zero SQL');
foreach([-1,0,2147483648] as $id){$db=new AllTicketFakeDatabase();check(vynx_ticket_auto_prepare($db,'config',$id,$now)['status']==='unavailable'&&$db->trace===[],'invalid trusted ticket ID zero SQL');}
foreach([1,51,100] as $id){$db=new AllTicketFakeDatabase();check(vynx_ticket_auto_prepare($db,'config',$id,$now)===['status'=>'skip','reason'=>'before_activation_ticket']&&$db->trace===[],'no historical ticket backfill zero SQL');}
foreach(['scope','canaryTicket','oldSourceReplyId','afterTicketId','afterReplyId','revision','claimKey'] as $field){$db=new AllTicketFakeDatabase();$c=config();$c[$field]=match($field){'scope'=>'all','afterTicketId'=>-1,'afterReplyId'=>'1000','claimKey'=>'short',default=>0};check(vynx_ticket_auto_prepare($db,fn()=>$c,101,$now)['status']==='unavailable'&&$db->trace===[],'closed all_new config no legacy overrides');}
$db=new AllTicketFakeDatabase();$c=config();$c['afterReplyId']=1001;check(vynx_ticket_auto_prepare($db,fn()=>$c,101,$now)['status']==='skip'&&$db->jobs===[],'old source cannot bypass reply watermark');
$db=new AllTicketFakeDatabase();$p1=claim($db,101);$p2=claim($db,102);
check(!$db->active&&count($db->jobs)===2,'two ticket pending claims durable before provider');
check($p1->forWorker()['ticketId']===101&&$p2->forWorker()['ticketId']===102,'envelope ticket dynamic');
check($p1->forWorker()['ownerActor']['id']===9&&$p2->forWorker()['ownerActor']['id']===10,'distinct fresh owners and real roles');
check($p1->forWorker()['claim']['binding']!==$p2->forWorker()['claim']['binding'],'domain binding separates tickets/owners');
check(!str_contains(json_encode($p1),'Synthetic incident')&&!str_contains(json_encode($p1),'binding'),'private JSON never exports history or HMAC');
try{serialize($p1);check(false,'serialization denied');}catch(LogicException $e){check(true,'serialization blocked');}
foreach([[$p1,101,9],[$p2,102,10]] as [$prepared,$id,$owner]){
    $out=vynx_ticket_auto_complete($db,$prepared,answer(),'config',$now+1);
    check($out['status']==='committed'&&$out['ticketId']===$id&&$db->tickets[$id]['status']==='open','verified dynamic receipt and OPEN');
    $reply=$db->replies[$out['replyId']];check($reply['ticket_id']===$id&&$reply['user_id']===7,'mapped ai_bot only writes target ticket');
    $note=end($db->notes);check($note['related_id']===$id&&str_contains($note['title'],'#'.$id.' '),'dynamic human notification no fixed51');
    $n=count($db->replies);check(vynx_ticket_auto_complete($db,$prepared,answer(),'config',$now+2)['status']!=='committed'&&count($db->replies)===$n,'no replay duplicate');
}
check(!vynx_admin_can(['id'=>7,'level'=>'ai_bot','banned'=>0],'ticket.write'),'bot never gets admin permission');
foreach(['pending','done','failed','cancelled','unknown'] as $status){$db=new AllTicketFakeDatabase();$db->jobs[1001]=['status'=>$status];$out=vynx_ticket_auto_prepare($db,'config',101,$now);check(in_array($out['status'],['already_handled','quarantined'],true)&&count($db->jobs)===1,'all old claim states prevent reissue');}
foreach(['badEngine','badColumns','badUnique','badCharset','badCount'] as $field){$db=new AllTicketFakeDatabase();$db->$field=true;check(vynx_ticket_auto_prepare($db,'config',101,$now)['status']==='needs_human'&&$db->jobs===[],'schema/count fail closed before claim');}
$db=new AllTicketFakeDatabase();$db->isolation='REPEATABLE-READ';check(vynx_ticket_auto_prepare($db,'config',101,$now)['status']==='needs_human'&&$db->jobs===[],'dedicated RC required');
foreach(['closed','answered','landing_chat','banned','bot_admin','hint_owner_changed'] as $change){
    $db=new AllTicketFakeDatabase();
    if(in_array($change,['closed','answered'],true))$db->tickets[101]['status']=$change;
    elseif($change==='landing_chat')$db->tickets[101]['channel']='landing_chat';
    elseif($change==='banned')$db->users[9]['banned']=1;
    elseif($change==='bot_admin')$db->users[7]['level']='admin';
    else $db->onOwnerRead=fn($db)=>$db->tickets[101]['user_id']=10;
    check(vynx_ticket_auto_prepare($db,'config',101,$now)['status']==='needs_human'&&$db->jobs===[],'state/owner/channel identity fails closed');
}
$db=new AllTicketFakeDatabase();$db->replies[1]=['id'=>1,'ticket_id'=>101,'user_id'=>1,'is_admin'=>1,'message'=>'Synthetic human reply','created_at'=>'2026-12-01 00:00:00'];
for($i=2;$i<=30;$i++)$db->replies[$i]=array_merge($db->replies[1],['id'=>$i,'user_id'=>7]);
check(vynx_ticket_auto_prepare($db,'config',101,$now)['status']==='needs_human'&&$db->jobs===[],'old human reply outside transcript window permanently stops AI');
check(vynx_ticket_auto_prepare($db,'config',102,$now)['status']==='claimed','human takeover affects only its own ticket');

foreach(['minute','ticket','owner','global'] as $limit){
    $db=new AllTicketFakeDatabase();$count=match($limit){'minute'=>5,'ticket'=>6,'owner'=>20,'global'=>200};
    for($i=0;$i<$count;$i++){
        $ticket=$limit==='ticket'?101:200+$i;$owner=in_array($limit,['owner','ticket'],true)?9:10;
        $db->seedJob($limit==='ticket'?200+$i:5000+$i,$ticket,$owner,['pending','failed','cancelled','done'][$i%4],$limit==='minute'?1:3600);
    }
    check((vynx_ticket_auto_prepare($db,'config',101,$now)['reason']??'')==='rate_limited'&&count($db->jobs)===$count,'fixed console count cap includes all attempt states: '.$limit);
}
foreach(['minute','ticket','global'] as $limit){$db=new AllTicketFakeDatabase();$count=match($limit){'minute'=>4,'ticket'=>5,'global'=>199};for($i=0;$i<$count;$i++)$db->seedJob($limit==='ticket'?200+$i:5000+$i,$limit==='ticket'?101:200+$i,$limit==='ticket'?9:10,'failed',$limit==='minute'?1:3600);claim($db);check(count($db->jobs)===$count+1,'exactly below fixed count cap accepted: '.$limit);}
$db=new AllTicketFakeDatabase();for($i=0;$i<19;$i++)$db->seedJob(5000+$i,200+$i,9,'failed');$p=claim($db);check(count($db->jobs)===20,'below owner cap accepts twentieth attempt');
$db->addTicket(103,9,9000);check((vynx_ticket_auto_prepare($db,'config',103,$now)['reason']??'')==='rate_limited','owner rate shared across separate tickets');
check(vynx_ticket_auto_prepare($db,'config',102,$now)['status']==='claimed','other owner not falsely charged');
$db=new AllTicketFakeDatabase();for($i=0;$i<20;$i++){$db->seedJob(5000+$i,200+$i,9,'cancelled');$db->tickets[200+$i]['user_id']=10;}
check((vynx_ticket_auto_prepare($db,'config',101,$now)['reason']??'')==='rate_limited','source-author charge survives ticket reassignment');
check(vynx_ticket_auto_prepare($db,'config',102,$now)['status']==='claimed','new ticket owner does not inherit source-author quota');
$db=new AllTicketFakeDatabase();for($i=0;$i<200;$i++){$db->seedJob(5000+$i,200+$i,9,'pending');$db->tickets[200+$i]['channel']='landing_chat';}claim($db);check(count($db->jobs)===201,'console-only counters do not falsely combine public-support limits');
$db=new AllTicketFakeDatabase();for($i=0;$i<200;$i++)$db->seedJob(5000+$i,200+$i,9,'failed',86401);claim($db);check(count($db->jobs)===201,'rolling24h window expires old attempts');

foreach(['new_turn','old_human','role','owner','banned','subject_suffix','body_suffix','closed'] as $change){
    $db=new AllTicketFakeDatabase();$db->tickets[101]['subject']=str_repeat('é',300);$db->replies[1001]['message']=str_repeat('é',2001);$p=claim($db);
    switch($change){
        case 'new_turn':$db->replies[9000]=array_merge($db->replies[1001],['id'=>9000]);break;
        case 'old_human':$db->replies[1]=array_merge($db->replies[1001],['id'=>1,'is_admin'=>1,'user_id'=>1]);break;
        case 'role':$db->users[9]['level']='admin';break;
        case 'owner':$db->tickets[101]['user_id']=10;break;
        case 'banned':$db->users[9]['banned']=1;break;
        case 'subject_suffix':$db->tickets[101]['subject'].='suffix';break;
        case 'body_suffix':$db->replies[1001]['message'].='suffix';break;
        case 'closed':$db->tickets[101]['status']='closed';break;
    }
    $n=count($db->replies);check(vynx_ticket_auto_complete($db,$p,answer(),'config',$now+1)['status']==='cancelled'&&count($db->replies)===$n&&$db->notes===[],'latency source/role/full-hash/human change cancelled');
}
foreach(['revision','afterTicketId','afterReplyId','scope','claimKey','enabled'] as $field){
    $db=new AllTicketFakeDatabase();$p=claim($db);$c=config();$c[$field]=match($field){'enabled'=>false,'scope'=>'canary','claimKey'=>str_repeat('new-key-',8),'afterTicketId'=>101,'afterReplyId'=>1001,default=>2};
    $before=count($db->trace);check(vynx_ticket_auto_complete($db,$p,answer(),fn()=>$c,$now+1)['status']==='cancelled'&&count($db->trace)===$before,'scope/revision/activation/key/OFF revoke before SQL');
}
foreach([2,3,4] as $call){$db=new AllTicketFakeDatabase();$count=0;$reload=function()use(&$count,$call){$c=config();if(++$count>=$call)$c['enabled']=false;return $c;};check(vynx_ticket_auto_prepare($db,$reload,101,$now)['status']==='needs_human'&&$db->jobs===[],'live config reload before prepare commit');}
foreach([2,3,4] as $call){$db=new AllTicketFakeDatabase();$p=claim($db);$count=0;$reload=function()use(&$count,$call){$c=config();if(++$count>=$call)$c['revision']=2;return $c;};check(vynx_ticket_auto_complete($db,$p,answer(),$reload,$now+1)['status']==='cancelled'&&$db->notes===[]&&count($db->replies)===2,'live config reload rolls back all output');}
foreach([false,true] as $bad){$db=new AllTicketFakeDatabase();$p=claim($db,102);$db->verifiedNoop=true;$db->badNoopProof=$bad;$out=vynx_ticket_auto_complete($db,$p,answer(),'config',$now+1);check($out['status']===($bad?'unknown':'committed'),'dynamic target no-op needs exact row proof');check($db->tickets[101]['updated_at']==='2026-12-04 00:00:00','no-op proof never touches another ticket');}
foreach(['failNotification','failUpdate','badReadback','no_admin'] as $field){$db=new AllTicketFakeDatabase();$p=claim($db);if($field==='no_admin')unset($db->users[1]);else $db->$field=true;$out=vynx_ticket_auto_complete($db,$p,answer(),'config',$now+1);check($out['status']==='unknown'&&!$out['retryAllowed']&&count($db->replies)===2&&$db->notes===[]&&$db->jobs[1001]['status']==='pending','atomic failure no false handoff or retry');}
foreach(['rollback','committed'] as $mode){$db=new AllTicketFakeDatabase();$p=claim($db);$db->commitFailure=$mode;$out=vynx_ticket_auto_complete($db,$p,answer(),'config',$now+1);check($out['status']==='unknown'&&!$out['retryAllowed'],'commit ambiguity UNKNOWN');check($db->jobs[1001]['status']===($mode==='committed'?'done':'pending'),'ledger durable outcome preserves noRetry');}
foreach([-1,301] as $age){$db=new AllTicketFakeDatabase();$p=claim($db);$before=count($db->trace);check(vynx_ticket_auto_complete($db,$p,answer(),'config',$now+$age)['status']==='cancelled'&&count($db->trace)===$before,'future/expired claim cancelled before SQL');}
foreach(['body','category','priority','requiresHuman','keepOpen','extra'] as $field){$db=new AllTicketFakeDatabase();$p=claim($db);$a=answer();$a[$field]=match($field){'body'=>str_repeat('é',2001),'requiresHuman'=>'false','keepOpen'=>false,'priority'=>'critical','category'=>'refund',default=>true};check(vynx_ticket_auto_complete($db,$p,$a,'config',$now+1)['status']==='cancelled'&&$db->notes===[]&&count($db->replies)===2,'closed answer and exact body constraints preserved');}
$db=new AllTicketFakeDatabase();$p=claim($db);$a=answer();$a['body']=str_repeat('ế',2000);$out=vynx_ticket_auto_complete($db,$p,$a,'config',$now+1);check($out['status']==='committed'&&$db->replies[$out['replyId']]['message']===$a['body'],'2000 Unicode codepoints persist without silent truncation');
$db=new AllTicketFakeDatabase();$p=claim($db);$env=$p->forWorker();$env['ticketId']=102;$forged=new VynxTicketAutoPrepared($env);check(vynx_ticket_auto_complete($db,$forged,answer(),'config',$now+1)['status']!=='committed'&&count($db->replies)===2,'cross-ticket forged envelope cannot reuse source binding');
$env=$p->forWorker();$env['ownerActor']['level']='admin';$forged=new VynxTicketAutoPrepared($env);check(vynx_ticket_auto_complete($db,$forged,answer(),'config',$now+1)['status']==='cancelled','prepared role bound with current role and HMAC');
echo json_encode(['status'=>'PASS','checks'=>$checks,'realDatabaseQueries'=>0,'modelCalls'=>0,'productionWrites'=>0,'scope'=>'all_new_console_adapter_synthetic'],JSON_THROW_ON_ERROR),"\n";
