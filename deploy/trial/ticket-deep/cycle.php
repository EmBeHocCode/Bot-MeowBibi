<?php
declare(strict_types=1);
require_once __DIR__.'/orchestrator.php';

// The package supplies the derived, hash-pinned context/complete adapters; no app bootstrap here.
function vynx_ticket_deep_cycle($db,callable $reloadConfig,int $ticketId,callable $generate,bool $modelsEnabled=false,?int $now=null):array
{
    $reserved=vynx_ticket_auto_prepare($db,$reloadConfig,$ticketId,$now);
    if (($reserved['status'] ?? null)!=='claimed') return ['status'=>$reserved['status'] ?? 'unavailable','providerAttempts'=>0,'retryAllowed'=>false];
    $prepared=$reserved['prepared'] ?? null;
    if (!$prepared instanceof VynxTicketAutoPrepared) return ['status'=>'unknown','providerAttempts'=>0,'retryAllowed'=>false];
    $envelope=$prepared->forWorker();
    if (($envelope['ticketId'] ?? null)!==$ticketId || !is_array($envelope['privateTranscript'] ?? null) || !is_array($envelope['ownerActor'] ?? null)) {
        return ['status'=>'unknown','providerAttempts'=>0,'retryAllowed'=>false];
    }
    $observed=null;$selection=null;
    return vynx_ticket_deep_run($envelope['privateTranscript'],$envelope['ownerActor'],
        static function(array $hint)use($db,$prepared,$reloadConfig,$now,&$observed,&$selection):array{
            $selection=$hint;$observed=vynx_ticket_read_context($db,$prepared,$hint,$reloadConfig,$now);return $observed;
        },static fn(string $request)=>$generate($request,$envelope),
        static function(array $answer,?string $version)use($db,$prepared,$reloadConfig,$now,&$observed,&$selection):array{
            $guard=null;
            if ($version!==null) {
                if (!is_array($observed) || !is_array($selection) || !hash_equals($version,$observed['version'] ?? '')) {
                    return ['status'=>'cancelled','retryAllowed'=>false];
                }
                $guard=vynx_ticket_context_commit_guard($prepared,$selection,$observed,$now===null?null:static fn():int=>$now);
            }
            return vynx_ticket_auto_complete($db,$prepared,$answer,$reloadConfig,$now,$guard);
        },$modelsEnabled,$now);
}
