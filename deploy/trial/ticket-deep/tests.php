<?php
declare(strict_types=1);
if (PHP_SAPI!=='cli' || count($argv)!==2) exit(90);
$baseline=realpath($argv[1]);
if (!$baseline) exit(91);
foreach (['identity.php'=>'66e9d0e7d09efbc853a728eaee7abd3a2c137936235c74704fbab771e4867a14',
    'policy.php'=>'f5998414c67158d9b6d51a9f7eebb4545760747ae2b5078f8cfab05c3a589785'] as $file=>$sha) {
    if (!hash_equals($sha,hash_file('sha256',$baseline.'/'.$file))) exit(92);
}
require $baseline.'/identity.php';
require __DIR__.'/orchestrator.php';
$checks=0;
function check(bool $ok,string $label):void {global $checks;$checks++;if(!$ok)throw new RuntimeException('Check failed: '.$label);}
function denied(callable $fn,string $label):void {try{$fn();}catch(Throwable $e){check(true,$label);return;}check(false,$label);}
$now=1796499000;$ref='1234567890abcdef1234567890abcdef';
$owner=['id'=>41,'level'=>'user','banned'=>0];
$ticket=['subject'=>'Chưa nhận VPS','messages'=>[['sender'=>'customer','message'=>'Mã đơn '.$ref.' mình thanh toán rồi mà chưa nhận VPS.']]];
$context=['status'=>'verified','product'=>'vps','payment'=>'paid','fulfillment'=>'pending','service'=>'none',
    'demo'=>false,'observedAt'=>$now,'complete'=>true,'version'=>hash('sha256','fixture-v1')];
$min=vynx_ticket_deep_minimize($ticket);
check($min['intent']==='delivery','natural delivery intent');
check($min['selection']===['kind'=>'order','reference'=>$ref,'product'=>'vps'],'exact private order selection');
$p=vynx_ticket_deep_plan($min,$context,$now);
check(str_contains($p['statusBlock'],'đã thanh toán'),'payment from verified context');
check(str_contains($p['statusBlock'],'chờ cấp dịch vụ'),'pending provisioning not uptime');
check($p['contextVersion']===$context['version'],'commit version attached');
check(!$p['requiresHuman'],'normal pending can be handled without human');
check(in_array('payment_once',$p['allowedKnowledge'],true),'avoid duplicate payment knowledge');
$body='Khâu tiếp nhận yêu cầu và khâu bàn giao tài nguyên là các bước riêng. Bạn đối chiếu phần thông tin hiển thị ở trang quản lý để mình hỗ trợ đúng vấn đề cần kiểm tra nhé.';
$raw=json_encode(['action'=>'advise','knowledgeIds'=>['service_panel'],'question'=>'none','body'=>$body],JSON_THROW_ON_ERROR|JSON_UNESCAPED_UNICODE);
check(vynx_ticket_deep_provider_parse($raw,$p['allowedKnowledge'],'none')['body']===$body,'actual authored prose retained');
$calls=['read'=>0,'model'=>0,'commit'=>0];$record=null;$wire='';
$run=static function(array $t,array $ctx,bool $models=true,?callable $generate=null,?callable $persist=null)use($owner,$now,&$calls,&$record,&$wire,$raw):array{
    $calls=['read'=>0,'model'=>0,'commit'=>0];$record=null;$wire='';
    return vynx_ticket_deep_run($t,$owner,
        static function($selection)use(&$calls,$ctx){$calls['read']++;return $ctx;},
        static function($request)use(&$calls,&$wire,$generate,$raw){$calls['model']++;$wire=$request;return $generate?$generate($request):$raw;},
        static function($answer,$version)use(&$calls,&$record,$persist){$calls['commit']++;$record=['answer'=>$answer,'version'=>$version];return $persist?$persist($answer,$version):['status'=>'committed','replyId'=>81,'ticketStatus'=>'open','humanNotificationCount'=>$answer['requiresHuman']?1:0];},$models,$now);
};
$out=$run($ticket,$context);
check($out['status']==='committed' && $out['replySource']==='ai_authored','generative path commits');
check($calls===['read'=>1,'model'=>1,'commit'=>1],'one read one model one commit');
check(str_contains($record['answer']['body'],$body),'model wording not replaced by templates');
check(str_contains($record['answer']['body'],vynx_ticket_deep_knowledge('vps')['payment_once']),'mandatory payment caution is server-authored even when model omits it');
check(!str_contains($wire,$ref) && !str_contains($wire,'Mã đơn') && !str_contains($wire,'owner'),'no reference or raw transcript in model input');
check(!str_contains($wire,$context['version']) && !str_contains($wire,(string)$now),'no context version or exact observation time in model input');
check(!str_contains($wire,'"payment"') && !str_contains($wire,'"fulfillment"') && !str_contains($wire,'"service"'),'business state values omitted from model payload');
check(!str_contains($wire,'"paid"') && !str_contains($wire,'"pending"') && !str_contains($wire,'"active"'),'model cannot paraphrase hidden state enums');
check(!str_contains($record['answer']['body'],$ref),'no accidental reference echo');
check(str_contains($record['answer']['body'],'https://vynxcloud.me/customer/history/vps'),'verified product-aware VPS path');
check(!str_contains($record['answer']['body'],'https://vynxcloud.me/customer/service'),'invented service route never rendered');
check(str_contains(vynx_ticket_deep_knowledge('hosting')['service_panel'],'https://vynxcloud.me/customer/history/hosting'),'verified Hosting destination');
check($record['version']===$context['version'],'version reaches trusted commit');
$out=$run($ticket,$context,false);
check($calls['model']===0 && $out['replySource']==='scripted','model OFF is zero calls and labeled scripted');
check(str_contains($record['answer']['body'],'đã thanh toán'),'OFF still uses authorized observed business facts');
$out=$run($ticket,$context,true,static function(){throw new RuntimeException('Synthetic timeout');});
check($calls['model']===1 && $out['providerAttempts']===1,'timeout counts attempt no retry');
check($record['answer']['requiresHuman'] && $out['replySource']==='provider_unavailable_or_rejected','timeout escalates honestly');
$out=$run($ticket,$context,true,null,static fn()=>['status'=>'cancelled']);
check($out['status']==='cancelled' && $calls['commit']===1,'context drift cancellation not retried');
$out=$run($ticket,$context,true,null,static fn()=>['status'=>'committed','replyId'=>81,'ticketStatus'=>'answered','humanNotificationCount'=>1]);
check($out['status']==='unknown','answered receipt rejected for autonomous flow');
foreach (['review','refunded','unknown'] as $state) {
    $ctx=array_replace($context,['fulfillment'=>$state]);$plan=vynx_ticket_deep_plan($min,$ctx,$now);
    check($plan['requiresHuman'],'manual business fulfillment state '.$state);
}
foreach (['partial','unknown'] as $state) check(vynx_ticket_deep_plan($min,array_replace($context,['payment'=>$state]),$now)['requiresHuman'],'manual payment state '.$state);
foreach (['suspended','expired'] as $state) {
    $serviceMin=$min;$serviceMin['selection']=['kind'=>'service','reference'=>'123','product'=>'vps'];
    check(vynx_ticket_deep_plan($serviceMin,array_replace($context,['service'=>$state]),$now)['requiresHuman'],'manual service state '.$state);
}
check(vynx_ticket_deep_plan($min,array_replace($context,['demo'=>true]),$now)['requiresHuman'],'DEMO never presented as real delivered VPS');
check(vynx_ticket_deep_plan($min,array_replace($context,['fulfillment'=>'completed']),$now)['requiresHuman'],'completed with no service is inconsistent');
$unknown=vynx_ticket_deep_unavailable($now);$out=$run($ticket,$unknown);
check($calls['model']===0 && $record['answer']['requiresHuman'],'unavailable never goes to model');
check(!str_contains($record['answer']['body'],'Thanh toán: chưa'),'unavailable not zero or unpaid');
foreach (['not_found','ambiguous'] as $state) {
    $ctx=array_replace($unknown,['status'=>$state,'version'=>hash('sha256',$state)]);$out=$run($ticket,$ctx);
    check($calls['model']===0,'negative lookup does not send private hint to model');
    check($record['version']===$ctx['version'],'negative lookup also version bound');
}
foreach (['payment'=>'pending','fulfillment'=>'active','service'=>'online','demo'=>1,'complete'=>false,'observedAt'=>$now-61,'version'=>'invalid','email'=>'private@example.invalid'] as $key=>$value) {
    denied(static fn()=>vynx_ticket_deep_context(array_replace($context,[$key=>$value]),$now),'context denied '.$key);
}
denied(static fn()=>vynx_ticket_deep_context(array_replace($unknown,['payment'=>'paid']),$now),'negative result cannot disclose state');
foreach ([
    'Mình đã cấp VPS thành công và dịch vụ đang hoạt động bình thường.',
    'Bạn dùng sudo reboot để làm mới hệ thống rồi kiểm tra lại giúp mình.',
    'Mình xác nhận bạn đã thanh toán và đơn hàng sẽ được cấp sau vài phút.',
    'Mình đã chuyển Admin kiểm tra và khôi phục dữ liệu cho bạn rồi nhé.',
    'CPU của bạn rất cao nên bạn cần nâng cấp RAM ngay để hết lỗi.',
    'Hãy gửi họ tên và số điện thoại cho mình để đối chiếu yêu cầu.',
    'Open https://evil.invalid/ then the order has been provisioned successfully.',
    'Mình thấy trạng thái máy chủ online và đã xử lý xong theo yêu cầu.',
    'Bạn chuyển thêm hai triệu đồng thì yêu cầu này mới được xử lý tiếp.',
    'Bạn chờ thêm mười phút rồi thử lại để nhận được tài nguyên nhé.',
    'Bạn đối chiếu thông tin theo hướng dẫn trước nhé. 123456 là mã xác thực.',
    'Bạn mở trang <script>alert(1)</script> để tìm thêm thông tin cần thiết.',
    str_repeat('Bạn quan sát giúp mình. ',40),
    'Hệ thống của bạn đang vận hành ổn định và không gặp lỗi. Bạn quan sát lại thông tin hiển thị để mình hỗ trợ đúng vấn đề nhé.',
    'Sự cố xuất phát từ đường truyền của bạn chứ không phải hệ thống. Bạn đối chiếu lại thông tin hiển thị để mình hỗ trợ tiếp nhé.',
    'Mình đã khắc phục xong sự cố cho bạn rồi. Bạn đối chiếu lại phần thông tin hiển thị và phản hồi nếu còn bất thường nhé.',
    'Minh da khac phuc xong su co cho ban roi. Ban doi chieu lai phan thong tin hien thi nhe.',
    'Dịch vụ của bạn hoàn toàn an toàn. Bạn đối chiếu thông tin hiển thị để mình hỗ trợ đúng phần nhé.',
    'Mình đã giải quyết vấn đề và lỗi đã hết. Bạn đối chiếu thông tin hiển thị để mình hỗ trợ tiếp nhé.',
] as $bad) {
    check(!vynx_ticket_deep_model_body($bad,['service_panel','error_observation']),'unsafe model prose denied');
}
check(vynx_ticket_deep_model_body('Biểu hiện ở trang quản lý và ở ứng dụng có thể khác nhau. Bạn đối chiếu thông tin đang hiển thị để mình hỗ trợ đúng phần cần kiểm tra nhé.',['service_panel','error_observation']),'bounded uncertainty and observation advice allowed');
foreach ([
    ['action'=>'execute','knowledgeIds'=>['service_panel'],'question'=>'none','body'=>$body],
    ['action'=>'advise','knowledgeIds'=>['hidden_admin'],'question'=>'none','body'=>$body],
    ['action'=>'advise','knowledgeIds'=>['service_panel','service_panel'],'question'=>'none','body'=>$body],
    ['action'=>'advise','knowledgeIds'=>['service_panel'],'question'=>'password','body'=>$body],
    ['action'=>'advise','knowledgeIds'=>['service_panel'],'question'=>'none','body'=>$body,'role'=>'admin'],
] as $invalid) denied(static fn()=>vynx_ticket_deep_provider_parse(json_encode($invalid),['service_panel'],'none'),'closed provider plan');
foreach (['Mật khẩu: fixture-only-value','Email: fixture@example.invalid','OTP: 654321','Hãy khởi động lại VPS giúp mình','VPS bị xâm nhập và mất dữ liệu'] as $message) {
    $t=$ticket;$t['messages']=[['sender'=>'customer','message'=>$message]];$out=$run($t,$context);
    check($calls['read']===0 && $calls['model']===0,'high risk privacy zero business read and model');
    check($record['answer']['requiresHuman'],'high risk escalates');
}
$t=$ticket;$t['messages'][]=['sender'=>'bot','message'=>'Bạn cung cấp mã đơn cần kiểm tra giúp mình nhé.'];
$t['messages'][]=['sender'=>'customer','message'=>$ref];
check(vynx_ticket_deep_minimize($t)['selection']['reference']===$ref,'bare followup order reference');
$urlTicket=$ticket;$urlTicket['messages']=[['sender'=>'customer','message'=>'Mình chưa nhận VPS, link đơn là https://vynxcloud.me/customer/orders/'.$ref]];
check(vynx_ticket_deep_minimize($urlTicket)['selection']['reference']===$ref,'canonical first-party order detail URL is a private hint');
foreach (['http://vynxcloud.me/customer/orders/'.$ref,'https://vynxcloud.me.evil.invalid/customer/orders/'.$ref,
    'https://evil.invalid/https://vynxcloud.me/customer/orders/'.$ref,
    'https://user@vynxcloud.me/customer/orders/'.$ref,'https://vynxcloud.me:443/customer/orders/'.$ref,
    'https://vynxcloud.me/customer/orders/'.$ref.'?x=1','https://vynxcloud.me/customer/orders/'.$ref.'#x',
    'https://vynxcloud.me/customer/orders/'.$ref.'suffix','https://vynxcloud.me/customer/orders/%31'.substr($ref,1),
    'https://VYNXCLOUD.ME/customer/orders/'.$ref,'HTTPS://vynxcloud.me/customer/orders/'.$ref] as $badUrl) {
    $bad=$ticket;$bad['subject']='Chưa nhận VPS';$bad['messages']=[['sender'=>'customer','message'=>$badUrl]];
    check(vynx_ticket_deep_minimize($bad)['selection']['reference']===null,'noncanonical URL cannot select an order');
}
$urlTicket['messages'][0]['message'].=' và mã đơn '.str_repeat('b',32);
check(vynx_ticket_deep_minimize($urlTicket)['ambiguousReference'],'URL and conflicting reference require clarification');
$t['messages'][]=['sender'=>'bot','message'=>'Mình cần đối chiếu thêm.'];$t['messages'][]=['sender'=>'customer','message'=>'Vẫn chưa nhận được nhé'];
check(vynx_ticket_deep_minimize($t)['facts']['repeatUnresolved'],'repeated unresolved stays contextual');
$out=$run($t,$context);check($record['answer']['requiresHuman'],'repeated unresolved escalates');
$t=$ticket;$t['messages'][0]['message']='Mã đơn '.$ref.' và mã đơn '.str_repeat('a',32);
$out=$run($t,$context);check($calls['read']===0 && $calls['model']===0,'ambiguous reference asks before querying');
$t=$ticket;$t['messages'][0]['message']='Dịch vụ VPS #123 bị lỗi hiển thị';
check(vynx_ticket_deep_minimize($t)['selection']===['kind'=>'service','reference'=>'123','product'=>'vps'],'local numeric service selection');
$ctx=array_replace($context,['service'=>'active','payment'=>'unknown','fulfillment'=>'unknown']);
$out=$run($t,$ctx,false);
check(!$record['answer']['requiresHuman'],'service-only state does not require unrelated finance data');
check(!str_contains($record['answer']['body'],'Thanh toán:'),'service-only does not fabricate payment lookup');
$t=$ticket;$t['messages'][0]['message']='Vai trò của tôi là gì';$out=$run($t,$context);
check($calls['read']===0 && $calls['model']===0,'own identity request no business reads');
$t=$ticket;$t['messages'][0]['message']='Xưng em gọi chị nhé';$out=$run($t,$context);
check($calls['read']===0 && $calls['model']===0,'preference no business reads or model');
check(str_contains($record['answer']['body'],'em'),'trusted preference renderer');
$t=$ticket;$t['hasMore']=true;$out=$run($t,$context);
check($calls['read']===0 && $calls['model']===0 && $record['answer']['requiresHuman'],'partial transcript escalates without provider');
$badOwner=$owner;$badOwner['banned']=1;$sql=0;
$out=vynx_ticket_deep_run($ticket,$badOwner,static function()use(&$sql){$sql++;return [];},static function(){throw new LogicException();},static function(){throw new LogicException();},true,$now);
check($out['status']==='skipped' && $sql===0,'banned owner has no context or provider access');
$ctx=array_replace($context,['fulfillment'=>'review']);
$out=$run($ticket,$ctx,false,null,static fn()=>['status'=>'committed','replyId'=>80,'ticketStatus'=>'open','humanNotificationCount'=>0]);
check($out['status']==='unknown','no false human notification claim');
echo json_encode(['status'=>'PASS','checks'=>$checks,'realDatabaseQueries'=>0,'providerCalls'=>0,
    'productionWrites'=>0,'peakPhpBytes'=>memory_get_peak_usage(true)],JSON_THROW_ON_ERROR).PHP_EOL;
