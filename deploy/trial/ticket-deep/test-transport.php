<?php
declare(strict_types=1);
if (PHP_SAPI!=='cli' || count($argv)!==2) exit(90);
$source=realpath($argv[1]);
if (!$source || !hash_equals('aa9085da93c20e95120f25adeddcfdb324c03f07ec2999e106119020d25de3c8',hash_file('sha256',$source))) exit(91);
require $source;
require __DIR__.'/transport.php';
$checks=0;
function check(bool $ok,string $label):void {global $checks;$checks++;if(!$ok)throw new RuntimeException('FAIL '.$label);}
function rejected(callable $call,string $label):void {try{$call();}catch(Throwable $e){check(true,$label);return;}check(false,$label);}
$config=['enabled'=>true,'mode'=>'support','daily_limit'=>200,'customer_daily_limit'=>20,
    'identity_secret'=>str_repeat('a',64),'run_id'=>str_repeat('b',16)];
$envelope=['ticketId'=>101,'sourceReplyId'=>1001,'ownerActor'=>['id'=>9,'level'=>'user','banned'=>0]];
$facts=['intent'=>'delivery','product'=>'vps','payment'=>'paid','fulfillment'=>'pending','service'=>'unknown',
    'question'=>'none','errorCodes'=>[],'symptom'=>'unspecified'];
$prompt=vynx_ticket_deep_provider_request($facts);
check(mb_strlen($prompt,'UTF-8')<=1000,'existing payload message budget');
check(!str_contains($prompt,'"payment"') && !str_contains($prompt,'"fulfillment"') && !str_contains($prompt,'"service"'),'state enums stay inside trusted PHP plan');
$authored='Khâu tiếp nhận yêu cầu và bàn giao tài nguyên là các bước riêng. Bạn đối chiếu phần hiển thị ở trang quản lý để mình chọn hướng hỗ trợ phù hợp nhé.';
$response=json_encode(['action'=>'advise','knowledgeIds'=>['service_panel'],'question'=>'none','body'=>$authored],JSON_THROW_ON_ERROR|JSON_UNESCAPED_UNICODE);
$reserveCalls=0;$httpCalls=0;$seen=[];
$reserve=static function($cfg,$actor)use(&$reserveCalls):bool{$reserveCalls++;check($actor['id']===9,'actual owner quota scope');check($cfg['daily_limit']===200 && $cfg['customer_daily_limit']===20,'existing limits unchanged');return true;};
$wire=static function($payload,$timeout)use(&$httpCalls,&$seen,$response):string{
    $httpCalls++;$seen=$payload;
    check($timeout===8,'bounded transport timeout');
    check($payload['agent_id']==='agt_bf652d192eb5','existing configured support agent');
    check($payload['params']['max_tokens']===768 && $payload['params']['temperature']===0.1,'bounded existing generation fields');
    check($payload['params']['address_style']==='neutral','neutral conversational style');
    check($payload['params']['single_attempt']===true,'ticket requests reduce backend provider attempt budget');
    check($payload['params']['response_profile']==='ticket_diagnostic_v2','ticket requests opt into closed diagnostic writing profile');
    check(!isset($payload['history']) && !isset($payload['actor']) && !isset($payload['ownerActor']),'no private metadata in payload');
    return 'event: content'."\n".'data: '.json_encode(['content'=>$response])."\n\n"
        .'event: done'."\n".'data: '.json_encode(['mode'=>'ai','session_id'=>$payload['session_id'],'message_id'=>1,'taken_over'=>false])."\n\n";
};
$out=vynx_ticket_deep_transport($prompt,$envelope,$config,$wire,$reserve);
check($out===$response,'unchanged actual SSE parser returns original model JSON');
check($reserveCalls===1 && $httpCalls===1,'one quota charge and one HTTP request');
$first=$seen['session_id'];
$envelope['sourceReplyId']=1002;vynx_ticket_deep_transport($prompt,$envelope,$config,$wire,$reserve);
check($seen['session_id']!==$first,'source turns have isolated provider sessions');
check($seen['message']===$prompt && !str_contains($seen['message'],'customer9'),'only minimized prompt reaches provider');
$before=$httpCalls;$charges=0;
rejected(static function()use($prompt,$envelope,$config,$wire,&$charges){
    return vynx_ticket_deep_transport($prompt,$envelope,$config,$wire,
        static function()use(&$charges){$charges++;return false;});
},'exhausted quota denied');
check($httpCalls===$before && $charges===1,'quota denial zero HTTP');
$attempts=0;$before=$reserveCalls;
rejected(static function()use($prompt,$envelope,$config,$reserve,&$attempts){
    return vynx_ticket_deep_transport($prompt,$envelope,$config,
        static function()use(&$attempts){$attempts++;throw new RuntimeException('Synthetic timeout');},$reserve);
},'timeout propagated');
check($attempts===1 && $reserveCalls===$before+1,'no transport retry after timeout');
foreach (['scripted','wrong_session','taken_over','invalid_json'] as $mode) {
    $bad=static function($payload)use($mode,$response):string{
        if($mode==='invalid_json')return "event: done\ndata: invalid\n\n";
        return 'event: content'."\n".'data: '.json_encode(['content'=>$response])."\n\n"
            .'event: done'."\n".'data: '.json_encode(['mode'=>$mode==='scripted'?'scripted':'ai',
                'session_id'=>$mode==='wrong_session'?'unowned':$payload['session_id'],
                'message_id'=>1,'taken_over'=>$mode==='taken_over'])."\n\n";
    };
    rejected(static fn()=>vynx_ticket_deep_transport($prompt,$envelope,$config,$bad,$reserve),'SSE denial '.$mode);
}
$before=$reserveCalls;
rejected(static fn()=>vynx_ticket_deep_transport('Raw customer message: private data',$envelope,$config,$wire,$reserve),'raw prompt denied before transport');
check($reserveCalls===$before,'invalid prompt no quota consumed');
foreach ([['enabled'=>false],['mode'=>'trial'],['identity_secret'=>'bad']] as $change) {
    rejected(static fn()=>vynx_ticket_deep_transport($prompt,$envelope,array_replace($config,$change),$wire,$reserve),'invalid provider configuration');
}
$badEnvelope=$envelope;$badEnvelope['ownerActor']['banned']=1;
rejected(static fn()=>vynx_ticket_deep_transport($prompt,$badEnvelope,$config,$wire,$reserve),'banned actor denied');
check($reserveCalls===$before,'preflight denials no charges');
echo json_encode(['status'=>'PASS','checks'=>$checks,'actualNetworkRequests'=>0,'actualModelCalls'=>0,
    'realDatabaseQueries'=>0,'peakPhpBytes'=>memory_get_peak_usage(true)],JSON_THROW_ON_ERROR).PHP_EOL;
