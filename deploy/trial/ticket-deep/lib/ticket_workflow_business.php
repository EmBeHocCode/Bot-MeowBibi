<?php
require_once __DIR__.'/ticket_console_reply.php';

function vynx_ticket_workflow_row($db,string $sql,array $params=[]){return $db->get_row_safe('SET STATEMENT max_statement_time=2 FOR '.$sql,$params);}
function vynx_ticket_workflow_rows($db,string $sql,array $params=[]):array{return $db->get_list_safe('SET STATEMENT max_statement_time=2 FOR '.$sql,$params);}

function vynx_ticket_workflow_digest(array $row,string $name,string $charset):string
{
    if(!is_string($row[$name]??null) || !preg_match('/^[a-f0-9]{64}$/D',$row[$name])
        || !in_array($row[$charset]??null,['utf8','utf8mb3','utf8mb4'],true))throw new DomainException('Unverified UTF8 digest');
    return $row[$name];
}
function vynx_ticket_workflow_length($value):int
{
    if((!is_int($value)&&!is_string($value)) || !preg_match('/^(?:0|[1-9][0-9]{0,9})$/D',(string)$value))throw new DomainException('Invalid original text length');
    return (int)$value;
}

function vynx_ticket_workflow_engines($db):void
{
    try{
        $rows=vynx_ticket_workflow_rows($db,"SELECT TABLE_NAME,ENGINE FROM information_schema.TABLES WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME IN ('tbl_tickets','tbl_ticket_replies','forum_notifications')");
    }catch(Throwable $error){throw new DomainException('Transactional ticket tables not verified');}
    if(count($rows)!==3)throw new DomainException('Transactional ticket tables missing');
    $expected=['tbl_tickets'=>true,'tbl_ticket_replies'=>true,'forum_notifications'=>true];
    foreach($rows as $row){
        $name=$row['TABLE_NAME']??'';
        if(!isset($expected[$name]) || !is_string($row['ENGINE']??null) || strtoupper($row['ENGINE'])!=='INNODB')throw new DomainException('Transactional ticket engine required');
        unset($expected[$name]);
    }
    if($expected)throw new DomainException('Transactional ticket metadata incomplete');
}

final class VynxTicketPrivateView implements JsonSerializable
{
    public function __construct(private array $privateData,private array $safeData){}
    public function forPrivateUi():array{return $this->privateData;}
    public function modelSafe():array{return $this->safeData;}
    public function jsonSerialize():array{return $this->safeData;}
    public function __debugInfo():array{return $this->safeData;}
    public function __serialize():array{throw new LogicException('Do not persist private ticket views');}
}

function vynx_ticket_workflow_actor($db,callable $authorize,string $phase):array
{
    // authorize is trusted PHP code, MUST validate server session binding and owned active chat room.
    $claimed=$authorize($db,$phase);
    if(!is_array($claimed) || !preg_match('/^[1-9][0-9]{0,9}$/D',(string)($claimed['id']??'')))throw new DomainException('Authorization required');
    $actor=vynx_ticket_workflow_row($db,'SELECT id,level,banned FROM users WHERE id=? FOR UPDATE',[(int)$claimed['id']]);
    if(!$actor || !vynx_admin_can($actor,'ai.chat') || !vynx_admin_can($actor,'ticket.write'))throw new DomainException('Forbidden');
    $encoding=vynx_ticket_workflow_row($db,'SELECT @@character_set_connection AS connection_charset,@@character_set_results AS results_charset');
    if(($encoding['connection_charset']??'')!=='utf8mb4' || ($encoding['results_charset']??'')!=='utf8mb4')throw new DomainException('UTF8MB4 connection required');
    return $actor;
}

function vynx_ticket_workflow_content(string $message):string
{
    if($message==='' || trim($message)!==$message || !preg_match('//u',$message) || mb_strlen($message,'UTF-8')>2000
        || preg_match('/[\x00-\x08\x0b\x0c\x0e-\x1f]/',$message))throw new DomainException('Invalid approved reply');
    return $message;
}

function vynx_ticket_workflow_snapshot(array $ticket,?array $latest):string
{
    if(($ticket['channel']??'')!=='console' || !in_array($ticket['status']??'', ['open','answered','closed'],true)
        || (int)($ticket['id']??0)<1 || (int)($ticket['user_id']??0)<1)throw new DomainException('Console ticket not ready');
    $subjectDigest=vynx_ticket_workflow_digest($ticket,'subject_sha256','subject_charset');
    $latest=$latest??['id'=>0,'user_id'=>0,'is_admin'=>0,'created_at'=>'','message_sha256'=>hash('sha256',''),'message_charset'=>'utf8mb4'];
    $messageDigest=vynx_ticket_workflow_digest($latest,'message_sha256','message_charset');
    return hash('sha256',json_encode(['version'=>'vynx.console.ticket.reply.snapshot.v2','hash_encoding'=>'mysql-convert-utf8mb4-v1','id'=>(int)$ticket['id'],'owner'=>(int)$ticket['user_id'],'channel'=>$ticket['channel'],
        'status'=>$ticket['status'],'created_at'=>$ticket['created_at'],'updated_at'=>$ticket['updated_at'],
        'subject_sha256'=>$subjectDigest,'subject_charset'=>$ticket['subject_charset'],'latest_id'=>(int)$latest['id'],
        'latest_user'=>(int)$latest['user_id'],'latest_admin'=>(int)$latest['is_admin'],'latest_created_at'=>$latest['created_at'],
        'latest_message_sha256'=>$messageDigest,'latest_message_charset'=>$latest['message_charset']],JSON_THROW_ON_ERROR));
}

function vynx_ticket_workflow_locked($db,int $ticketId,bool $readOnly=false):array
{
    if($ticketId<1)throw new DomainException('Invalid ticket');
    $ticket=vynx_ticket_workflow_row($db,'SELECT id,user_id,LEFT(CONVERT(subject USING utf8mb4),255) AS subject,CHAR_LENGTH(CONVERT(subject USING utf8mb4)) AS subject_length,SHA2(CONVERT(subject USING utf8mb4),256) AS subject_sha256,CHARSET(subject) AS subject_charset,channel,status,created_at,updated_at FROM tbl_tickets WHERE id=? FOR UPDATE',[$ticketId]);
    if(!$ticket)throw new DomainException('Ticket unavailable');
    if(!$readOnly && !in_array($ticket['status']??'', ['open','answered'],true))throw new DomainException('Ticket closed');
    $latest=vynx_ticket_workflow_row($db,'SELECT id,user_id,is_admin,SHA2(CONVERT(message USING utf8mb4),256) AS message_sha256,CHARSET(message) AS message_charset,created_at FROM tbl_ticket_replies WHERE ticket_id=? ORDER BY id DESC LIMIT 1',[$ticketId]);
    if(!$readOnly && (!$latest || (int)$latest['id']<1))throw new DomainException('Initial ticket message not ready');
    return ['ticket'=>$ticket,'latest'=>$latest,'snapshot'=>vynx_ticket_workflow_snapshot($ticket,$latest?:null)];
}

function vynx_ticket_workflow_list($db,callable $authorize,string $status='all'):array
{
    if(!in_array($status,['all','open','answered','closed'],true))throw new DomainException('Invalid status');
    return $db->transaction(static function($db)use($authorize,$status):array{
        vynx_ticket_workflow_actor($db,$authorize,'read');
        $rows=vynx_ticket_workflow_rows($db,"SELECT id,status,created_at,updated_at FROM tbl_tickets WHERE channel='console' AND (?='all' OR status=?) ORDER BY id DESC LIMIT 25",[$status,$status]);
        if(count($rows)>25)throw new RuntimeException('Invalid list response');
        $result=array_map(static fn($row)=>['ticket_id'=>(int)$row['id'],'status'=>$row['status'],'created_at'=>$row['created_at'],
            'updated_at'=>$row['updated_at'],'view_path'=>'/cpanel/ticket/view/'.(int)$row['id']],$rows);
        vynx_ticket_workflow_actor($db,$authorize,'before_read_return');
        return $result;
    });
}

function vynx_ticket_workflow_read($db,int $ticketId,callable $authorize):VynxTicketPrivateView
{
    return $db->transaction(static function($db)use($ticketId,$authorize):VynxTicketPrivateView{
        vynx_ticket_workflow_actor($db,$authorize,'read');
        $state=vynx_ticket_workflow_locked($db,$ticketId,true);
        $rows=vynx_ticket_workflow_rows($db,'SELECT id,is_admin,LEFT(CONVERT(message USING utf8mb4),2000) AS message,CHAR_LENGTH(CONVERT(message USING utf8mb4)) AS original_length,CHARSET(message) AS message_charset,created_at FROM tbl_ticket_replies WHERE ticket_id=? ORDER BY id DESC LIMIT 21',[$ticketId]);
        if(count($rows)>21)throw new RuntimeException('Invalid transcript response');
        $hasMore=count($rows)>20;$rows=array_slice($rows,0,20);
        $messages=array_map(static function($row):array{
            if(!is_string($row['message']??null) || !mb_check_encoding($row['message'],'UTF-8') || mb_strlen($row['message'],'UTF-8')>2000
                || !in_array($row['message_charset']??null,['utf8','utf8mb3','utf8mb4'],true))throw new DomainException('Invalid bounded transcript');
            $length=vynx_ticket_workflow_length($row['original_length']??null);
            if(mb_strlen($row['message'],'UTF-8')!==min($length,2000))throw new DomainException('Transcript length mismatch');
            return ['id'=>(int)$row['id'],'sender'=>(int)$row['is_admin']===1?'staff':'customer','message'=>$row['message'],
                'truncated'=>$length>2000,'created_at'=>$row['created_at']];
        },array_reverse($rows));
        $subjectLength=vynx_ticket_workflow_length($state['ticket']['subject_length']??null);
        if(!is_string($state['ticket']['subject']??null) || !mb_check_encoding($state['ticket']['subject'],'UTF-8')
            || mb_strlen($state['ticket']['subject'],'UTF-8')!==min($subjectLength,255))throw new DomainException('Subject length mismatch');
        $safe=['ticket_id'=>$ticketId,'status'=>$state['ticket']['status'],'snapshot'=>$state['snapshot'],'latest_reply_id'=>(int)($state['latest']['id']??0),
            'canReply'=>in_array($state['ticket']['status'],['open','answered'],true) && !empty($state['latest']['id']),
            'visible_message_count'=>count($messages),'view_path'=>'/cpanel/ticket/view/'.$ticketId];
        vynx_ticket_workflow_actor($db,$authorize,'before_read_return');
        return new VynxTicketPrivateView(['ticket'=>['id'=>$ticketId,'subject'=>$state['ticket']['subject'],
            'status'=>$state['ticket']['status'],'created_at'=>$state['ticket']['created_at'],'updated_at'=>$state['ticket']['updated_at']],
            'subjectTruncated'=>$subjectLength>255,'messages'=>$messages,
            'transcriptWindow'=>'latest20','hasMore'=>$hasMore],$safe);
    });
}

function vynx_ticket_workflow_send($db,array $command,callable $authorize,callable $validateClaim,?callable $enqueue=null):array
{
    $keys=array_keys($command);sort($keys);
    if($keys!==['content','snapshot','ticket_id'] || !is_int($command['ticket_id']) || $command['ticket_id']<1
        || !is_string($command['snapshot']) || !preg_match('/^[a-f0-9]{64}$/D',$command['snapshot']) || !is_string($command['content']))return ['status'=>'denied','reason'=>'invalid_command'];
    try{$content=vynx_ticket_workflow_content($command['content']);}catch(DomainException $error){return ['status'=>'denied','reason'=>'invalid_content'];}
    try{
        $saved=$db->transaction(static function($db)use($command,$content,$authorize,$validateClaim):array{
            $actor=vynx_ticket_workflow_actor($db,$authorize,'before_write');
            vynx_ticket_workflow_engines($db);
            $state=vynx_ticket_workflow_locked($db,$command['ticket_id']);
            if(!hash_equals($state['snapshot'],$command['snapshot']))throw new DomainException('Snapshot changed');
            // The external durable ledger MUST already be CLAIMED; this callback checks its exact binding, never retries it.
            $binding=['actor_id'=>(int)$actor['id'],'ticket_id'=>$command['ticket_id'],'action'=>'reply','snapshot'=>$state['snapshot'],
                'content_sha256'=>hash('sha256',$content),'content'=>$content];
            if($validateClaim($db,$binding)!==true)throw new DomainException('Confirmation unavailable');
            $saved=vynx_ticket_console_reply_locked($db,$actor,$state['ticket'],$content,true);
            $row=vynx_ticket_workflow_row($db,'SELECT id,ticket_id,user_id,is_admin,SHA2(CONVERT(message USING utf8mb4),256) AS message_sha256,CHARSET(message) AS message_charset FROM tbl_ticket_replies WHERE id=?',[$saved['reply_id']]);
            if(!$row || (int)$row['id']!==$saved['reply_id'] || (int)$row['ticket_id']!==$command['ticket_id'] || (int)$row['user_id']!==(int)$actor['id']
                || (int)$row['is_admin']!==1 || !hash_equals(hash('sha256',$content),vynx_ticket_workflow_digest($row,'message_sha256','message_charset')))throw new RuntimeException('Reply verification failed');
            $final=vynx_ticket_workflow_actor($db,$authorize,'before_commit');
            if((int)$final['id']!==(int)$actor['id'])throw new DomainException('Actor changed');
            $after=vynx_ticket_workflow_row($db,'SELECT id,user_id,channel,status FROM tbl_tickets WHERE id=?',[$command['ticket_id']]);
            if(!$after || $after['status']!=='answered' || $after['channel']!=='console' || (int)$after['user_id']!==(int)$state['ticket']['user_id'])throw new RuntimeException('Ticket verification failed');
            if($validateClaim($db,$binding)!==true)throw new DomainException('Confirmation expired before commit');
            return $saved+['actor_id'=>(int)$actor['id']];
        });
    }catch(DomainException $error){return ['status'=>'denied','reason'=>'authorization_confirmation_or_snapshot_changed'];}
    catch(Throwable $error){return ['status'=>'unknown','reason'=>'inspect_ticket_before_any_new_action','retry_allowed'=>false];}
    $mail='not_required';
    if($saved['user_id']>0 && $saved['actor_id']!==$saved['user_id']){
        try{
            if($enqueue===null){require_once __DIR__.'/customer_mail.php';$enqueue=static fn($db,$event,$user,$type,$payload)=>vynx_customer_mail_enqueue(new VynxTicketPostCommitMailDatabase($db),$event,$user,$type,$payload);}
            $mail=$enqueue($db,'ticket-reply:'.$saved['reply_id'],$saved['user_id'],'ticket_reply',['ticket_id'=>$command['ticket_id'],'reply_id'=>$saved['reply_id']])===true?'queued':'unavailable';
        }catch(Throwable $error){$mail='unavailable';}
    }
    return ['status'=>'committed','ticket_id'=>$command['ticket_id'],'reply_id'=>$saved['reply_id'],'ticket_status'=>'answered','mail_status'=>$mail];
}

final class VynxTicketPostCommitMailDatabase
{
    public function __construct(private $db){}
    public function get_row_safe($sql,$params=[]){
        if($sql!=="SHOW TABLES LIKE 'customer_mail_events'" || $params!==[])throw new RuntimeException('Unexpected mail readiness SQL');
        return $this->db->transaction(static fn($db)=>$db->get_row_safe($sql,$params));
    }
    public function transaction(callable $callback){return $this->db->transaction($callback);}
}

function vynx_admin_ticket_list($db,callable $authorize,string $status):array
{
    return vynx_ticket_workflow_list($db,static fn($db,$phase)=>$authorize($db),$status);
}
function vynx_admin_ticket_read($db,callable $authorize,int $ticketId):array
{
    $view=vynx_ticket_workflow_read($db,$ticketId,static fn($db,$phase)=>$authorize($db));
    return $view->forPrivateUi()+['snapshot'=>$view->modelSafe()['snapshot'],'canReply'=>$view->modelSafe()['canReply'],'modelSafe'=>$view->modelSafe()];
}
function vynx_admin_ticket_send($db,callable $authorize,callable $verifyClaim,int $id,string $snapshot,string $body):array
{
    $result=vynx_ticket_workflow_send($db,['ticket_id'=>$id,'snapshot'=>$snapshot,'content'=>$body],
        static fn($db,$phase)=>$authorize($db),static function($db,$binding)use($verifyClaim):bool{if($verifyClaim($db)!==null)throw new DomainException('Claim verifier must return void');return true;});
    if($result['status']!=='committed')return $result+['retryAllowed'=>false];
    return ['status'=>'committed','ticketId'=>$result['ticket_id'],'replyId'=>$result['reply_id'],'mailQueued'=>$result['mail_status']==='queued'];
}
