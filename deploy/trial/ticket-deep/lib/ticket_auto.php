<?php
declare(strict_types=1);
require_once __DIR__.'/ticket_workflow_business.php';

final class VynxTicketAutoPrepared implements JsonSerializable
{
    public function __construct(private array $envelope){}
    public function forWorker():array{return $this->envelope;}
    public function modelSafe():array{return ['requiresMinimization'=>true,'containsPrivateTicketData'=>true];}
    public function jsonSerialize():array{return $this->modelSafe();}
    public function __debugInfo():array{return $this->modelSafe();}
    public function __serialize():array{throw new LogicException('Do not persist or forward private transcript objects');}
}

// Only the auto path accepts a verified no-op OPEN update; legacy strict behavior is unchanged.
final class VynxTicketAutoPersistenceDatabase
{
    public function __construct(private $db,private array $ticket){}
    public function insert_safe($table,$data){return $this->db->insert_safe($table,$data);}
    public function get_id_insert(){return $this->db->get_id_insert();}
    public function get_list_safe($sql,$params=[]){
        if($sql!=="SELECT `id` FROM `users` WHERE `level` = ? AND `banned` = 0 ORDER BY `id` ASC"||$params!==['admin'])throw new LogicException('Unexpected notification recipient query');
        return vynx_ticket_workflow_rows($this->db,$sql,$params);
    }
    public function update_safe($table,$data,$where,$params=[]){
        $result=$this->db->update_safe($table,$data,$where,$params);
        if($result!==false)return $result;
        if($table!=='tbl_tickets'||$where!=='id=?'||$params!==[(int)$this->ticket['id']]||array_keys($data)!==['status','updated_at']||$data['status']!=='open')return false;
        $row=vynx_ticket_workflow_row($this->db,'SELECT id,user_id,channel,status,updated_at FROM tbl_tickets WHERE id=?',[(int)$this->ticket['id']]);
        return $row&&(int)$row['id']===(int)$this->ticket['id']&&(int)$row['user_id']===(int)$this->ticket['user_id']
            &&$row['channel']==='console'&&$row['status']==='open'&&$row['updated_at']===$data['updated_at'];
    }
}

function vynx_ticket_auto_config(callable $reload):?array
{
    $config=$reload();
    if(!is_array($config)||($config['enabled']??false)!==true)return null;
    $keys=array_keys($config);sort($keys);
    if($keys!==['afterReplyId','afterTicketId','claimKey','enabled','revision','scope']
        ||$config['scope']!=='all_new'||!is_int($config['revision'])||$config['revision']<1||$config['revision']>2147483647
        ||!is_int($config['afterTicketId'])||$config['afterTicketId']<0||$config['afterTicketId']>2147483647
        ||!is_int($config['afterReplyId'])||$config['afterReplyId']<0
        ||!is_string($config['claimKey'])||strlen($config['claimKey'])<32||strlen($config['claimKey'])>128)throw new DomainException('Invalid server-only all-new ticket scope');
    return $config;
}
function vynx_ticket_auto_config_digest(array $config):string
{
    return hash('sha256',json_encode([$config['scope'],$config['revision'],$config['afterTicketId'],$config['afterReplyId'],hash('sha256',$config['claimKey'])],JSON_THROW_ON_ERROR));
}
function vynx_ticket_auto_reload(callable $reload,string $expected):array
{
    $config=vynx_ticket_auto_config($reload);
    if($config===null||!hash_equals($expected,vynx_ticket_auto_config_digest($config)))throw new DomainException('Automatic ticket configuration changed');
    return $config;
}
function vynx_ticket_auto_metadata($db):void
{
    // The private worker configures ONLY its dedicated connection before BEGIN.
    // The nonlocking owner hint must not freeze later decisions at an old RR snapshot.
    $isolation=vynx_ticket_workflow_row($db,'SELECT @@tx_isolation AS transaction_isolation');
    if(($isolation['transaction_isolation']??null)!=='READ-COMMITTED')throw new DomainException('Dedicated READ COMMITTED connection required');
    $required=['users','vynx_ai_bot_accounts','tbl_tickets','tbl_ticket_replies','forum_notifications','vynx_support_ai_jobs'];
    $rows=vynx_ticket_workflow_rows($db,"SELECT TABLE_NAME,ENGINE FROM information_schema.TABLES WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME IN ('users','vynx_ai_bot_accounts','tbl_tickets','tbl_ticket_replies','forum_notifications','vynx_support_ai_jobs')");
    $seen=[];
    foreach($rows as $row){if(!in_array($row['TABLE_NAME']??null,$required,true)||strtoupper($row['ENGINE']??'')!=='INNODB'||isset($seen[$row['TABLE_NAME']]))throw new DomainException('Transactional automatic ticket tables required');$seen[$row['TABLE_NAME']]=true;}
    if(count($seen)!==6)throw new DomainException('Automatic ticket table metadata missing');
    $columns=vynx_ticket_workflow_rows($db,"SELECT COLUMN_NAME,DATA_TYPE,CHARACTER_MAXIMUM_LENGTH,CHARACTER_SET_NAME,IS_NULLABLE FROM information_schema.COLUMNS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='vynx_support_ai_jobs'");
    $types=['source_reply_id'=>'bigint','ticket_id'=>'int','visit_hash'=>'char','duty_revision'=>'bigint','status'=>'varchar','created_at'=>'datetime','updated_at'=>'datetime'];
    if(count($columns)!==7)throw new DomainException('Automatic ticket job schema changed');
    foreach($columns as $column){
        $name=$column['COLUMN_NAME']??'';
        if(!isset($types[$name])||$column['DATA_TYPE']!==$types[$name]||$column['IS_NULLABLE']!=='NO')throw new DomainException('Automatic ticket job columns invalid');
        if($name==='visit_hash'&&((int)$column['CHARACTER_MAXIMUM_LENGTH']!==64||$column['CHARACTER_SET_NAME']!=='ascii'))throw new DomainException('Job binding column invalid');
        if($name==='status'&&(int)$column['CHARACTER_MAXIMUM_LENGTH']!==12)throw new DomainException('Job status column invalid');
        unset($types[$name]);
    }
    if($types)throw new DomainException('Incomplete job columns');
    $indexes=vynx_ticket_workflow_rows($db,"SELECT INDEX_NAME,NON_UNIQUE,SEQ_IN_INDEX,COLUMN_NAME FROM information_schema.STATISTICS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='vynx_support_ai_jobs' AND NON_UNIQUE=0 ORDER BY INDEX_NAME,SEQ_IN_INDEX");
    $groups=[];foreach($indexes as $index)$groups[$index['INDEX_NAME']][]=[(int)$index['SEQ_IN_INDEX'],$index['COLUMN_NAME']];
    if(!in_array([[1,'source_reply_id']],array_values($groups),true))throw new DomainException('Unique source turn required');
    $charset=vynx_ticket_workflow_row($db,'SELECT @@character_set_connection AS connection_charset,@@character_set_results AS results_charset');
    if(($charset['connection_charset']??'')!=='utf8mb4'||($charset['results_charset']??'')!=='utf8mb4')throw new DomainException('UTF8MB4 connection required');
}

function vynx_ticket_auto_state($db,int $ticketId):array
{
    // Owner projection is a lock-order hint, never authority; revalidate after the ticket lock.
    $hint=vynx_ticket_workflow_row($db,'SELECT id,user_id FROM tbl_tickets WHERE id=?',[$ticketId]);
    if(!$hint||(int)$hint['user_id']<1)throw new DomainException('Ticket owner unavailable');
    $owner=vynx_ticket_workflow_row($db,'SELECT id,level,banned FROM users WHERE id=? FOR UPDATE',[(int)$hint['user_id']]);
    if(!$owner||!in_array($owner['banned']??null,[0,'0'],true)||!is_string($owner['level']??null)||$owner['level']===''||$owner['level']==='ai_bot'||(int)$owner['id']!==(int)$hint['user_id'])throw new DomainException('Ticket owner unavailable');
    $bot=vynx_ticket_workflow_row($db,"SELECT u.id,u.level,u.banned FROM vynx_ai_bot_accounts b JOIN users u ON u.id=b.user_id WHERE b.bot_key='meow-ai' FOR UPDATE");
    if(!$bot||(int)$bot['id']<1||$bot['level']!=='ai_bot'||!in_array($bot['banned']??null,[0,'0'],true))throw new DomainException('Registered bot unavailable');
    $state=vynx_ticket_workflow_locked($db,$ticketId);
    if($state['ticket']['channel']!=='console'||$state['ticket']['status']!=='open')throw new DomainException('Open console ticket required');
    if((int)$owner['id']!==(int)$state['ticket']['user_id'])throw new DomainException('Ticket owner changed before lock');
    $latest=$state['latest'];
    if((string)$latest['is_admin']!=='0'||(int)$latest['user_id']!==(int)$owner['id'])throw new DomainException('Latest turn is not the active customer owner');
    $human=vynx_ticket_workflow_row($db,'SELECT EXISTS(SELECT 1 FROM tbl_ticket_replies WHERE ticket_id=? AND is_admin=1 AND (user_id IS NULL OR user_id<>?)) AS human_handled',[$ticketId,(int)$bot['id']]);
    if(!is_array($human)||!in_array((string)($human['human_handled']??''),['0','1'],true))throw new DomainException('Human handoff evidence unavailable');
    return $state+['bot'=>$bot,'owner'=>$owner,'humanHandled'=>(string)$human['human_handled']==='1'];
}
function vynx_ticket_auto_private_transcript($db,array $state):array
{
    $rows=vynx_ticket_workflow_rows($db,'SELECT is_admin,user_id,LEFT(CONVERT(message USING utf8mb4),2000) AS message,CHAR_LENGTH(CONVERT(message USING utf8mb4)) AS original_length,CHARSET(message) AS message_charset FROM tbl_ticket_replies WHERE ticket_id=? AND id<=? AND ((is_admin=0 AND user_id=?) OR (is_admin=1 AND user_id=?)) ORDER BY id DESC LIMIT 13',[(int)$state['ticket']['id'],(int)$state['latest']['id'],(int)$state['owner']['id'],(int)$state['bot']['id']]);
    if(count($rows)>13)throw new DomainException('Transcript response unbounded');
    $hasMore=count($rows)>12;$messages=[];
    foreach(array_reverse(array_slice($rows,0,12)) as $row){
        $length=vynx_ticket_workflow_length($row['original_length']??null);
        if(!is_string($row['message']??null)||!mb_check_encoding($row['message'],'UTF-8')||!in_array($row['message_charset']??null,['utf8','utf8mb3','utf8mb4'],true)
            ||mb_strlen($row['message'],'UTF-8')!==min(2000,$length))throw new DomainException('Invalid bounded transcript');
        $customer=(string)$row['is_admin']==='0'&&(int)$row['user_id']===(int)$state['owner']['id'];
        $ownBot=(string)$row['is_admin']==='1'&&(int)$row['user_id']===(int)$state['bot']['id'];
        if(!$customer&&!$ownBot)throw new DomainException('Private staff transcript rejected');
        $messages[]=['sender'=>$customer?'customer':'bot','message'=>$row['message'],'truncated'=>$length>2000];
    }
    $subject=$state['ticket']['subject'];$subjectLength=vynx_ticket_workflow_length($state['ticket']['subject_length']??null);
    if(!is_string($subject)||!mb_check_encoding($subject,'UTF-8')||mb_strlen($subject,'UTF-8')!==min(255,$subjectLength))throw new DomainException('Invalid bounded subject');
    return ['subject'=>$subject,'subjectTruncated'=>$subjectLength>255,'messages'=>$messages,'hasMore'=>$hasMore,'humanHandled'=>false];
}
function vynx_ticket_auto_binding(array $state,array $config):string
{
    return hash_hmac('sha256',json_encode(['domain'=>'vynx.console.auto.allnew.v1','scope'=>$config['scope'],'ticket'=>(int)$state['ticket']['id'],'owner'=>(int)$state['owner']['id'],'owner_role'=>$state['owner']['level'],
        'bot'=>(int)$state['bot']['id'],'source'=>(int)$state['latest']['id'],'snapshot'=>$state['snapshot'],
        'configuration'=>vynx_ticket_auto_config_digest($config)],JSON_THROW_ON_ERROR),$config['claimKey']);
}

function vynx_ticket_auto_prepare($db,callable $reloadConfig,int $ticketId,?int $now=null):array
{
    try{$config=vynx_ticket_auto_config($reloadConfig);}catch(Throwable $error){return ['status'=>'unavailable','retryAllowed'=>false];}
    if($config===null)return ['status'=>'disabled'];
    if($ticketId<1||$ticketId>2147483647)return ['status'=>'unavailable','retryAllowed'=>false];
    if($ticketId<=$config['afterTicketId'])return ['status'=>'skip','reason'=>'before_activation_ticket'];
    $digest=vynx_ticket_auto_config_digest($config);$now??=time();
    try{return $db->transaction(static function($db)use($config,$digest,$now,$reloadConfig,$ticketId):array{
        vynx_ticket_auto_reload($reloadConfig,$digest);
        vynx_ticket_auto_metadata($db);$state=vynx_ticket_auto_state($db,$ticketId);
        if($state['humanHandled'])return ['status'=>'needs_human','reason'=>'human_already_handled','retryAllowed'=>false];
        $source=(int)$state['latest']['id'];
        if($source<=$config['afterReplyId'])return ['status'=>'skip','reason'=>'before_activation_watermark'];
        $existing=vynx_ticket_workflow_row($db,'SELECT source_reply_id,ticket_id,visit_hash,duty_revision,status FROM vynx_support_ai_jobs WHERE source_reply_id=? FOR UPDATE',[$source]);
        if($existing)return ['status'=>$existing['status']==='done'?'already_handled':'quarantined','retryAllowed'=>false];
        // Global rate serialization requires the coordinator-owned singleton worker lock, not ticket locks across owners.
        $rate=vynx_ticket_workflow_row($db,"SELECT COUNT(*) AS total FROM vynx_support_ai_jobs j JOIN tbl_tickets t ON t.id=j.ticket_id WHERE t.channel='console' AND j.created_at>=DATE_SUB(NOW(),INTERVAL 1 MINUTE)");
        $daily=vynx_ticket_workflow_row($db,"SELECT COUNT(*) AS total FROM vynx_support_ai_jobs j JOIN tbl_tickets t ON t.id=j.ticket_id WHERE t.channel='console' AND j.ticket_id=? AND j.created_at>=DATE_SUB(NOW(),INTERVAL 24 HOUR)",[$ticketId]);
        $ownerDaily=vynx_ticket_workflow_row($db,"SELECT COUNT(*) AS total FROM vynx_support_ai_jobs j JOIN tbl_tickets t ON t.id=j.ticket_id JOIN tbl_ticket_replies r ON r.id=j.source_reply_id AND r.ticket_id=j.ticket_id WHERE t.channel='console' AND r.is_admin=0 AND r.user_id=? AND j.created_at>=DATE_SUB(NOW(),INTERVAL 24 HOUR)",[(int)$state['owner']['id']]);
        $globalDaily=vynx_ticket_workflow_row($db,"SELECT COUNT(*) AS total FROM vynx_support_ai_jobs j JOIN tbl_tickets t ON t.id=j.ticket_id WHERE t.channel='console' AND j.created_at>=DATE_SUB(NOW(),INTERVAL 24 HOUR)");
        foreach([$rate,$daily,$ownerDaily,$globalDaily] as $count)if(!isset($count['total'])||!ctype_digit((string)$count['total']))throw new DomainException('Rate evidence unavailable');
        if((int)$rate['total']>=5||(int)$daily['total']>=6||(int)$ownerDaily['total']>=20||(int)$globalDaily['total']>=200)return ['status'=>'skip','reason'=>'rate_limited'];
        $transcript=vynx_ticket_auto_private_transcript($db,$state);
        vynx_ticket_auto_reload($reloadConfig,$digest);
        $binding=vynx_ticket_auto_binding($state,$config);
        if(!$db->query_safe("INSERT INTO vynx_support_ai_jobs(source_reply_id,ticket_id,visit_hash,duty_revision,status,created_at,updated_at) VALUES(?,?,?,?,'pending',NOW(),NOW())",[$source,$ticketId,$binding,$config['revision']]))throw new RuntimeException('Cannot claim source turn');
        $saved=vynx_ticket_workflow_row($db,'SELECT source_reply_id,ticket_id,visit_hash,duty_revision,status FROM vynx_support_ai_jobs WHERE source_reply_id=? FOR UPDATE',[$source]);
        if(!$saved||$saved['status']!=='pending'||(int)$saved['ticket_id']!==$ticketId||(int)$saved['duty_revision']!==$config['revision']||!hash_equals($binding,$saved['visit_hash']))throw new RuntimeException('Claim verification failed');
        vynx_ticket_auto_reload($reloadConfig,$digest);
        return ['status'=>'claimed','prepared'=>new VynxTicketAutoPrepared(['ticketId'=>$ticketId,'sourceReplyId'=>$source,'snapshot'=>$state['snapshot'],
            'ownerActor'=>['id'=>(int)$state['owner']['id'],'level'=>$state['owner']['level'],'banned'=>$state['owner']['banned']],'privateTranscript'=>$transcript,
            'claim'=>['botId'=>(int)$state['bot']['id'],'configuration'=>$digest,'binding'=>$binding,'preparedAt'=>$now]])];
    });}catch(DomainException $error){return ['status'=>'needs_human','reason'=>'identity_state_or_configuration_changed','retryAllowed'=>false];}
    catch(Throwable $error){return ['status'=>'unknown','reason'=>'inspect_before_any_new_attempt','retryAllowed'=>false];}
}

function vynx_ticket_auto_complete($db,VynxTicketAutoPrepared $prepared,array $validatedAnswer,callable $reloadConfig,?int $now=null,?callable $validateBusiness=null):array
{
    $envelope=$prepared->forWorker();$now??=time();
    try{
        $keys=array_keys($validatedAnswer);sort($keys);
        if($keys!==['body','category','keepOpen','priority','requiresHuman']||!is_bool($validatedAnswer['requiresHuman'])||$validatedAnswer['keepOpen']!==true||!is_string($validatedAnswer['body'])
            ||!in_array($validatedAnswer['category'],['intake','sensitive','context_incomplete','security','outage','billing','operation','provisioning','technical','update'],true)
            ||!in_array($validatedAnswer['priority'],['normal','high'],true))throw new DomainException('Invalid trusted policy answer');
        $body=vynx_ticket_workflow_content($validatedAnswer['body']);
        $config=vynx_ticket_auto_reload($reloadConfig,$envelope['claim']['configuration']);
        if(!is_int($envelope['ticketId']??null)||$envelope['ticketId']<1||$envelope['ticketId']>2147483647
            ||$envelope['ticketId']<=$config['afterTicketId']||!is_int($envelope['sourceReplyId']??null)||$envelope['sourceReplyId']<=$config['afterReplyId']||$now<$envelope['claim']['preparedAt']||$now-$envelope['claim']['preparedAt']>300)throw new DomainException('Prepared turn expired');
    }catch(Throwable $error){return ['status'=>'cancelled','retryAllowed'=>false];}
    try{return $db->transaction(static function($db)use($config,$envelope,$body,$validatedAnswer,$reloadConfig,$now,$validateBusiness):array{
        $ticketId=$envelope['ticketId'];
        vynx_ticket_auto_reload($reloadConfig,$envelope['claim']['configuration']);
        vynx_ticket_auto_metadata($db);$state=vynx_ticket_auto_state($db,$ticketId);
        $source=$envelope['sourceReplyId'];
        $job=vynx_ticket_workflow_row($db,'SELECT source_reply_id,ticket_id,visit_hash,duty_revision,status FROM vynx_support_ai_jobs WHERE source_reply_id=? FOR UPDATE',[$source]);
        if(!$job||$job['status']!=='pending'||(int)$job['ticket_id']!==$ticketId||(int)$job['duty_revision']!==$config['revision']
            ||!hash_equals($envelope['claim']['binding'],$job['visit_hash']))return ['status'=>'quarantined','retryAllowed'=>false];
        $eligible=!$state['humanHandled']&&(int)$state['latest']['id']===$source&&(int)$state['owner']['id']===$envelope['ownerActor']['id']
            &&$state['owner']['level']===$envelope['ownerActor']['level']
            &&(int)$state['bot']['id']===$envelope['claim']['botId']&&hash_equals($state['snapshot'],$envelope['snapshot'])
            &&hash_equals(vynx_ticket_auto_binding($state,$config),$job['visit_hash']);
        if(!$eligible){
            if(!$db->query_safe("UPDATE vynx_support_ai_jobs SET status='cancelled',updated_at=NOW() WHERE source_reply_id=? AND status='pending' AND visit_hash=?",[$source,$job['visit_hash']]))throw new RuntimeException('Cannot retire stale claim');
            return ['status'=>'cancelled','retryAllowed'=>false];
        }
        vynx_ticket_auto_reload($reloadConfig,$envelope['claim']['configuration']);
        if($validateBusiness!==null && $validateBusiness($db)!==null)throw new DomainException('Invalid business validation result');
        // No admin identity/grant: only this already revalidated registered bot reaches the shared write primitive.
        if($state['bot']['level']!=='ai_bot'||!empty($state['bot']['banned']))throw new DomainException('Bot identity changed');
        $saved=vynx_ticket_console_reply_persist_locked(new VynxTicketAutoPersistenceDatabase($db,$state['ticket']),$state['bot'],$state['ticket'],$body,true,true,'open');
        $humanCount=0;
        if($validatedAnswer['requiresHuman']){
            $humanCount=notification_create_for_admins(new VynxTicketAutoPersistenceDatabase($db,$state['ticket']),'ticket_message',($validatedAnswer['priority']==='high'?'Khẩn: ':'').'Ticket #'.$ticketId.' cần hỗ trợ trực tiếp',
                'Phân loại sự cố: '.$validatedAnswer['category'].'. Ticket vẫn đang mở.','ticket',$ticketId,(int)$state['bot']['id']);
            if(!is_int($humanCount)||$humanCount<1)throw new RuntimeException('Human escalation notification unavailable');
        }
        $reply=vynx_ticket_workflow_row($db,'SELECT id,ticket_id,user_id,is_admin,SHA2(CONVERT(message USING utf8mb4),256) AS message_sha256,CHARSET(message) AS message_charset FROM tbl_ticket_replies WHERE id=?',[$saved['reply_id']]);
        if(!$reply||(int)$reply['id']!==$saved['reply_id']||(int)$reply['ticket_id']!==$ticketId||(int)$reply['user_id']!==(int)$state['bot']['id']
            ||(int)$reply['is_admin']!==1||!hash_equals(hash('sha256',$body),vynx_ticket_workflow_digest($reply,'message_sha256','message_charset')))throw new RuntimeException('Saved bot reply unverified');
        if(!$db->query_safe("UPDATE vynx_support_ai_jobs SET status='done',updated_at=NOW() WHERE source_reply_id=? AND status='pending' AND visit_hash=?",[$source,$job['visit_hash']]))throw new RuntimeException('Cannot complete claim');
        $after=vynx_ticket_workflow_row($db,'SELECT id,user_id,channel,status FROM tbl_tickets WHERE id=?',[$ticketId]);
        $done=vynx_ticket_workflow_row($db,'SELECT source_reply_id,ticket_id,visit_hash,duty_revision,status FROM vynx_support_ai_jobs WHERE source_reply_id=? FOR UPDATE',[$source]);
        if(!$after||$after['status']!=='open'||$after['channel']!=='console'||(int)$after['user_id']!==(int)$state['owner']['id']||!$done||$done['status']!=='done')throw new RuntimeException('Final automatic ticket state unverified');
        vynx_ticket_auto_reload($reloadConfig,$envelope['claim']['configuration']);
        if($validateBusiness!==null && $validateBusiness($db)!==null)throw new DomainException('Invalid business validation result');
        return ['status'=>'committed','ticketId'=>$ticketId,'replyId'=>$saved['reply_id'],'ticketStatus'=>'open','humanNotificationCount'=>$humanCount];
    });}catch(DomainException $error){return ['status'=>'cancelled','retryAllowed'=>false];}
    catch(Throwable $error){return ['status'=>'unknown','reason'=>'inspect_ticket_before_any_new_attempt','retryAllowed'=>false];}
}
