<?php
// Internal primitive: caller must own the OUTERMOST transaction and the ticket row lock.
function vynx_ticket_console_reply_locked($db,array $actor,array $ticket,string $message,bool $admin,bool $strict=true):array
{
    $id=(int)($ticket['id']??0);
    if($id<1 || trim($message)==='' || ($ticket['channel']??'')==='landing_chat') throw new DomainException('Ticket unavailable');
    if($strict && (($ticket['channel']??'')!=='console' || !in_array($ticket['status']??'', ['open','answered'],true))) throw new DomainException('Console ticket unavailable');
    if($admin){if(!vynx_admin_can($actor,'ticket.write'))throw new DomainException('Forbidden');}
    elseif(empty($actor['id']) || !empty($actor['banned']) || (int)$ticket['user_id']!==(int)$actor['id'])throw new DomainException('Not ticket owner');
    return vynx_ticket_console_reply_persist_locked($db,$actor,$ticket,$message,$admin,$strict,$admin?'answered':'open');
}

function vynx_ticket_client_console_reply($db,array $actor,int $ticketId,string $message):int
{
    if($ticketId<1 || empty($actor['id']) || trim($message)==='' || !preg_match('//u',$message))throw new DomainException('Invalid reply');
    return $db->transaction(static function($db)use($actor,$ticketId,$message):int{
        $fresh=$db->get_row_safe('SET STATEMENT max_statement_time=2 FOR SELECT id,username,name,banned FROM users WHERE id=? FOR UPDATE',[(int)$actor['id']]);
        if(!$fresh || !empty($fresh['banned']))throw new DomainException('Account unavailable');
        $ticket=$db->get_row_safe('SET STATEMENT max_statement_time=2 FOR SELECT id,user_id,channel,status FROM tbl_tickets WHERE id=? FOR UPDATE',[$ticketId]);
        if(!$ticket)throw new DomainException('Ticket unavailable');
        return vynx_ticket_console_reply_locked($db,$fresh,$ticket,$message,false)['reply_id'];
    });
}

// Internal only: all identity/channel/claim checks and the outer ticket lock belong to the caller.
function vynx_ticket_console_reply_persist_locked($db,array $actor,array $ticket,string $message,bool $admin,bool $strict,string $status):array
{
    if(!in_array($status,$admin?['open','answered']:['open'],true))throw new DomainException('Invalid reply status');
    $id=(int)($ticket['id']??0);
    if(!$db->insert_safe('tbl_ticket_replies',['ticket_id'=>$id,'user_id'=>(int)$actor['id'],'message'=>$message,'is_admin'=>$admin?1:0,'created_at'=>date('Y-m-d H:i:s')]))throw new RuntimeException('Cannot save ticket reply');
    $replyId=(int)$db->get_id_insert();
    if($replyId<1)throw new RuntimeException('Cannot identify saved reply');
    $updated=$db->update_safe('tbl_tickets',['status'=>$status,'updated_at'=>date('Y-m-d H:i:s')],'id=?',[$id]);
    if($strict && $updated===false)throw new RuntimeException('Cannot update ticket');
    if($admin){
        if((int)$ticket['user_id']>0 && (int)$ticket['user_id']!==(int)$actor['id']){
            $notified=notification_create($db,(int)$ticket['user_id'],'ticket_reply','Ticket #'.$id.' đã được phản hồi',notification_excerpt($message,120),'ticket',$id);
            if($strict && $notified===false)throw new RuntimeException('Cannot save notification');
        }
    }else{
        notification_create_for_admins($db,'ticket_message','Tin nhắn mới tại Ticket #'.$id,
            (($actor['name']??'')?:($actor['username']??'' )).': '.notification_excerpt($message,120),'ticket',$id,(int)$actor['id']);
    }
    return ['reply_id'=>$replyId,'user_id'=>(int)$ticket['user_id']];
}
