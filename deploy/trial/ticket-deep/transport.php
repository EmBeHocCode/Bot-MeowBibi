<?php
declare(strict_types=1);
require_once __DIR__.'/provider.php';

// Uses unchanged support payload/quota/SSE primitives; one separate pseudonymous turn per source.
function vynx_ticket_deep_transport(string $prompt,array $envelope,array $config,callable $transport,callable $reserve):string
{
    $actor=$envelope['ownerActor'] ?? null;
    if (($config['mode'] ?? null)!=='support' || !is_array($actor)
        || !vynx_basjoo_trial_selected($actor,$config) || !is_int($envelope['ticketId'] ?? null) || $envelope['ticketId']<1
        || !is_int($envelope['sourceReplyId'] ?? null) || $envelope['sourceReplyId']<1
        || !is_string($config['identity_secret'] ?? null) || !preg_match('/^[a-f0-9]{64}$/D',$config['identity_secret'])
        || !preg_match('//u',$prompt) || mb_strlen($prompt,'UTF-8')>1000 || trim($prompt)==='') {
        throw new DomainException('Trusted ticket provider scope unavailable');
    }
    $facts=json_decode($prompt,true,8,JSON_THROW_ON_ERROR);
    if (!is_array($facts) || !hash_equals(vynx_ticket_deep_model_request($facts),$prompt)) {
        throw new DomainException('Canonical minimized prompt required');
    }
    $session='vynx-support-'.hash_hmac('sha256','vynx.ticket.deep.v1:'.$envelope['ticketId'].':'.$envelope['sourceReplyId'],$config['identity_secret']);
    $job=['message'=>$prompt,'session'=>$session,'basjoo_trial_actor'=>$actor];
    $payload=vynx_basjoo_trial_payload($job,$config);
    $payload['params']['temperature']=0.1;
    $payload['params']['address_style']='neutral';
    $payload['params']['single_attempt']=true;
    $payload['params']['response_profile']='ticket_diagnostic_v2';
    if ($reserve($config,$actor)!==true) throw new OverflowException('Existing support quota unavailable');
    $stream=$transport($payload,8);
    if (!is_string($stream)) throw new DomainException('Provider stream required');
    $body=vynx_basjoo_trial_parse($stream,$payload['session_id']);
    // The shared parser accepts scripted replies too; those are not AI-authored acceptance.
    $ai=false;
    foreach (preg_split('/\r?\n\r?\n/',$stream) as $block) {
        $event='';$lines=[];
        foreach (preg_split('/\r?\n/',$block) as $line) {
            if (str_starts_with($line,'event:')) $event=trim(substr($line,6));
            if (str_starts_with($line,'data:')) $lines[]=ltrim(substr($line,5));
        }
        if ($event==='done' && $lines) $ai=(json_decode(implode("\n",$lines),true,16,JSON_THROW_ON_ERROR)['mode'] ?? null)==='ai';
    }
    if (!$ai) throw new DomainException('Scripted provider reply is not generative evidence');
    return $body;
}
