<?php
declare(strict_types=1);
$root=realpath($argv[1]??(__DIR__.'/candidate'));
require $root.'/tests/test-all-fixture.php';
require $root.'/fixture-dependencies/admin_permissions.php';
require $root.'/fixture-dependencies/notifications.php';
require $root.'/backend/services/ticket_business_context.php';
$checks=0;$now=1796371200;
function check(bool $ok,string $label):void{global $checks;$checks++;if(!$ok)throw new RuntimeException('FAIL '.$checks.' '.$label);}
function config():array{return ['enabled'=>true,'revision'=>1,'scope'=>'all_new','afterTicketId'=>100,'afterReplyId'=>1000,'claimKey'=>str_repeat('synthetic-all-new-',3)];}
function answer():array{return ['body'=>'Synthetic grounded response.','requiresHuman'=>true,'keepOpen'=>true,'category'=>'technical','priority'=>'normal'];}
function orderSelection():array{return ['kind'=>'order','product'=>'unknown','reference'=>str_repeat('a',32)];}
function serviceSelection(string $kind='vps'):array{return ['kind'=>'service','product'=>$kind,'reference'=>'42'];}
final class ContextFake
{
    public AllTicketFakeDatabase $base;
    public array $orders=[],$items=[],$services=[],$businessTrace=[];
    public bool $badEngine=false,$failSql=false,$foreignProjection=false;
    public $onLookup=null;
    public int $lookups=0;
    public function __construct(){
        $this->base=new AllTicketFakeDatabase();
        $this->orders[str_repeat('a',32)]=['id'=>80,'user_id'=>9,'order_status'=>'pending','payment_status'=>'paid','fulfillment_status'=>'not_started','revision'=>1];
        $this->items[80]=[['id'=>1,'product_kind'=>'vps','sales_mode'=>'project']];
        foreach(['vps','hosting'] as $kind)$this->services[$kind][42]=['id'=>42,'user_id'=>9,'status'=>'active','provider'=>'demo','end_date'=>1796372200];
    }
    public function transaction(callable $fn){return $this->base->transaction(fn()=>$fn($this));}
    private function inspect(string $sql,array $params):string{
        check($this->base->active,'context runs inside transaction');
        check(str_starts_with($sql,'SET STATEMENT max_statement_time=2 FOR '),'every context SELECT budgeted');
        check(!str_contains($sql,'SELECT *')&&!preg_match('/password|email|ip_address|target_json|receipt|amount|total|username/i',$sql),'no private columns or money in context SELECT');
        $this->businessTrace[]=[$sql,$params];
        if($this->failSql)throw new RuntimeException('Synthetic SQL unavailable');
        return substr($sql,strlen('SET STATEMENT max_statement_time=2 FOR '));
    }
    public function get_row_safe(string $sql,array $params=[]){
        if(str_contains($sql,'FROM commerce_orders')||str_contains($sql,'FROM tbl_cloudvps')||str_contains($sql,'FROM purchased_hosting')){
            $q=$this->inspect($sql,$params);$this->lookups++;
            if($this->onLookup)($this->onLookup)($this,$this->lookups);
            if(str_contains($q,'FROM commerce_orders'))$row=$this->orders[$params[0]]??false;
            else $row=$this->services[str_contains($q,'tbl_cloudvps')?'vps':'hosting'][$params[0]]??false;
            check(str_contains($q,'AND user_id=? LIMIT 1 FOR UPDATE'),'owner condition + unique identifier + row lock in SQL');
            if($row&&(int)$row['user_id']!==$params[1]&&!$this->foreignProjection)return false;
            return $row;
        }
        return $this->base->get_row_safe($sql,$params);
    }
    public function get_list_safe(string $sql,array $params=[]):array{
        if(str_contains($sql,'TABLE_NAME IN (?')){
            $this->inspect($sql,$params);
            return array_map(fn($table)=>['TABLE_NAME'=>$table,'ENGINE'=>$this->badEngine?'MyISAM':'InnoDB'],$params);
        }
        if(str_contains($sql,'FROM commerce_order_items')){
            $q=$this->inspect($sql,$params);
            check(str_contains($q,'LIMIT 21 FOR UPDATE')&&str_contains($q,'JSON_UNQUOTE(JSON_EXTRACT(snapshot_json'),'bounded SQL-side mode extraction');
            return $this->items[$params[0]]??[];
        }
        return $this->base->get_list_safe($sql,$params);
    }
    public function query_safe($sql,$params=[]){return $this->base->query_safe($sql,$params);}
    public function insert_safe($table,$data){return $this->base->insert_safe($table,$data);}
    public function update_safe($table,$data,$where,$params=[]){return $this->base->update_safe($table,$data,$where,$params);}
    public function get_id_insert(){return $this->base->get_id_insert();}
}
function claim(ContextFake $db):VynxTicketAutoPrepared{global $now;$result=vynx_ticket_auto_prepare($db,'config',101,$now);check($result['status']==='claimed','claim setup');return $result['prepared'];}
function context(ContextFake $db,VynxTicketAutoPrepared $p,?array $s=null):array{global $now;return vynx_ticket_read_context($db,$p,$s??orderSelection(),'config',$now+1);}
function assertNoWrite(ContextFake $db,int $before):void{check(count($db->base->replies)===$before&&$db->base->notes===[],'no reply or notifications on rejection');}

$db=new ContextFake();$p=claim($db);$c=context($db,$p);
check($c['status']==='verified'&&$c['product']==='vps'&&$c['payment']==='paid'&&$c['fulfillment']==='pending'&&$c['demo']===true&&$c['complete'],'owned order normalized');
$keys=array_keys($c);sort($keys);check($keys===['complete','demo','fulfillment','observedAt','payment','product','service','status','version'],'closed coarse context contract');
check(!str_contains(json_encode($c),str_repeat('a',32))&&!str_contains(json_encode($c),'80'),'no raw references in returned data');
$cb=vynx_ticket_context_commit_guard($p,orderSelection(),$c,fn()=>$now+2);
$before=count($db->base->replies);$out=vynx_ticket_auto_complete($db,$p,answer(),'config',$now+2,$cb);
check($out['status']==='committed'&&$db->lookups===3,'context checked once at read, before write, before commit');
check(count($db->base->replies)===$before+1&&$db->base->jobs[1001]['status']==='done'&&$db->base->tickets[101]['status']==='open','one bot reply+job atomic and OPEN');
foreach(['paid','unpaid','partial','unexpected'] as $state){$db=new ContextFake();$db->orders[str_repeat('a',32)]['payment_status']=$state;$p=claim($db);$c=context($db,$p);check($c['payment']===($state==='unexpected'?'unknown':$state),'stored payment mapping only');if($state==='unexpected')check(!$c['complete'],'unknown is not zero/paid');}
foreach(['not_started'=>'pending','processing'=>'processing','completed'=>'completed','review'=>'review','refunded'=>'refunded','failed'=>'unknown'] as $raw=>$mapped){$db=new ContextFake();$db->orders[str_repeat('a',32)]['fulfillment_status']=$raw;$c=context($db,claim($db));check($c['fulfillment']===$mapped,'fulfillment exact-source mapping');}
foreach(['project'=>true,'provider'=>false] as $mode=>$demo){$db=new ContextFake();$db->items[80][0]['sales_mode']=$mode;$c=context($db,claim($db));check($c['demo']===$demo&&$c['status']==='verified','mode source verified not guessed');}
foreach(['vps','hosting'] as $kind){
    foreach(['active','pending','suspended','expired','deleted','running'] as $state){$db=new ContextFake();$db->services[$kind][42]['status']=$state;$c=context($db,claim($db),serviceSelection($kind));check($c['service']===(in_array($state,['active','pending','suspended','expired'],true)?$state:'unknown'),'recorded service state not remote telemetry');check($c['payment']==='unknown'&&$c['fulfillment']==='unknown','service does not invent payment or order linkage');}
    $db=new ContextFake();$db->services[$kind][42]['end_date']=$now;$c=context($db,claim($db),serviceSelection($kind));check($c['service']==='expired','expiry boundary');
}
$missing=[];
foreach(['missing','foreign'] as $reason){$db=new ContextFake();if($reason==='missing')$db->orders=[];else $db->orders[str_repeat('a',32)]['user_id']=10;$c=context($db,claim($db));$missing[]=$c;check($c['status']==='not_found','missing/foreign uniform');}
check($missing[0]===$missing[1],'identical nonexistence response no owner oracle');
foreach(['vps','hosting'] as $kind){$db=new ContextFake();$db->services[$kind][42]['user_id']=10;$c=context($db,claim($db),serviceSelection($kind));check($c['status']==='not_found','foreign service never returned');}
$db=new ContextFake();$db->orders[str_repeat('a',32)]['user_id']=10;$db->foreignProjection=true;check(context($db,claim($db))['status']==='unavailable','defense against incorrect owner projection');
foreach(['badEngine','failSql'] as $flag){$db=new ContextFake();$p=claim($db);$db->$flag=true;check(context($db,$p)['status']==='unavailable','database/schema error no partial/zero fallback');}
foreach(['legacy',null,'unexpected'] as $mode){$db=new ContextFake();$db->items[80][0]['sales_mode']=$mode;check(context($db,claim($db))['status']==='unavailable','unsupported origin not implied live');}
foreach([[],array_fill(0,21,['id'=>1,'product_kind'=>'vps','sales_mode'=>'project'])] as $items){$db=new ContextFake();$db->items[80]=$items;check(context($db,claim($db))['status']==='unavailable','bounded empty or excessive items fail closed');}
$db=new ContextFake();$db->items[80][]=['id'=>2,'product_kind'=>'hosting','sales_mode'=>'project'];check(context($db,claim($db))['status']==='ambiguous','multiple products require clarification');
$db=new ContextFake();$db->items[80][]=['id'=>2,'product_kind'=>'vps','sales_mode'=>'provider'];check(context($db,claim($db))['status']==='ambiguous','mixed demo/live requires clarification');
$db=new ContextFake();$p=claim($db);check(context($db,$p,['kind'=>'order','product'=>'hosting','reference'=>str_repeat('a',32)])['status']==='not_found','wrong product no cross-category inference');
foreach(['42 OR 1=1','0042','-1','2147483648','42%00','https://example.invalid'] as $ref){$db=new ContextFake();$p=claim($db);$count=count($db->base->trace);check(context($db,$p,['kind'=>'service','product'=>'vps','reference'=>$ref])['status']==='unavailable'&&count($db->base->trace)===$count,'invalid selection no SQL');}
foreach([str_repeat('A',32),str_repeat('a',10),str_repeat('a',32)."'",null] as $ref){$db=new ContextFake();$p=claim($db);$count=count($db->base->trace);check(context($db,$p,['kind'=>'order','product'=>'unknown','reference'=>$ref])['status']==='unavailable'&&count($db->base->trace)===$count,'no partial reference or injection search');}
$db=new ContextFake();$p=claim($db);$off=config();$off['enabled']=false;$count=count($db->base->trace);check(vynx_ticket_read_context($db,$p,orderSelection(),fn()=>$off,$now+1)['status']==='unavailable'&&count($db->base->trace)===$count,'OFF revokes before SQL');
foreach(['role','owner','ban','human','body','job'] as $change){
    $db=new ContextFake();$p=claim($db);
    switch($change){case 'role':$db->base->users[9]['level']='admin';break;case 'owner':$db->base->tickets[101]['user_id']=10;break;case 'ban':$db->base->users[9]['banned']=1;break;case 'human':$db->base->replies[1]=['id'=>1,'ticket_id'=>101,'user_id'=>1,'is_admin'=>1,'message'=>'human','created_at'=>'2026-12-04 00:00:00'];break;case 'body':$db->base->replies[1001]['message'].=' changed';break;case 'job':$db->base->jobs[1001]['status']='done';}
    check(context($db,$p)['status']==='unavailable'&&$db->businessTrace===[],'fresh ticket and job gates before business access');
}
foreach(['revision','payment','fulfillment','mode','service','expiry','deleted','foreign'] as $change){
    $db=new ContextFake();$p=claim($db);$s=in_array($change,['service','expiry'],true)?serviceSelection():orderSelection();$c=context($db,$p,$s);
    switch($change){case 'revision':$db->orders[str_repeat('a',32)]['revision']++;break;case 'payment':$db->orders[str_repeat('a',32)]['payment_status']='partial';break;case 'fulfillment':$db->orders[str_repeat('a',32)]['fulfillment_status']='review';break;case 'mode':$db->items[80][0]['sales_mode']='provider';break;case 'service':$db->services['vps'][42]['status']='suspended';break;case 'expiry':$db->services['vps'][42]['end_date']++;break;case 'deleted':$db->orders=[];break;case 'foreign':$db->orders[str_repeat('a',32)]['user_id']=10;}
    $before=count($db->base->replies);$out=vynx_ticket_auto_complete($db,$p,answer(),'config',$now+2,vynx_ticket_context_commit_guard($p,$s,$c,fn()=>$now+2));
    check($out['status']==='cancelled','business drift during AI latency denied');assertNoWrite($db,$before);
}
foreach([-1,121] as $age){$db=new ContextFake();$p=claim($db);$c=context($db,$p);$out=vynx_ticket_auto_complete($db,$p,answer(),'config',$now+2,vynx_ticket_context_commit_guard($p,orderSelection(),$c,fn()=>$c['observedAt']+$age));check($out['status']==='cancelled','future/stale observation denied');assertNoWrite($db,2);}
$db=new ContextFake();$p=claim($db);$c=context($db,$p);$db->onLookup=static function($db,$count){if($count===3)$db->orders[str_repeat('a',32)]['revision']++;};
$out=vynx_ticket_auto_complete($db,$p,answer(),'config',$now+2,vynx_ticket_context_commit_guard($p,orderSelection(),$c,fn()=>$now+2));
check($out['status']==='cancelled'&&$db->base->jobs[1001]['status']==='pending','late drift after insert rolls back reply+job+notification');assertNoWrite($db,2);
foreach([false,true,'ok',1] as $value){$db=new ContextFake();$p=claim($db);$out=vynx_ticket_auto_complete($db,$p,answer(),'config',$now+2,fn()=>$value);check($out['status']==='cancelled','nonvoid trusted guard not accepted');assertNoWrite($db,2);}
$db=new ContextFake();$p=claim($db);$calls=0;$guard=function($db)use(&$calls):void{check($db->base->active,'both guard invocations transactional');$calls++;};
$out=vynx_ticket_auto_complete($db,$p,answer(),'config',$now+2,$guard);check($out['status']==='committed'&&$calls===2,'optional source guard seam before insert and commit');
$db=new ContextFake();$p=claim($db);unset($db->base->users[1]);$a=answer();$a['requiresHuman']=false;
$out=vynx_ticket_auto_complete($db,$p,$a,'config',$now+2);
check($out['status']==='committed'&&$out['humanNotificationCount']===0&&count($db->base->notes)===1
    &&$db->base->notes[0]['user_id']===9&&$db->base->notes[0]['type']==='ticket_reply','normal autonomous reply retains customer bell but no admin escalation');
check($db->base->jobs[1001]['status']==='done'&&$db->base->tickets[101]['status']==='open','autonomous normal remains OPEN and one job done');
foreach([null,0,1,'true','false',[]] as $invalid){$db=new ContextFake();$p=claim($db);$a=answer();$a['requiresHuman']=$invalid;$out=vynx_ticket_auto_complete($db,$p,$a,'config',$now+2);check($out['status']==='cancelled','nonbool escalation flag denied');assertNoWrite($db,2);}
foreach(['not_found','ambiguous'] as $status){
    $db=new ContextFake();$p=claim($db);$saved=$db->orders;
    if($status==='not_found')$db->orders=[];else $db->items[80][]=['id'=>2,'product_kind'=>'hosting','sales_mode'=>'project'];
    $c=context($db,$p);check($c['status']===$status&&$c['version']!==str_repeat('0',64),'queried nonverified result has bound observation');
    $out=vynx_ticket_auto_complete($db,$p,answer(),'config',$now+2,vynx_ticket_context_commit_guard($p,orderSelection(),$c,fn()=>$now+2));
    check($out['status']==='committed','unchanged queried observation can support truthful missing/ambiguous response');
    $db=new ContextFake();$p=claim($db);$saved=$db->orders;
    if($status==='not_found')$db->orders=[];else $db->items[80][]=['id'=>2,'product_kind'=>'hosting','sales_mode'=>'project'];
    $c=context($db,$p);$db->orders=$saved;$db->items[80]=[['id'=>1,'product_kind'=>'vps','sales_mode'=>'project']];
    $out=vynx_ticket_auto_complete($db,$p,answer(),'config',$now+2,vynx_ticket_context_commit_guard($p,orderSelection(),$c,fn()=>$now+2));
    check($out['status']==='cancelled','missing/ambiguous state changed during model latency cancelled');assertNoWrite($db,2);
}
$db=new ContextFake();$db->orders[str_repeat('a',32)]['order_status']='cancelled';$c=context($db,claim($db));check(!$c['complete'],'cancelled order cannot be ordinary complete context');
echo json_encode(['status'=>'PASS','checks'=>$checks,'realDatabaseQueries'=>0,'modelCalls'=>0,'productionWrites'=>0],JSON_THROW_ON_ERROR),"\n";
