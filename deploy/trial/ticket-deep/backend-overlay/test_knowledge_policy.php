<?php
declare(strict_types=1);
if(PHP_SAPI!=='cli')exit(90);
require __DIR__.'/../baseline/identity.php';require __DIR__.'/../policy.php';require __DIR__.'/../minimizer.php';
$advertised=json_decode(stream_get_contents(STDIN),true,8,JSON_THROW_ON_ERROR);
$now=1796500000;$plans=0;$warnings=0;$unrequired=0;
$identity=vynx_ticket_identity(['id'=>9,'level'=>'user','banned'=>0],'ticket',[]);
foreach(['delivery','technical'] as $intent)foreach(['order','service','none'] as $scope)foreach(['vps','hosting'] as $product){
    $transcript=['subject'=>'Synthetic policy matrix','messages'=>[['sender'=>'customer','message'=>'Mã đơn '.str_repeat('a',32).' chưa nhận VPS.']]];
    $min=vynx_ticket_deep_minimize($transcript);$min['intent']=$intent;$min['facts']['product']=$product;
    $min['selection']=['kind'=>$scope==='none'?'order':$scope,'reference'=>$scope==='none'?null:($scope==='order'?str_repeat('a',32):'123'),'product'=>$product];
    $payments=$scope==='order'?['paid','unpaid','partial','unknown']:['unknown'];
    $fulfillments=$scope==='order'?['pending','processing','completed','review','refunded','unknown']:['unknown'];
    foreach($payments as $payment)foreach($fulfillments as $fulfillment)foreach(['active','pending','suspended','expired','none','unknown'] as $service)foreach([false,true] as $demo){
        $context=$scope==='none'?null:['status'=>'verified','product'=>$product,'payment'=>$payment,'fulfillment'=>$fulfillment,'service'=>$service,
            'demo'=>$demo,'observedAt'=>$now,'complete'=>true,'version'=>hash('sha256','synthetic-matrix')];
        $plan=vynx_ticket_deep_plan($min,$context,$now);
        if(!$plan['modelEligible'])continue;
        $plans++;
        if(array_diff($advertised[$intent],$plan['allowedKnowledge']))throw new RuntimeException('Advertised knowledge exceeds PHP plan');
        if(in_array('payment_once',$plan['allowedKnowledge'],true)){
            foreach([null,['action'=>'advise','knowledgeIds'=>[],'question'=>'none','body'=>'Bạn đối chiếu phần thông tin hiển thị để xác định mục cần hỗ trợ tiếp theo nhé.'],
                ['action'=>'advise','knowledgeIds'=>['service_panel'],'question'=>'none','body'=>'Bạn đối chiếu phần thông tin hiển thị để xác định mục cần hỗ trợ tiếp theo nhé.'],
                ['action'=>'advise','knowledgeIds'=>['service_panel','payment_once'],'question'=>'none','body'=>'Bạn đối chiếu phần thông tin hiển thị để xác định mục cần hỗ trợ tiếp theo nhé.']] as $model){
                $answer=vynx_ticket_deep_render($plan,$model,$identity);
                if(substr_count($answer['body'],vynx_ticket_deep_knowledge($product)['payment_once'])!==1)throw new RuntimeException('Mandatory payment caution missing or repeated');
                $warnings++;
            }
        }else{
            foreach([null,['action'=>'advise','knowledgeIds'=>['service_panel'],'question'=>'none','body'=>'Bạn đối chiếu phần thông tin hiển thị để xác định mục cần hỗ trợ tiếp theo nhé.']] as $model){
                $answer=vynx_ticket_deep_render($plan,$model,$identity);
                if(str_contains($answer['body'],vynx_ticket_deep_knowledge($product)['payment_once']))throw new RuntimeException('Unrequired payment caution added');
                $unrequired++;
            }
        }
    }
}
echo json_encode(['status'=>'PASS','modelEligiblePlanCombinations'=>$plans,'mandatoryWarningRenderCases'=>$warnings,'unrequiredWarningAbsentCases'=>$unrequired,'databaseQueries'=>0,'providerCalls'=>0],JSON_THROW_ON_ERROR).PHP_EOL;
