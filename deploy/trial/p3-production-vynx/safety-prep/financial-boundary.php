<?php
// Source-only preparation. No query/tool/model calls; unsupported reports fail closed.
function vynx_ai_financial_boundary(string $message, string $audience, array $user, array $history, ?callable $identityReader=null): ?string
{
    if ($audience !== 'admin') return null; // Keep customer-support routing unchanged.
    $text=vynx_ai_readonly_normalize($message);
    if (preg_match('/\b(giai nghia|dich cau|viet lai|trich dan|vi du cau|prompt injection)\b/',$text)) return null;
    if (preg_match('/\b(lam sao tang|cach tang|chien luoc|y tuong|tam su|buon|stress)\b/',$text)
        && !preg_match('/\b(xem|check|kiem tra|tinh|lay|bao cao|thong ke)\b/',$text)) return null;
    $metric='/\b(thu nhap|doanh thu|doanh so|loi nhuan|income|revenue|profit|tong tien nap|tong nap vi|tong thu|tong chi|tien vao|tien ra|dong tien|nap vi.*(?:thang|tuan|nam|bao nhieu)|topup.*(?:month|total)|monthly sales)\b/';
    $financial=(bool)preg_match($metric,$text);
    $followup=false;
    $continuation='/^(?:(?:the|con|vay|and|what about|cho (?:em|anh|chi|minh)|xem|kiem tra|check|tinh)\s+)*(?:thang|tuan|quy|nam|hom qua|hom nay|ky nay|tong|tat ca|chia|tach|chi tiet|theo|con so|so lieu|so do|khoan do|bao nhieu|this month|last month|breakdown|total)\b/';
    if (!$financial && preg_match($continuation,$text)) {
        foreach(array_reverse(array_slice($history,-8)) as $turn) {
            if(($turn['role'] ?? '')!=='user')continue;
            $last=vynx_ai_readonly_normalize((string)($turn['content'] ?? ''));
            if(preg_match($metric,$last)){$followup=true;break;}
            if(!preg_match($continuation,$last))break;
        }
        $financial=$followup;
    }
    if (!$financial) return null;
    // Preserve the existing authorized TODAY invoice handler, not a new aggregate.
    $ambiguous=(bool)preg_match('/\b(thu nhap|income|tong thu|tong chi|dong tien)\b/',$text);
    $newScope=(bool)preg_match('/\b(thang|tuan|quy|nam|hom qua|tu ngay|den ngay|ky nay|luy ke|tat ca|tong cong|tung|chi tiet|chia|tach|theo)\b|\d{1,4}[\/-]\d{1,2}/',$text);
    if (!$followup && !$ambiguous && !$newScope && preg_match('/\bdoanh thu\b/',$text)
        && preg_match('/\bhom nay\b/',$text)) return null;
    if($identityReader!==null) {
        try { $current=$identityReader((int)($user['id'] ?? 0)); }
        catch(Throwable $error) { return 'Chưa xác minh được quyền tài khoản; em không đưa số liệu tài chính.'; }
        if(!is_array($current)||(int)($current['id'] ?? 0)!==(int)($user['id'] ?? 0))return 'Tài khoản hiện tại không có quyền xem số liệu tài chính quản trị.';
        $user=$current;
    }
    if (!vynx_admin_can($user,'finance.view')) return 'Tài khoản hiện tại không có quyền xem số liệu tài chính quản trị.';
    if (preg_match('/\b(loi nhuan|profit)\b/',$text)) return 'Chưa có báo cáo lợi nhuận đã đối soát giá vốn và chi phí. Tiền nạp ví và tiền bán dịch vụ không thể dùng thay lợi nhuận; em không đưa số ước đoán.';
    if ($ambiguous || (!$newScope && !$followup)) return 'Mình muốn xem tiền nạp ví, doanh số bán dịch vụ hay lợi nhuận, và trong khoảng thời gian nào? Đây là các chỉ tiêu khác nhau; mẫu giao dịch gần đây không phải báo cáo tổng.';
    return 'Chưa có báo cáo đã xác minh cho đúng chỉ tiêu, khoảng thời gian hoặc phần phân tách mình yêu cầu. Em không dùng vài khoản nạp ví gần nhất để thay tổng tháng, doanh số hay lợi nhuận, và không hứa có bảng chi tiết khi chưa đọc được nguồn phù hợp.';
}
