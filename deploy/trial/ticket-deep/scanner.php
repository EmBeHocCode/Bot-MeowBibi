<?php
declare(strict_types=1);

function vynx_ticket_all_number($value):int
{
    if((!is_int($value)&&!is_string($value))||!preg_match('/^(?:0|[1-9][0-9]{0,9})$/D',(string)$value)
        ||(float)$value>2147483647)throw new DomainException('Invalid bounded ticket ID');
    return (int)$value;
}
function vynx_ticket_all_scan($db,array $config,int $cursor,callable $cycle,callable $remaining):array
{
    if(($config['enabled']??false)!==true)return ['status'=>'disabled','cursor'=>$cursor,'examined'=>0,'committed'=>0];
    $after=vynx_ticket_all_number($config['afterTicketId']??null);
    if(($config['scope']??null)!=='all_new'||$cursor<$after)throw new DomainException('Invalid activation cursor');
    $index=vynx_ticket_workflow_rows($db,"SELECT COLUMN_NAME,SEQ_IN_INDEX FROM information_schema.STATISTICS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='tbl_tickets' AND INDEX_NAME='PRIMARY' ORDER BY SEQ_IN_INDEX");
    if(count($index)!==1||$index[0]['COLUMN_NAME']!=='id'||(int)$index[0]['SEQ_IN_INDEX']!==1)throw new DomainException('Ticket primary-key range required');
    $row=vynx_ticket_workflow_row($db,'SELECT COALESCE(MAX(id),0) AS maximum FROM tbl_tickets');
    $maximum=vynx_ticket_all_number($row['maximum']??null);
    $summary=['status'=>'idle','cursor'=>$cursor,'examined'=>0,'committed'=>0,'humanOwned'=>0,'deferred'=>0,'uncertain'=>0,'modelCalls'=>0];
    if($maximum<=$after){$summary['cursor']=$after;return $summary;}
    $start=$cursor>=$maximum?$after:$cursor;
    $end=min($maximum,$start+200);
    $rows=vynx_ticket_workflow_rows($db,"SELECT id FROM tbl_tickets WHERE id>? AND id<=? AND channel='console' AND status='open' ORDER BY id LIMIT 10",[$start,$end]);
    if(count($rows)>10)throw new DomainException('Candidate page overflow');
    $last=$start;
    foreach($rows as $row){$id=vynx_ticket_all_number($row['id']??null);if($id<=$last||$id>$end)throw new DomainException('Invalid candidate ordering');$last=$id;}
    $processed=0;
    foreach($rows as $row){
        if($processed>=3||$remaining()<10)break;
        $id=(int)$row['id'];$result=$cycle($id);
        if(!is_array($result)||!in_array($result['status']??null,['committed','cancelled','disabled','skip','already_handled','quarantined','needs_human','unknown','unavailable','skipped'],true))throw new DomainException('Invalid cycle outcome');
        $summary['cursor']=$id;$summary['examined']++;$processed++;
        if($result['status']==='committed')$summary['committed']++;
        elseif($result['status']==='needs_human')$summary['humanOwned']++;
        elseif(in_array($result['status'],['unknown','quarantined','unavailable'],true))$summary['uncertain']++;
        else $summary['deferred']++;
        if($result['status']==='disabled')break;
    }
    if($processed===count($rows)&&count($rows)<10)$summary['cursor']=$end;
    if($summary['examined']>0)$summary['status']='completed_cycle';
    return $summary;
}
