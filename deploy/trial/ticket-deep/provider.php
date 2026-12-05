<?php
declare(strict_types=1);

function vynx_ticket_deep_provider_request(array $facts): string
{
    $keys = array_keys($facts); sort($keys);
    if ($keys !== ['errorCodes','fulfillment','intent','payment','product','question','service','symptom']
        || !in_array($facts['intent'], ['delivery','technical'], true)
        || !in_array($facts['product'], ['vps','hosting','unknown'], true)
        || !in_array($facts['payment'], ['paid','unpaid','partial','unknown'], true)
        || !in_array($facts['fulfillment'], ['pending','processing','completed','review','refunded','unknown'], true)
        || !in_array($facts['service'], ['active','pending','suspended','expired','none','unknown'], true)
        || !in_array($facts['symptom'], ['blank_page','unspecified'], true)
        || !in_array($facts['question'], ['reference','symptom','time','error','none'], true)
        || !is_array($facts['errorCodes']) || count($facts['errorCodes']) > 7
        || array_filter($facts['errorCodes'], static fn($code)=>!in_array($code,['401','403','404','500','502','503','504'],true))) {
        throw new DomainException('Closed model facts required');
    }
    $projected=array_intersect_key($facts,array_flip(['intent','product','question','errorCodes','symptom']));
    return vynx_ticket_deep_model_request($projected);
}

function vynx_ticket_deep_model_request(array $facts): string
{
    $keys=array_keys($facts);sort($keys);
    if ($keys!==['errorCodes','intent','product','question','symptom']
        || !in_array($facts['intent'],['delivery','technical'],true)
        || !in_array($facts['product'],['vps','hosting','unknown'],true)
        || !in_array($facts['question'],['reference','symptom','time','error','none'],true)
        || !in_array($facts['symptom'],['blank_page','unspecified'],true)
        || !is_array($facts['errorCodes']) || !array_is_list($facts['errorCodes']) || count($facts['errorCodes'])>7
        || array_filter($facts['errorCodes'],static fn($code)=>!in_array($code,['401','403','404','500','502','503','504'],true))) {
        throw new DomainException('Closed minimized model facts required');
    }
    $request=json_encode($facts, JSON_THROW_ON_ERROR | JSON_UNESCAPED_UNICODE);
    if (mb_strlen($request,'UTF-8')>1000) throw new DomainException('Existing provider message budget exceeded');
    return $request;
}

function vynx_ticket_deep_provider_parse(string $text, array $allowedKnowledge, string $question): array
{
    if (strlen($text) > 2048 || !preg_match('//u', $text)) throw new DomainException('Bounded model result required');
    $value = json_decode($text, true, 8, JSON_THROW_ON_ERROR);
    if (!is_array($value)) throw new DomainException('Closed model plan required');
    $keys = array_keys($value); sort($keys);
    if ($keys !== ['action','body','knowledgeIds','question'] || !in_array($value['action'], ['clarify','advise','escalate'], true)
        || !is_array($value['knowledgeIds']) || !array_is_list($value['knowledgeIds']) || count($value['knowledgeIds']) > 2
        || count(array_unique($value['knowledgeIds'], SORT_REGULAR)) !== count($value['knowledgeIds'])
        || array_filter($value['knowledgeIds'], static fn($id)=>!is_string($id) || !in_array($id,$allowedKnowledge,true))
        || $value['question'] !== $question || !is_string($value['body'])
        || substr_count($value['body'],'?')!==($question==='none'?0:1)
        || !vynx_ticket_deep_model_body($value['body'], $value['knowledgeIds'])) {
        throw new DomainException('Unapproved model suggestion');
    }
    return $value;
}

function vynx_ticket_deep_model_body(string $body, array $knowledge): bool
{
    if (strlen($body) > 2600 || !preg_match('//u',$body) || mb_strlen(trim($body),'UTF-8') < 40
        || mb_strlen($body,'UTF-8') > 650 || !$knowledge
        || preg_match('/[\x00-\x08\x0b\x0c\x0e-\x1f\x7f\x{200b}-\x{200f}\x{202a}-\x{202e}\x{2066}-\x{2069}\x{fffd}]|[0-9<>`{}\[\]\\\\]|https?:|www\.|[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}/iu',$body)) return false;
    $flat=vynx_ticket_triage_normalize($body);
    if (preg_match('/\b(password|otp|token|secret|private key|api key|mat khau|admin|administrator|staff|quyen|role|cpu|ram|disk|ip|ssh|sudo|curl|wget|powershell|chmod|chown|systemctl|iptables|sql|reboot|restart|reinstall|reset|format|mkfs|delete|stop|shutdown|provisioned|fulfilled|payment|balance|billing|refund|provider|telemetry|completed|succeeded|healthy|online|offline|running|stopped|invoice|order)\b/',$flat)) return false;
    if (preg_match('/\b(ho ten|dia chi|so dien thoai|email|cmnd|cccd|ngay sinh|so tai khoan|bank account)\b/',$flat)) return false;
    if (preg_match('/\b(chung tu|sao ke|anh chuyen khoan|thong tin ngan hang|can cuoc|ho chieu|mo cong|cong mang|firewall|tuong lua|cai dat|cau hinh|clear cache|clear cookies)\b/',$flat)
        || preg_match('/(?<!\p{L})(?:tiền|số dư)(?!\p{L})/u',mb_strtolower($body,'UTF-8'))) return false;
    if (preg_match('/(?<!\p{L})(?:anh|chị|em|tôi|sếp|mày|tao|cưng)(?!\p{L})/u',mb_strtolower($body,'UTF-8'))) return false;
    if (preg_match('/(?<!\p{L})(?:tắt|dừng)(?!\p{L})/u',mb_strtolower($body,'UTF-8'))) return false;
    if (preg_match('/\b(xoa|khoi dong|cai lai|doi mat khau|thay doi|chinh sua|hoan tien|chuyen tien|thanh toan|tra tien|nap vi|da cap|dang cap|chua cap|da nhan tien|da xu ly|se xu ly|da sua|se sua|dang hoat dong|hoat dong binh thuong|da thanh cong|nguyen nhan la|chac chan|dam bao|definitely|certainly|resolved|refunded|fixed|paid|unpaid|active|suspended)\b/',$flat)) return false;
    if (preg_match('/\b(da|dang|chua|se|has been|is|will)\b.{0,45}\b(cap dich vu|cap vps|cap hosting|don hang|giao dich|ghi nhan tien|kiem tra may|kiem tra dich vu|sua loi|khoi phuc|cai dat|chuyen admin|thong bao nhan vien)\b/',$flat)) return false;
    if (preg_match('/\b(khac phuc|xu ly xong|sua xong|khoi phuc xong|da giai quyet|het loi|khong con loi|khong gap loi|khong bi loi|van hanh on dinh|van hanh binh thuong|hoat dong on dinh)\b/',$flat)) return false;
    if (preg_match('/\b(xuat phat tu|nguyen nhan den tu|loi nam o|loi la do|su co la do|khong phai he thong|khong phai dich vu)\b/',$flat)) return false;
    if (preg_match('/\b(he thong|dich vu|vps|hosting|may chu)\b.{0,45}\b(on dinh|binh thuong|an toan|sach loi|san sang su dung)\b/',$flat)) return false;
    if (preg_match('/\b(gia|vnd|usd|trieu|nghin|phut|gio|ngay|minutes|hours|days|deadline|sla)\b|[₫$€]/u',$flat)) return false;
    if (!in_array('error_observation',$knowledge,true)
        && preg_match('/\b(trinh duyet|trang trang|bo nho dem|cache|ung dung|ma loi)\b/',$flat)) return false;
    return substr_count($body,'?') <= 1;
}
