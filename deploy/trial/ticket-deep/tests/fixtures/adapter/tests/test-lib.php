<?php
declare(strict_types=1);

final class AutoFakeDatabase
{
    public array $users=[7=>['id'=>7,'level'=>'ai_bot','banned'=>0,'username'=>'meow-ai','name'=>'Bot'],9=>['id'=>9,'level'=>'user','banned'=>0,'username'=>'synthetic','name'=>'Customer'],1=>['id'=>1,'level'=>'admin','banned'=>0,'username'=>'admin','name'=>'Admin']];
    public array $ticket=['id'=>51,'user_id'=>9,'channel'=>'console','status'=>'open','subject'=>'Synthetic incident','created_at'=>'2026-12-04 00:00:00','updated_at'=>'2026-12-04 00:00:00'];
    public array $replies=[100=>['id'=>100,'ticket_id'=>51,'user_id'=>9,'is_admin'=>0,'message'=>'Synthetic safe diagnostic request','created_at'=>'2026-12-04 00:00:00']];
    public array $jobs=[],$notes=[],$trace=[];
    public bool $active=false,$badEngine=false,$badColumns=false,$badUnique=false,$badCharset=false,$failNotification=false,$failUpdate=false,$badReadback=false;
    public string $commitFailure='';
    public string $isolation='READ-COMMITTED';
    public bool $verifiedNoop=false,$badNoopProof=false;
    public int $botId=7,$insertId=100,$rate=0,$daily=0;
    public $onOwnerRead=null;

    public function transaction(callable $callback){
        if($this->active)throw new RuntimeException('Nested transaction');
        $saved=[$this->users,$this->ticket,$this->replies,$this->jobs,$this->notes,$this->insertId];
        $this->trace[]=['BEGIN'];$this->active=true;
        try{
            $result=$callback($this);
            if($this->commitFailure==='rollback')throw new RuntimeException('Synthetic commit uncertainty before commit');
            $this->trace[]=['COMMIT'];$this->active=false;
            if($this->commitFailure==='committed')throw new RuntimeException('Synthetic lost response after durable commit');
            return $result;
        }catch(Throwable $error){
            if($this->active){[$this->users,$this->ticket,$this->replies,$this->jobs,$this->notes,$this->insertId]=$saved;$this->trace[]=['ROLLBACK'];}
            $this->active=false;throw $error;
        }
    }
    private function read(string $sql,array $params):string{
        if(!$this->active)throw new RuntimeException('Read outside transaction');
        $this->trace[]=['READ',$sql,$params];
        return str_starts_with($sql,'SET STATEMENT max_statement_time=2 FOR ')?substr($sql,strlen('SET STATEMENT max_statement_time=2 FOR ')):$sql;
    }
    public function get_row_safe(string $sql,array $params=[]){
        $query=$this->read($sql,$params);
        if($query==='SELECT @@tx_isolation AS transaction_isolation')return ['transaction_isolation'=>$this->isolation];
        if(str_contains($query,'@@character_set_connection'))return ['connection_charset'=>$this->badCharset?'utf8':'utf8mb4','results_charset'=>'utf8mb4'];
        if(str_starts_with($query,'SELECT id,user_id FROM tbl_tickets'))return $this->ticket?:false;
        if(str_contains($query,'FROM vynx_ai_bot_accounts b JOIN users'))return $this->users[$this->botId]??false;
        if(str_contains($query,'FROM users WHERE id=? FOR UPDATE')){
            $owner=$this->users[$params[0]]??false;
            if($this->onOwnerRead){$call=$this->onOwnerRead;$this->onOwnerRead=null;$call($this);}
            return $owner;
        }
        if(str_starts_with($query,'SELECT id,user_id,LEFT(CONVERT(subject')){
            $ticket=$this->ticket;
            return array_merge($ticket,['subject'=>mb_substr($ticket['subject'],0,255,'UTF-8'),'subject_length'=>mb_strlen($ticket['subject'],'UTF-8'),'subject_sha256'=>hash('sha256',$ticket['subject']),'subject_charset'=>'utf8mb4']);
        }
        if(str_starts_with($query,'SELECT id,user_id,is_admin,SHA2(CONVERT(message')){
            $rows=array_filter($this->replies,fn($row)=>$row['ticket_id']===$params[0]);
            if(!$rows)return false;krsort($rows);$latest=reset($rows);
            return $latest+['message_sha256'=>hash('sha256',$latest['message']),'message_charset'=>'utf8mb4'];
        }
        if(str_starts_with($query,'SELECT EXISTS(')){
            $found=false;foreach($this->replies as $row)if($row['ticket_id']===$params[0]&&(int)$row['is_admin']===1&&($row['user_id']??0)!==$params[1])$found=true;
            return ['human_handled'=>$found?'1':'0'];
        }
        if(str_starts_with($query,'SELECT source_reply_id,'))return $this->jobs[$params[0]]??false;
        if(str_starts_with($query,'SELECT COUNT(*) AS total FROM vynx_support_ai_jobs'))return ['total'=>$params===[]?$this->rate:$this->daily];
        if(str_starts_with($query,'SELECT id,ticket_id,user_id,is_admin,SHA2(')){
            $row=$this->replies[$params[0]]??null;
            if(!$row)return false;
            return $row+['message_sha256'=>$this->badReadback?str_repeat('0',64):hash('sha256',$row['message']),'message_charset'=>'utf8mb4'];
        }
        if(str_starts_with($query,'SELECT id,user_id,channel,status'))return $this->ticket?:false;
        throw new RuntimeException('Unrecognized synthetic read SQL');
    }
    public function get_list_safe(string $sql,array $params=[]):array{
        $query=$this->read($sql,$params);
        if(str_contains($query,'FROM information_schema.TABLES')){
            $names=['users','vynx_ai_bot_accounts','tbl_tickets','tbl_ticket_replies','forum_notifications','vynx_support_ai_jobs'];
            return array_map(fn($name)=>['TABLE_NAME'=>$name,'ENGINE'=>$this->badEngine&&$name==='vynx_support_ai_jobs'?'MyISAM':'InnoDB'],$names);
        }
        if(str_contains($query,'FROM information_schema.COLUMNS')){
            $types=['source_reply_id'=>'bigint','ticket_id'=>'int','visit_hash'=>'char','duty_revision'=>'bigint','status'=>'varchar','created_at'=>'datetime','updated_at'=>'datetime'];$rows=[];
            foreach($types as $name=>$type)$rows[]=['COLUMN_NAME'=>$name,'DATA_TYPE'=>$type,'CHARACTER_MAXIMUM_LENGTH'=>$name==='visit_hash'?64:($name==='status'?12:null),'CHARACTER_SET_NAME'=>$name==='visit_hash'?'ascii':null,'IS_NULLABLE'=>'NO'];
            if($this->badColumns)array_pop($rows);return $rows;
        }
        if(str_contains($query,'FROM information_schema.STATISTICS'))return $this->badUnique?[]:[['INDEX_NAME'=>'PRIMARY','NON_UNIQUE'=>0,'SEQ_IN_INDEX'=>1,'COLUMN_NAME'=>'source_reply_id']];
        if(str_starts_with($query,'SELECT is_admin,user_id,LEFT(CONVERT(message')){
            $rows=array_filter($this->replies,fn($row)=>$row['ticket_id']===$params[0]&&$row['id']<=$params[1]&&((!$row['is_admin']&&$row['user_id']===$params[2])||($row['is_admin']&&$row['user_id']===$params[3])));krsort($rows);$rows=array_slice($rows,0,13);
            return array_map(fn($row)=>array_merge($row,['message'=>mb_substr($row['message'],0,2000,'UTF-8'),'original_length'=>mb_strlen($row['message'],'UTF-8'),'message_charset'=>'utf8mb4']),$rows);
        }
        if($query==="SELECT `id` FROM `users` WHERE `level` = ? AND `banned` = 0 ORDER BY `id` ASC")return array_values(array_map(fn($row)=>['id'=>$row['id']],array_filter($this->users,fn($row)=>$row['level']===$params[0]&&!$row['banned'])));
        throw new RuntimeException('Unrecognized synthetic list SQL');
    }
    public function query_safe(string $sql,array $params=[]){
        if(!$this->active)throw new RuntimeException('Write outside transaction');$this->trace[]=['WRITE',$sql,$params];
        if(str_starts_with($sql,'INSERT INTO vynx_support_ai_jobs')){
            if(isset($this->jobs[$params[0]]))throw new RuntimeException('Duplicate durable claim');
            $this->jobs[$params[0]]=['source_reply_id'=>$params[0],'ticket_id'=>$params[1],'visit_hash'=>$params[2],'duty_revision'=>$params[3],'status'=>'pending','created_at'=>'<database-NOW>','updated_at'=>'<database-NOW>'];return true;
        }
        if(str_starts_with($sql,'UPDATE vynx_support_ai_jobs SET status=')){
            [$id,$binding]=$params;
            if(($this->jobs[$id]['status']??'')!=='pending'||($this->jobs[$id]['visit_hash']??'')!==$binding)return false;
            $this->jobs[$id]['status']=str_contains($sql,"status='done'")?'done':'cancelled';$this->jobs[$id]['updated_at']='<database-NOW>';return true;
        }
        throw new RuntimeException('Unexpected synthetic write SQL');
    }
    public function insert_safe(string $table,array $data){
        if(!$this->active)throw new RuntimeException('Insert outside transaction');$this->trace[]=['INSERT',$table,$data];
        if($table==='tbl_ticket_replies'){$this->insertId++;$this->replies[$this->insertId]=['id'=>$this->insertId]+$data;return true;}
        if($table==='forum_notifications'){if($this->failNotification)throw new RuntimeException('Notification write failed');$this->notes[]=$data;return true;}
        throw new RuntimeException('Unexpected insert target');
    }
    public function update_safe(string $table,array $data,string $where,array $params=[]){
        if(!$this->active)throw new RuntimeException('Update outside transaction');$this->trace[]=['UPDATE',$table,$data,$where,$params];
        if($table!=='tbl_tickets')throw new RuntimeException('Unexpected update target');if($this->failUpdate)return false;
        if($this->verifiedNoop){$this->ticket=array_merge($this->ticket,$data);if($this->badNoopProof)$this->ticket['updated_at']='2000-01-01 00:00:00';return false;}
        $this->ticket=array_merge($this->ticket,$data);return true;
    }
    public function get_id_insert():int{return $this->insertId;}
}
