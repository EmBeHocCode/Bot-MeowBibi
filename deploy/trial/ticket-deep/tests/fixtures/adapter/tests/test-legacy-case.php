<?php
declare(strict_types=1);
$candidate=realpath($argv[1]??'');
$mode=$argv[2]??'';
if(!$candidate||!in_array($mode,['baseline','candidate'],true))throw new RuntimeException('Explicit candidate and mode required');
require __DIR__.'/test-lib.php';
require $candidate.'/fixture-dependencies/admin_permissions.php';
require $candidate.'/fixture-dependencies/notifications.php';
require $candidate.($mode==='baseline'?'/fixture-dependencies/':'/backend/services/').'ticket_console_reply.php';
function normalize($value){
    if(!is_array($value))return $value;
    foreach($value as $key=>$item)$value[$key]=in_array($key,['created_at','updated_at'],true)?'<fixture-clock>':normalize($item);
    return $value;
}
$cases=[];
foreach(['admin','customer','customer_long','closed_admin','closed_customer','closed_lax','landing_admin','landing_customer','foreign_owner','banned_customer','banned_admin','unprivileged_admin','empty_body','invalid_id','update_failure','lax_update_failure','notification_failure','legacy_channel_lax'] as $case){
    $db=new AutoFakeDatabase();$admin=!in_array($case,['customer','customer_long','closed_customer','landing_customer','foreign_owner','banned_customer'],true);
    $actor=$db->users[$admin?1:9];$body=$case==='customer_long'?str_repeat('Noi dung UTF8 an toan: \n',150):'Exact synthetic body <code> & quotes \' "';$strict=true;
    switch($case){
        case 'closed_admin':case 'closed_customer':$db->ticket['status']='closed';break;
        case 'closed_lax':$db->ticket['status']='closed';$strict=false;break;
        case 'landing_admin':case 'landing_customer':$db->ticket['channel']='landing_chat';break;
        case 'foreign_owner':$db->ticket['user_id']=10;break;
        case 'banned_customer':case 'banned_admin':$actor['banned']=1;$db->users[$actor['id']]=$actor;break;
        case 'unprivileged_admin':$actor['level']='user';break;
        case 'empty_body':$body='   ';break;
        case 'invalid_id':$db->ticket['id']=0;break;
        case 'update_failure':$db->failUpdate=true;break;
        case 'lax_update_failure':$db->failUpdate=true;$strict=false;break;
        case 'notification_failure':$db->failNotification=true;break;
        case 'legacy_channel_lax':$db->ticket['channel']='legacy';$strict=false;break;
    }
    try{
        $result=$db->transaction(fn($db)=>vynx_ticket_console_reply_locked($db,$actor,$db->ticket,$body,$admin,$strict));
        $outcome=['result'=>$result];
    }catch(Throwable $error){$outcome=['exception'=>get_class($error),'message'=>$error->getMessage()];}
    $cases[$case]=['outcome'=>$outcome,'trace'=>normalize($db->trace),'ticket'=>normalize($db->ticket),'replies'=>normalize($db->replies),'notes'=>normalize($db->notes)];
}
foreach(['client_wrapper','client_long','client_closed','client_banned','client_foreign','client_landing','client_invalid_utf8'] as $case){
    $db=new AutoFakeDatabase();$body=$case==='client_long'?str_repeat('Unicode an toan ',200):'Customer exact text';
    if($case==='client_closed')$db->ticket['status']='closed';
    if($case==='client_banned')$db->users[9]['banned']=1;
    if($case==='client_foreign')$db->ticket['user_id']=10;
    if($case==='client_landing')$db->ticket['channel']='landing_chat';
    if($case==='client_invalid_utf8')$body="\xff";
    try{$outcome=['result'=>vynx_ticket_client_console_reply($db,$db->users[9],51,$body)];}
    catch(Throwable $error){$outcome=['exception'=>get_class($error),'message'=>$error->getMessage()];}
    $cases[$case]=['outcome'=>$outcome,'trace'=>normalize($db->trace),'ticket'=>normalize($db->ticket),'replies'=>normalize($db->replies),'notes'=>normalize($db->notes)];
}
echo json_encode($cases,JSON_THROW_ON_ERROR|JSON_UNESCAPED_UNICODE),"\n";
