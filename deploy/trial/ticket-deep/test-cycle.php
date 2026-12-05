<?php
declare(strict_types=1);
if (PHP_SAPI!=='cli' || count($argv)!==3) exit(90);
$root=realpath($argv[1]);$baseline=realpath($argv[2]);
if (!$root || !$baseline || !hash_equals('730adef34e0e6a55a54782b4fa2ac0c1adf605e23452f97ad8d75ab5026971d5',hash_file('sha256',$root.'/manifest.json'))
    || !hash_equals('66e9d0e7d09efbc853a728eaee7abd3a2c137936235c74704fbab771e4867a14',hash_file('sha256',$baseline.'/identity.php'))
    || !hash_equals('f5998414c67158d9b6d51a9f7eebb4545760747ae2b5078f8cfab05c3a589785',hash_file('sha256',$baseline.'/policy.php'))) exit(91);
// Run the unmodified frozen context suite first, then reuse its strict SQL-recording fixture.
require $root.'/tests/test-context.php';
require $baseline.'/identity.php';
require __DIR__.'/cycle.php';
$baseChecks=$checks;$scenarios=0;
function deep_db():ContextFake{
    $db=new ContextFake();$db->base->tickets[101]['subject']='Chưa nhận VPS';
    $db->base->replies[1001]['message']='Mã đơn '.str_repeat('a',32).' mình đã thanh toán nhưng chưa nhận VPS.';
    $db->items[80][0]['sales_mode']='provider';return $db;
}
$body='Khâu tiếp nhận yêu cầu và bàn giao tài nguyên là các bước riêng. Bạn đối chiếu phần hiển thị ở trang quản lý để mình chọn hướng hỗ trợ phù hợp nhé.';
$json=json_encode(['action'=>'advise','knowledgeIds'=>['service_panel'],'question'=>'none','body'=>$body],JSON_UNESCAPED_UNICODE|JSON_THROW_ON_ERROR);
$db=deep_db();$models=0;$before=count($db->base->replies);$scenarios++;
$out=vynx_ticket_deep_cycle($db,'config',101,static function($request,$envelope)use(&$models,$db,$json):string{
    $models++;check(!$db->base->active,'model request has no DB transaction');
    check(!str_contains($request,str_repeat('a',32))&&!str_contains($request,'Customer'),'raw reference/customer absent from model');
    check($envelope['ownerActor']['id']===9,'trusted prepared owner retained locally');return $json;
},true,$now+1);
check($out['status']==='committed' && $out['replySource']==='ai_authored','actual prepare/context/complete pipeline');
check($models===1 && count($db->base->replies)===$before+1 && $db->lookups===3,'one model/reply and three context observations');
check($db->base->jobs[1001]['status']==='done' && $db->base->tickets[101]['status']==='open','actual ledger done with OPEN ticket');
check(count($db->base->notes)===1,'normal autonomous reply only customer bell');
$last=end($db->base->replies);check($last['user_id']===7 && str_contains($last['message'],$body),'registered bot owns persisted authored reply');
$out=vynx_ticket_deep_cycle($db,'config',101,static function()use(&$models){$models++;throw new RuntimeException();},true,$now+2);
check($models===1 && count($db->base->replies)===$before+1,'repeated cycle cannot repeat same turn');
foreach (['payment','revision','role','human'] as $change) {
    $db=deep_db();$before=count($db->base->replies);$scenarios++;
    $out=vynx_ticket_deep_cycle($db,'config',101,static function()use($db,$change,$json):string{
        if($change==='payment')$db->orders[str_repeat('a',32)]['payment_status']='unpaid';
        if($change==='revision')$db->orders[str_repeat('a',32)]['revision']=2;
        if($change==='role')$db->base->users[9]['level']='admin';
        if($change==='human')$db->base->replies[1003]=['id'=>1003,'ticket_id'=>101,'user_id'=>1,'is_admin'=>1,'message'=>'Human takeover','created_at'=>'2026-12-04 00:00:01'];
        return $json;
    },true,$now+1);
    check($out['status']==='cancelled','latency drift cancels '.$change);
    check(count($db->base->replies)===$before+($change==='human'?1:0) && $db->base->notes===[],'no bot write after drift '.$change);
}
$db=deep_db();$scenarios++;
$out=vynx_ticket_deep_cycle($db,'config',101,static fn()=>json_encode(['action'=>'advise','knowledgeIds'=>['service_panel'],'question'=>'none','body'=>'Mình đã cấp VPS thành công và đã sửa xong cho bạn.']),true,$now+1);
check($out['status']==='committed' && $out['requiresHuman'] && $out['replySource']==='provider_unavailable_or_rejected','invalid claims discarded then safe escalation committed');
check(count($db->base->notes)===2,'actual customer and admin bells for escalation');
check(!str_contains(end($db->base->replies)['message'],'đã cấp VPS thành công'),'model claim never persisted');
foreach (['missing','foreign','unavailable'] as $case) {
    $db=deep_db();$models=0;$scenarios++;
    if($case==='missing')$db->orders=[];
    if($case==='foreign')$db->orders[str_repeat('a',32)]['user_id']=10;
    if($case==='unavailable')$db->failSql=true;
    $out=vynx_ticket_deep_cycle($db,'config',101,static function()use(&$models){$models++;throw new RuntimeException();},true,$now+1);
    check($out['status']==='committed' && $models===0,'negative lookup has honest provider-free response '.$case);
    check(!str_contains(end($db->base->replies)['message'],'Thanh toán: đã thanh toán'),'foreign/failed lookup cannot borrow facts '.$case);
}
$db=deep_db();$db->base->replies[1001]['message']='Mật khẩu: synthetic-only-value';$scenarios++;
$out=vynx_ticket_deep_cycle($db,'config',101,static function(){throw new RuntimeException('No provider allowed');},true,$now+1);
check($out['status']==='committed' && $db->lookups===0 && $out['providerAttempts']===0,'sensitive input stays local and escalates');
check(!str_contains(end($db->base->replies)['message'],'synthetic-only-value'),'sensitive input never echoed');
echo json_encode(['status'=>'PASS','baseContextAssertions'=>$baseChecks,'additionalAssertions'=>$checks-$baseChecks,
    'integrationScenarios'=>$scenarios,'actualDatabaseQueries'=>0,'actualModelCalls'=>0,'peakPhpBytes'=>memory_get_peak_usage(true)],JSON_THROW_ON_ERROR).PHP_EOL;
