<?php
declare(strict_types=1);
require_once __DIR__.'/ticket_auto.php';

// This file is private worker code, not a web endpoint or a model-selected query tool.
function vynx_ticket_context_selection(array $input):array
{
    $keys=array_keys($input);sort($keys);
    if($keys!==['kind','product','reference'] || !in_array($input['kind'],['order','service','none'],true)
        || !in_array($input['product'],['vps','hosting','unknown'],true))throw new DomainException('Invalid private selection');
    $reference=$input['reference'];
    if($input['kind']==='none'){
        if($reference!==null)throw new DomainException('Unexpected reference');
    }elseif($input['kind']==='order'){
        if(!is_string($reference)||!preg_match('/^[a-f0-9]{32}$/D',$reference))throw new DomainException('Full canonical order reference required');
    }else{
        if(!in_array($input['product'],['vps','hosting'],true)||!is_string($reference)||!preg_match('/^[1-9][0-9]{0,9}$/D',$reference)||(int)$reference>2147483647)throw new DomainException('Canonical local service reference required');
    }
    return $input;
}

function vynx_ticket_context_empty(string $status,int $now):array
{
    return ['status'=>$status,'product'=>'unknown','payment'=>'unknown','fulfillment'=>'unknown','service'=>'unknown',
        'demo'=>false,'observedAt'=>$now,'complete'=>false,'version'=>str_repeat('0',64)];
}

function vynx_ticket_context_stamp(array $out,int $owner,array $selection,array $evidence):array
{
    $out['version']=hash('sha256',json_encode(['domain'=>'vynx.ticket.context.v1','owner'=>$owner,'selection'=>$selection,'evidence'=>$evidence,
        'normalized'=>[$out['status'],$out['product'],$out['payment'],$out['fulfillment'],$out['service'],$out['demo'],$out['complete']]],JSON_THROW_ON_ERROR));
    return $out;
}

function vynx_ticket_context_authorize($db,VynxTicketAutoPrepared $prepared,callable $reloadConfig,int $now):array
{
    $e=$prepared->forWorker();
    $config=vynx_ticket_auto_reload($reloadConfig,$e['claim']['configuration']);
    if($now<$e['claim']['preparedAt']||$now-$e['claim']['preparedAt']>300||$e['ticketId']<=$config['afterTicketId']||$e['sourceReplyId']<=$config['afterReplyId'])throw new DomainException('Stale prepared turn');
    vynx_ticket_auto_metadata($db);
    $state=vynx_ticket_auto_state($db,$e['ticketId']);
    $job=vynx_ticket_workflow_row($db,'SELECT source_reply_id,ticket_id,visit_hash,duty_revision,status FROM vynx_support_ai_jobs WHERE source_reply_id=? FOR UPDATE',[$e['sourceReplyId']]);
    if($state['humanHandled']||$state['snapshot']!==$e['snapshot']||(int)$state['latest']['id']!==$e['sourceReplyId']
        ||(int)$state['owner']['id']!==$e['ownerActor']['id']||$state['owner']['level']!==$e['ownerActor']['level']
        ||(int)$state['bot']['id']!==$e['claim']['botId']||!$job||$job['status']!=='pending'
        ||(int)$job['ticket_id']!==$e['ticketId']||(int)$job['duty_revision']!==$config['revision']
        ||!hash_equals($e['claim']['binding'],$job['visit_hash'])||!hash_equals(vynx_ticket_auto_binding($state,$config),$job['visit_hash']))throw new DomainException('Ticket authority changed');
    return $e;
}

function vynx_ticket_context_engine($db,array $tables):void
{
    $allowed=['commerce_orders','commerce_order_items','tbl_cloudvps','purchased_hosting'];
    foreach($tables as $table)if(!in_array($table,$allowed,true))throw new LogicException('Unknown context table');
    $placeholders=implode(',',array_fill(0,count($tables),'?'));
    $rows=vynx_ticket_workflow_rows($db,'SELECT TABLE_NAME,ENGINE FROM information_schema.TABLES WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME IN ('.$placeholders.')',$tables);
    $seen=[];
    foreach($rows as $row){$name=$row['TABLE_NAME']??null;if(!in_array($name,$tables,true)||isset($seen[$name])||strtoupper($row['ENGINE']??'')!=='INNODB')throw new DomainException('Context engines unavailable');$seen[$name]=true;}
    if(count($seen)!==count($tables))throw new DomainException('Context metadata incomplete');
}

function vynx_ticket_context_scalar($value,int $max=64):string
{
    if(!is_string($value)&&!is_int($value))throw new DomainException('Invalid context scalar');
    $value=(string)$value;
    if(strlen($value)>$max||!preg_match('/^[a-zA-Z0-9_-]*$/D',$value))throw new DomainException('Noncanonical context scalar');
    return $value;
}

function vynx_ticket_context_lookup($db,int $owner,array $selection,int $now):array
{
    if($owner<1)throw new DomainException('Owner required');
    $selection=vynx_ticket_context_selection($selection);
    if($selection['kind']==='none')return vynx_ticket_context_empty('not_found',$now);
    $out=vynx_ticket_context_empty('not_found',$now);$evidence=[];
    if($selection['kind']==='order'){
        vynx_ticket_context_engine($db,['commerce_orders','commerce_order_items']);
        $row=vynx_ticket_workflow_row($db,'SELECT id,user_id,order_status,payment_status,fulfillment_status,revision FROM commerce_orders WHERE public_id=? AND user_id=? LIMIT 1 FOR UPDATE',[$selection['reference'],$owner]);
        if(!$row)return vynx_ticket_context_stamp($out,$owner,$selection,[]);
        if((int)($row['user_id']??0)!==$owner||(int)($row['id']??0)<1)throw new DomainException('Context ownership invalid');
        foreach(['order_status','payment_status','fulfillment_status','revision'] as $key)$row[$key]=vynx_ticket_context_scalar($row[$key]??null);
        $items=vynx_ticket_workflow_rows($db,"SELECT id,product_kind,JSON_UNQUOTE(JSON_EXTRACT(snapshot_json,'$.sales_mode')) AS sales_mode FROM commerce_order_items WHERE order_id=? ORDER BY id LIMIT 21 FOR UPDATE",[(int)$row['id']]);
        if(!$items||count($items)>20)throw new DomainException('Order items unavailable or unbounded');
        $kinds=[];$modes=[];
        foreach($items as $item){
            if((int)($item['id']??0)<1||!in_array($item['product_kind']??null,['vps','hosting'],true)||!in_array($item['sales_mode']??null,['project','provider'],true))throw new DomainException('Unverified order mode');
            $kinds[$item['product_kind']]=true;$modes[$item['sales_mode']]=true;
        }
        if(count($kinds)!==1||count($modes)!==1)return vynx_ticket_context_stamp(vynx_ticket_context_empty('ambiguous',$now),$owner,$selection,[$row,$items]);
        $product=array_key_first($kinds);
        if($selection['product']!=='unknown'&&$selection['product']!==$product)return vynx_ticket_context_stamp($out,$owner,$selection,[]);
        $payment=in_array($row['payment_status'],['paid','unpaid','partial'],true)?$row['payment_status']:'unknown';
        $fulfillment=['not_started'=>'pending','processing'=>'processing','completed'=>'completed','review'=>'review','refunded'=>'refunded'][$row['fulfillment_status']]??'unknown';
        $orderKnown=in_array($row['order_status'],['pending','confirmed'],true);
        $out=array_replace($out,['status'=>'verified','product'=>$product,'payment'=>$payment,'fulfillment'=>$fulfillment,'demo'=>array_key_first($modes)==='project',
            'complete'=>$payment!=='unknown'&&$fulfillment!=='unknown'&&$orderKnown]);
        $evidence=[$row,$items];
    }else{
        $table=$selection['product']==='vps'?'tbl_cloudvps':'purchased_hosting';
        vynx_ticket_context_engine($db,[$table]);
        $row=vynx_ticket_workflow_row($db,'SELECT id,user_id,status,provider,end_date FROM '.$table.' WHERE id=? AND user_id=? LIMIT 1 FOR UPDATE',[(int)$selection['reference'],$owner]);
        if(!$row)return vynx_ticket_context_stamp($out,$owner,$selection,[]);
        if((int)($row['user_id']??0)!==$owner||(int)($row['id']??0)!==(int)$selection['reference'])throw new DomainException('Context ownership invalid');
        $status=vynx_ticket_context_scalar($row['status']??null);$provider=vynx_ticket_context_scalar($row['provider']??null);
        $end=vynx_ticket_context_scalar($row['end_date']??null,12);
        if(!in_array($provider,['live','demo'],true)||!preg_match('/^[1-9][0-9]{0,10}$/D',$end))throw new DomainException('Unverified service origin or expiry');
        $service=in_array($status,['active','pending','suspended','expired'],true)?$status:'unknown';
        if($service==='active'&&(int)$end<=$now)$service='expired';
        $out=array_replace($out,['status'=>'verified','product'=>$selection['product'],'service'=>$service,'demo'=>$provider==='demo','complete'=>$service!=='unknown']);
        $evidence=[$row];
    }
    return vynx_ticket_context_stamp($out,$owner,$selection,$evidence);
}

function vynx_ticket_read_context($db,VynxTicketAutoPrepared $prepared,array $selection,callable $reloadConfig,?int $now=null):array
{
    $now??=time();
    try{
        $selection=vynx_ticket_context_selection($selection);
        // Disabled/revoked configuration must not start any SQL work.
        vynx_ticket_auto_reload($reloadConfig,$prepared->forWorker()['claim']['configuration']);
        return $db->transaction(static function($db)use($prepared,$selection,$reloadConfig,$now):array{
            $e=vynx_ticket_context_authorize($db,$prepared,$reloadConfig,$now);
            $result=vynx_ticket_context_lookup($db,$e['ownerActor']['id'],$selection,$now);
            vynx_ticket_auto_reload($reloadConfig,$e['claim']['configuration']);
            return $result;
        });
    }catch(Throwable $error){return vynx_ticket_context_empty('unavailable',$now);}
}

function vynx_ticket_context_commit_guard(VynxTicketAutoPrepared $prepared,array $selection,array $context,?callable $clock=null):Closure
{
    $selection=vynx_ticket_context_selection($selection);$e=$prepared->forWorker();
    if(!in_array($context['status']??null,['verified','not_found','ambiguous'],true)||!is_int($context['observedAt']??null)||!is_string($context['version']??null)
        ||!preg_match('/^[a-f0-9]{64}$/D',$context['version'])||$context['version']===str_repeat('0',64))throw new DomainException('Verified context observation required');
    return static function($db)use($e,$selection,$context,$clock):void{
        $now=$clock===null?time():$clock();
        if(!is_int($now)||$now<$context['observedAt']||$now-$context['observedAt']>120)throw new DomainException('Business observation expired');
        // Called only by trusted complete() after owner/ticket/job revalidation, within its transaction.
        $fresh=vynx_ticket_context_lookup($db,$e['ownerActor']['id'],$selection,$now);
        if($fresh['status']!==$context['status']||!hash_equals($context['version'],$fresh['version']))throw new DomainException('Business facts changed');
    };
}
