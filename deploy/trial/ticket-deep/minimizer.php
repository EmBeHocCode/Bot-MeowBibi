<?php
declare(strict_types=1);
require_once __DIR__.'/knowledge.php';

// Private references are for the trusted ownership adapter only, never for the model.
function vynx_ticket_deep_minimize(array $transcript): array
{
    if (!is_string($transcript['subject'] ?? null) || !preg_match('//u', $transcript['subject'])
        || mb_strlen($transcript['subject'],'UTF-8') > 255 || !is_array($transcript['messages'] ?? null)
        || count($transcript['messages']) < 1 || count($transcript['messages']) > 12) {
        throw new DomainException('Invalid private transcript');
    }
    $customers = [];
    $botTurns = 0;
    $referencePrompts = 0;
    $sensitive = vynx_ticket_triage_sensitive($transcript['subject']);
    $incomplete = ($transcript['subjectTruncated'] ?? false) === true || ($transcript['hasMore'] ?? false) === true;
    foreach ($transcript['messages'] as $turn) {
        if (!is_array($turn) || !in_array($turn['sender'] ?? null, ['customer','bot'], true)
            || !is_string($turn['message'] ?? null) || !preg_match('//u', $turn['message'])
            || mb_strlen($turn['message'],'UTF-8') > 2000
            || preg_match('/[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/', $turn['message'])) {
            throw new DomainException('Unexpected private transcript turn');
        }
        $incomplete = $incomplete || ($turn['truncated'] ?? false) === true;
        if ($turn['sender'] === 'customer') {
            $customers[] = $turn['message'];
            $sensitive = $sensitive || vynx_ticket_triage_sensitive($turn['message']);
        } else {
            $botTurns++;
            if (vynx_ticket_deep_is_reference_prompt($turn['message'])) {
                $referencePrompts++;
            }
        }
    }
    if (!$customers || end($transcript['messages'])['sender'] !== 'customer') {
        throw new DomainException('Current customer turn required');
    }
    $latest = vynx_ticket_triage_normalize(end($customers));
    $text = vynx_ticket_triage_normalize($transcript['subject'].' '.implode(' ', $customers));
    $vps=preg_match('/\bvps\b/', $text)===1;$hosting=preg_match('/\bhosting\b/', $text)===1;
    $product=$vps!==$hosting?($vps?'vps':'hosting'):'unknown';
    $security = preg_match('/\b(hack|xam nhap|lo du lieu|ro ri|mat du lieu|ransomware|malware|trai phep|bi chiem|data loss|data leak|compromised|mat khau|password|otp|2fa)\b/', $latest) === 1;
    $operation = preg_match('/\b(cai lai|khoi dong lai|restart|reboot|reinstall|format|reset|shutdown|rm -rf|xoa|hoan tien|refund)\b/', $latest) === 1;
    $outage = preg_match('/\b(sap|mat ket noi|khong truy cap|offline|downtime|connection refused|502|503|504)\b/', $latest) === 1;
    $delivery = preg_match('/\b(chua nhan|chua duoc cap|chua cap|cho cap|not received|not provisioned|provision|thanh toan|tra tien|paid|payment)\b/', $text) === 1;
    $ack = preg_match('/^(?:ok|cam on(?: ban)?|thanks|thank you|da on|on roi|da duoc)[.!? ]*$/D', $latest) === 1;
    $intent = $sensitive ? 'sensitive' : ($incomplete ? 'incomplete' : ($ack ? 'ack' : ($security ? 'security' : ($operation ? 'operation' : ($outage ? 'outage' : ($delivery ? 'delivery' : 'technical'))))));
    $references=[];
    foreach (array_reverse(array_merge([$transcript['subject']],$customers)) as $source) {
        preg_match_all('~(?:^|\s)(https?://[^\s<>]+)~u',$source,$urls);
        foreach ($urls[1] as $url) {
            // Parse only; never fetch. Require the full exact origin/path and no query or fragment.
            $parts=parse_url($url);
            if (is_array($parts) && ($parts['scheme'] ?? null)==='https' && ($parts['host'] ?? null)==='vynxcloud.me'
                && !array_diff(array_keys($parts),['scheme','host','path'])
                && preg_match('~^/customer/orders/([a-f0-9]{32})$~D',$parts['path'] ?? '',$urlId)
                && $url==='https://vynxcloud.me/customer/orders/'.$urlId[1]) {
                $references['order:'.$urlId[1]]=['kind'=>'order','reference'=>$urlId[1],'product'=>$product];
            }
        }
        $source=vynx_ticket_triage_normalize($source);
        preg_match_all('/\b(?:ma don(?: hang)?|don hang|order|don)\s*[:#-]?\s*([a-f0-9]{32})(?![a-z0-9_-])/', $source, $orders);
        foreach ($orders[1] as $reference) $references['order:'.$reference]=['kind'=>'order','reference'=>$reference,'product'=>$product];
        preg_match_all('/\b(?:ma dich vu|dich vu|service|vps|hosting)\s*[:#-]?\s*([1-9][0-9]{0,9})(?![a-z0-9_-])/', $source, $services);
        foreach ($services[1] as $reference) {
            if ($product!=='unknown' && (float)$reference<=2147483647) $references['service:'.$reference]=['kind'=>'service','reference'=>$reference,'product'=>$product];
        }
        if (preg_match('/^#?([a-f0-9]{32})[.!?]?$/D',$source,$bare)) $references['order:'.$bare[1]]=['kind'=>'order','reference'=>$bare[1],'product'=>$product];
        if ($references) break;
    }
    // Hints are never authority: even a well-formed ID still needs an owner-filtered DB lookup.
    $selection=count($references)===1?array_values($references)[0]:['kind'=>'none','reference'=>null,'product'=>$product];
    preg_match_all('/\b(?:loi|error)\s*(401|403|404|500|502|503|504)\b/', $text, $codes);
    return ['intent'=>$intent,'selection'=>$selection,'ambiguousReference'=>count($references) > 1,
        'facts'=>['product'=>$product,'errorCodes'=>array_values(array_unique($codes[1])),
            'referencePromptCount'=>$referencePrompts,
            'symptom'=>preg_match('/\b(trang trang|blank page|white screen)\b/', $text) ? 'blank_page' : 'unspecified',
            'timeProvided'=>preg_match('/\b(?:[0-2]?\d:[0-5]\d|tu luc|bat dau luc|since|started at)\b/', $text) === 1,
            'repeatUnresolved'=>$botTurns >= 2 && preg_match('/\b(van|chua|still|again|tiep tuc)\b/', $latest) === 1],
        'question'=>$selection['reference'] === null ? 'reference' : 'none'];
}
