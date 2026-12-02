<?php
// Audit-only: original deployed intent code + in-memory query recorder. No DB.
if(PHP_SAPI!=='cli'||count($argv)!==2)exit(90);
require $argv[1].'/backend/services/meow_readonly.php';
final class IntentAuditRecorder {
    public int $identityCalls=0;
    public function get_row_safe($sql,$parameters=[]){
        if($sql==='SELECT id,level,banned FROM users WHERE id=?'){$this->identityCalls++;return['id'=>101,'level'=>'admin','banned'=>0];}
        throw new RuntimeException('Unexpected business query in source-only audit');
    }
}
$out=[];
foreach(['xem thu nhập tháng này','check thu nhập tháng này','kiểm tra thu nhập tháng này','xem doanh thu tháng này','thống kê tháng này','panel có những chức năng gì']as$message){
    $db=new IntentAuditRecorder();
    $reply=vynx_ai_readonly_reply($db,$message,'admin',['id'=>101,'level'=>'admin','banned'=>0]);
    $out[]=['query'=>$message,'normalized'=>vynx_ai_readonly_normalize($message),'php_direct'=>$reply!==null,
        'identity_recorder_calls'=>$db->identityCalls,'business_db_calls'=>0,
        'period_refusal'=>is_string($reply)&&str_contains($reply,'khoảng thời gian')];
}
echo json_encode(['scope'=>'SOURCE_ONLY_NO_DATABASE','cases'=>$out],JSON_UNESCAPED_UNICODE|JSON_PRETTY_PRINT);
