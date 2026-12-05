<?php
declare(strict_types=1);

function vynx_ticket_deep_context(array $value, int $now): array
{
    $keys = array_keys($value);
    sort($keys);
    if ($keys !== ['complete','demo','fulfillment','observedAt','payment','product','service','status','version']
        || !in_array($value['status'], ['verified','not_found','ambiguous','unavailable'], true)
        || !in_array($value['product'], ['vps','hosting','unknown'], true)
        || !in_array($value['payment'], ['paid','unpaid','partial','unknown'], true)
        || !in_array($value['fulfillment'], ['pending','processing','completed','review','refunded','unknown'], true)
        || !in_array($value['service'], ['active','pending','suspended','expired','none','unknown'], true)
        || !is_bool($value['demo']) || !is_bool($value['complete'])
        || !is_int($value['observedAt']) || $value['observedAt'] > $now + 5 || $value['observedAt'] < $now - 60
        || !is_string($value['version']) || !preg_match('/^[a-f0-9]{64}$/D', $value['version'])) {
        throw new DomainException('Unverified closed business context');
    }
    if ($value['status'] !== 'verified' && ($value['product'] !== 'unknown' || $value['payment'] !== 'unknown'
        || $value['fulfillment'] !== 'unknown' || $value['service'] !== 'unknown' || $value['demo'] || $value['complete'])) {
        throw new DomainException('Unavailable context must not disclose entity state');
    }
    if ($value['status'] === 'verified' && (!$value['complete'] || $value['product'] === 'unknown')) {
        throw new DomainException('Incomplete context cannot establish business facts');
    }
    return $value;
}

function vynx_ticket_deep_unavailable(int $now): array
{
    return ['status'=>'unavailable','product'=>'unknown','payment'=>'unknown','fulfillment'=>'unknown',
        'service'=>'unknown','demo'=>false,'observedAt'=>$now,'complete'=>false,'version'=>str_repeat('0',64)];
}
