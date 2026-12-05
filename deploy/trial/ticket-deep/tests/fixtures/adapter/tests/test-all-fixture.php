<?php
declare(strict_types=1);
final class AllTicketFakeDatabase
{
    public array $users=[1=>['id'=>1,'level'=>'admin','banned'=>0,'username'=>'admin','name'=>'Admin'],7=>['id'=>7,'level'=>'ai_bot','banned'=>0],9=>['id'=>9,'level'=>'user','banned'=>0,'username'=>'customer9','name'=>'Customer'],10=>['id'=>10,'level'=>'staff','banned'=>0,'username'=>'customer10','name'=>'Staff']];
    public array $tickets=[],$replies=[],$jobs=[],$notes=[],$trace=[];
    public bool $active=false,$badEngine=false,$badColumns=false,$badUnique=false,$badCharset=false,$badCount=false,$failNotification=false,$failUpdate=false,$badReadback=false,$verifiedNoop=false,$badNoopProof=false;
    public string $isolation='READ-COMMITTED',$commitFailure='';
    public int $clock=1796371200,$lastId=1002;
    public $onOwnerRead=null;
    public function __construct(){
        $this->addTicket(101,9,1001);$this->addTicket(102,10,1002);
    }
    public function addTicket(int $id,int $owner,int $source):void{
        $this->tickets[$id]=['id'=>$id,'user_id'=>$owner,'channel'=>'console','status'=>'open','subject'=>'Synthetic incident '.$id,'created_at'=>'2026-12-04 00:00:00','updated_at'=>'2026-12-04 00:00:00'];
        $this->replies[$source]=['id'=>$source,'ticket_id'=>$id,'user_id'=>$owner,'is_admin'=>0,'message'=>'Synthetic incident turn '.$source,'created_at'=>'2026-12-04 00:00:00'];
        $this->lastId=max($this->lastId,$source);
    }
    public function seedJob(int $source,int $ticket,int $owner,string $status,int $age=3600):void{
        if(!isset($this->tickets[$ticket]))$this->addTicket($ticket,$owner,$source);
        $this->replies[$source]=['id'=>$source,'ticket_id'=>$ticket,'user_id'=>$owner,'is_admin'=>0,'message'=>'Synthetic budget attempt','created_at'=>'2026-12-04 00:00:00'];
        $this->jobs[$source]=['source_reply_id'=>$source,'ticket_id'=>$ticket,'visit_hash'=>str_repeat('a',64),'duty_revision'=>1,'status'=>$status,'created_epoch'=>$this->clock-$age];
        $this->lastId=max($this->lastId,$source);
    }
    public function transaction(callable $callback){
        if($this->active)throw new RuntimeException('Nested transaction');
        $saved=[$this->users,$this->tickets,$this->replies,$this->jobs,$this->notes,$this->lastId];$this->active=true;$this->trace[]=['BEGIN'];
        try{
            $result=$callback($this);if($this->commitFailure==='rollback')throw new RuntimeException('Commit uncertainty');
            $this->trace[]=['COMMIT'];$this->active=false;if($this->commitFailure==='committed')throw new RuntimeException('Lost committed response');return $result;
        }catch(Throwable $error){if($this->active){[$this->users,$this->tickets,$this->replies,$this->jobs,$this->notes,$this->lastId]=$saved;$this->trace[]=['ROLLBACK'];}$this->active=false;throw $error;}
    }
    private function read(string $sql,array $params):string{
        if(!$this->active)throw new RuntimeException('Read outside transaction');$this->trace[]=['READ',$sql,$params];
        if(!str_starts_with($sql,'SET STATEMENT max_statement_time=2 FOR '))throw new RuntimeException('Unbounded adapter read');
        return substr($sql,strlen('SET STATEMENT max_statement_time=2 FOR '));
    }
    public function get_row_safe(string $sql,array $params=[]){
        $sql=$this->read($sql,$params);
        if($sql==='SELECT @@tx_isolation AS transaction_isolation')return ['transaction_isolation'=>$this->isolation];
        if(str_contains($sql,'@@character_set_connection'))return ['connection_charset'=>$this->badCharset?'utf8':'utf8mb4','results_charset'=>'utf8mb4'];
        if(str_starts_with($sql,'SELECT id,user_id FROM tbl_tickets'))return $this->tickets[$params[0]]??false;
        if(str_contains($sql,'FROM users WHERE id=? FOR UPDATE')){
            $actor=$this->users[$params[0]]??false;if($this->onOwnerRead){$hook=$this->onOwnerRead;$this->onOwnerRead=null;$hook($this);}return $actor;
        }
        if(str_contains($sql,'FROM vynx_ai_bot_accounts'))return $this->users[7]??false;
        if(str_starts_with($sql,'SELECT id,user_id,LEFT(CONVERT(subject')){
            $row=$this->tickets[$params[0]]??null;if(!$row)return false;
            return array_merge($row,['subject'=>mb_substr($row['subject'],0,255,'UTF-8'),'subject_length'=>mb_strlen($row['subject'],'UTF-8'),'subject_sha256'=>hash('sha256',$row['subject']),'subject_charset'=>'utf8mb4']);
        }
        if(str_starts_with($sql,'SELECT id,user_id,is_admin,SHA2(CONVERT(message')){
            $rows=array_filter($this->replies,fn($row)=>$row['ticket_id']===$params[0]);if(!$rows)return false;krsort($rows);$row=reset($rows);
            return $row+['message_sha256'=>hash('sha256',$row['message']),'message_charset'=>'utf8mb4'];
        }
        if(str_starts_with($sql,'SELECT EXISTS(')){
            foreach($this->replies as $row)if($row['ticket_id']===$params[0]&&(int)$row['is_admin']===1&&($row['user_id']??0)!==$params[1])return ['human_handled'=>'1'];return ['human_handled'=>'0'];
        }
        if(str_starts_with($sql,'SELECT source_reply_id,'))return $this->jobs[$params[0]]??false;
        if(str_starts_with($sql,'SELECT COUNT(*) AS total FROM vynx_support_ai_jobs')){
            if($this->badCount)return ['total'=>null];$count=0;$minute=str_contains($sql,'INTERVAL 1 MINUTE');
            foreach($this->jobs as $job){
                $ticket=$this->tickets[$job['ticket_id']]??null;if(!$ticket||$ticket['channel']!=='console'||$job['created_epoch']<$this->clock-($minute?60:86400))continue;
                if(str_contains($sql,'r.user_id=?')){$source=$this->replies[$job['source_reply_id']]??null;if(!$source||$source['ticket_id']!==$job['ticket_id']||$source['is_admin']!==0||$source['user_id']!==$params[0])continue;}
                elseif(str_contains($sql,'j.ticket_id=?')&&$job['ticket_id']!==$params[0])continue;
                $count++;
            }return ['total'=>$count];
        }
        if(str_starts_with($sql,'SELECT id,ticket_id,user_id,is_admin,SHA2(')){
            $row=$this->replies[$params[0]]??null;return $row?$row+['message_sha256'=>$this->badReadback?str_repeat('0',64):hash('sha256',$row['message']),'message_charset'=>'utf8mb4']:false;
        }
        if(str_starts_with($sql,'SELECT id,user_id,channel,status'))return $this->tickets[$params[0]]??false;
        throw new RuntimeException('Unrecognized synthetic SQL');
    }
    public function get_list_safe(string $sql,array $params=[]):array{
        $sql=$this->read($sql,$params);
        if(str_contains($sql,'FROM information_schema.TABLES'))return array_map(fn($name)=>['TABLE_NAME'=>$name,'ENGINE'=>$this->badEngine&&$name==='vynx_support_ai_jobs'?'MyISAM':'InnoDB'],['users','vynx_ai_bot_accounts','tbl_tickets','tbl_ticket_replies','forum_notifications','vynx_support_ai_jobs']);
        if(str_contains($sql,'FROM information_schema.COLUMNS')){
            $types=['source_reply_id'=>'bigint','ticket_id'=>'int','visit_hash'=>'char','duty_revision'=>'bigint','status'=>'varchar','created_at'=>'datetime','updated_at'=>'datetime'];$rows=[];
            foreach($types as $name=>$type)$rows[]=['COLUMN_NAME'=>$name,'DATA_TYPE'=>$type,'CHARACTER_MAXIMUM_LENGTH'=>$name==='visit_hash'?64:($name==='status'?12:null),'CHARACTER_SET_NAME'=>$name==='visit_hash'?'ascii':null,'IS_NULLABLE'=>'NO'];
            if($this->badColumns)array_pop($rows);return $rows;
        }
        if(str_contains($sql,'FROM information_schema.STATISTICS'))return $this->badUnique?[]:[['INDEX_NAME'=>'PRIMARY','NON_UNIQUE'=>0,'SEQ_IN_INDEX'=>1,'COLUMN_NAME'=>'source_reply_id']];
        if(str_starts_with($sql,'SELECT is_admin,user_id,LEFT(CONVERT(message')){
            $rows=array_filter($this->replies,fn($row)=>$row['ticket_id']===$params[0]&&$row['id']<=$params[1]&&((!$row['is_admin']&&$row['user_id']===$params[2])||($row['is_admin']&&$row['user_id']===$params[3])));krsort($rows);
            return array_map(fn($row)=>['is_admin'=>$row['is_admin'],'user_id'=>$row['user_id'],'message'=>mb_substr($row['message'],0,2000,'UTF-8'),'original_length'=>mb_strlen($row['message'],'UTF-8'),'message_charset'=>'utf8mb4'],array_slice($rows,0,13));
        }
        if($sql==="SELECT `id` FROM `users` WHERE `level` = ? AND `banned` = 0 ORDER BY `id` ASC")return array_values(array_map(fn($row)=>['id'=>$row['id']],array_filter($this->users,fn($row)=>$row['level']===$params[0]&&!$row['banned'])));
        throw new RuntimeException('Unrecognized synthetic list SQL');
    }
    public function query_safe(string $sql,array $params=[]){
        if(!$this->active)throw new RuntimeException('Write outside transaction');$this->trace[]=['WRITE',$sql,$params];
        if(str_starts_with($sql,'INSERT INTO vynx_support_ai_jobs')){
            if(isset($this->jobs[$params[0]]))throw new RuntimeException('Duplicate claim');
            $this->jobs[$params[0]]=['source_reply_id'=>$params[0],'ticket_id'=>$params[1],'visit_hash'=>$params[2],'duty_revision'=>$params[3],'status'=>'pending','created_epoch'=>$this->clock];return true;
        }
        if(str_starts_with($sql,'UPDATE vynx_support_ai_jobs')){
            [$source,$binding]=$params;if(($this->jobs[$source]['status']??'')!=='pending'||($this->jobs[$source]['visit_hash']??'')!==$binding)return false;
            $this->jobs[$source]['status']=str_contains($sql,"status='done'")?'done':'cancelled';return true;
        }throw new RuntimeException('Unexpected synthetic write');
    }
    public function insert_safe(string $table,array $data){
        if(!$this->active)throw new RuntimeException('Insert outside transaction');$this->trace[]=['INSERT',$table,$data];
        if($table==='tbl_ticket_replies'){$this->lastId++;$this->replies[$this->lastId]=['id'=>$this->lastId]+$data;return true;}
        if($table==='forum_notifications'){if($this->failNotification)throw new RuntimeException('Notification unavailable');$this->notes[]=$data;return true;}
        throw new RuntimeException('Unexpected insert');
    }
    public function update_safe(string $table,array $data,string $where,array $params=[]){
        if(!$this->active||$table!=='tbl_tickets'||$where!=='id=?')throw new RuntimeException('Unexpected update');$this->trace[]=['UPDATE',$table,$data,$params];
        if($this->failUpdate)return false;if(!isset($this->tickets[$params[0]]))return false;
        $this->tickets[$params[0]]=array_merge($this->tickets[$params[0]],$data);
        if($this->badNoopProof)$this->tickets[$params[0]]['updated_at']='2000-01-01 00:00:00';
        return !$this->verifiedNoop;
    }
    public function get_id_insert():int{return $this->lastId;}
}
