<?php
declare(strict_types=1);
require_once __DIR__.'/minimizer.php';
require_once __DIR__.'/policy.php';
require_once __DIR__.'/provider.php';

function vynx_ticket_deep_identity_reply(array $identity,array $transcript):?string
{
    $turn=end($transcript['messages']);
    if (is_array($turn) && is_string($turn['message'] ?? null)
        && mb_strlen($turn['message'],'UTF-8')<=160 && !preg_match('/[\r\n<>"`\x27]/u',$turn['message'])) {
        $question=vynx_ticket_triage_normalize($turn['message']);
        if (preg_match('/^vai tro cua (toi|minh|em|anh|chi) la gi[.!? ]*$/D',$question,$match)) {
            $turn['message']='role cua '.$match[1].' la gi';
            return vynx_ticket_identity_reply($identity,['messages'=>[$turn]]);
        }
    }
    return vynx_ticket_identity_reply($identity,$transcript);
}

// All callbacks are trusted PHP dependencies; no callback or authority comes from the model.
function vynx_ticket_deep_run(array $privateTranscript, array $ownerActor, callable $readContext,
    callable $generate, callable $commit, bool $modelsEnabled=false, ?int $now=null): array
{
    $now=$now ?? time();$attempts=0;$source='scripted';$model=null;
    try {
        $identity=vynx_ticket_identity($ownerActor,'ticket',$privateTranscript['messages'] ?? []);
        if (($identity['valid'] ?? false)!==true) return ['status'=>'skipped','reason'=>'identity_unverified','providerAttempts'=>0];
        $minimized=vynx_ticket_deep_minimize($privateTranscript);
        $ownReply=vynx_ticket_deep_identity_reply($identity,$privateTranscript);
        $identityOnly=$ownReply!==null && !in_array($minimized['intent'],['sensitive','incomplete','security','outage','operation'],true);
        if ($identityOnly) $minimized['intent']='ack';
        $context=null;
        if (in_array($minimized['intent'],['delivery','technical','outage'],true)
            && !$minimized['ambiguousReference'] && $minimized['selection']['reference']!==null) {
            try {$context=vynx_ticket_deep_context($readContext($minimized['selection']),$now);}
            catch (Throwable $error) {$context=vynx_ticket_deep_unavailable($now);}
        }
        $plan=vynx_ticket_deep_plan($minimized,$context,$now);
        if ($identityOnly) {
            $plan['fallback']=$ownReply;$plan['modelEligible']=false;$plan['allowedKnowledge']=[];
        }
        $neutral=$identity['preference']!=='explicit' || ($identity['self']==='mình' && $identity['recipient']==='bạn');
        if ($modelsEnabled && $plan['modelEligible'] && $neutral) {
            $facts=['intent'=>$minimized['intent'],'product'=>$context['product'] ?? $minimized['facts']['product'],
                'payment'=>$context['payment'] ?? 'unknown','fulfillment'=>$context['fulfillment'] ?? 'unknown',
                'service'=>$context['service'] ?? 'unknown','question'=>$plan['question'],
                'errorCodes'=>$minimized['facts']['errorCodes'],'symptom'=>$minimized['facts']['symptom']];
            $request=vynx_ticket_deep_provider_request($facts);
            $attempts=1;
            try {
                $raw=$generate($request);
                if (!is_string($raw)) throw new DomainException('Provider text required');
                $model=vynx_ticket_deep_provider_parse($raw,$plan['allowedKnowledge'],$plan['question']);
                $source='ai_authored';
            } catch (Throwable $error) {
                $model=null;$plan['requiresHuman']=true;$plan['fallback'].=' Phần giải thích AI chưa đạt kiểm tra nên mình không sử dụng để trả lời.';
                $source='provider_unavailable_or_rejected';
            }
        }
        $answer=vynx_ticket_deep_render($plan,$model,$identity);
        $out=$commit($answer,$plan['contextVersion']);
        if (!is_array($out) || !in_array($out['status'] ?? null,['committed','cancelled','unknown','quarantined'],true)) {
            throw new DomainException('Verified commit outcome required');
        }
        if ($out['status']==='committed' && (($out['ticketStatus'] ?? null)!=='open'
            || !is_int($out['replyId'] ?? null) || $out['replyId']<1
            || ($answer['requiresHuman'] && (!is_int($out['humanNotificationCount'] ?? null) || $out['humanNotificationCount']<1)))) {
            throw new DomainException('Reply receipt or escalation not verified');
        }
        return ['status'=>$out['status']==='quarantined'?'unknown':$out['status'],'providerAttempts'=>$attempts,
            'replySource'=>$source,'requiresHuman'=>$answer['requiresHuman'],'retryAllowed'=>false];
    } catch (Throwable $error) {
        return ['status'=>'unknown','providerAttempts'=>$attempts,'retryAllowed'=>false];
    }
}
