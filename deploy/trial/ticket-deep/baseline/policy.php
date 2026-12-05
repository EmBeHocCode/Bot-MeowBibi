<?php
declare(strict_types=1);

function vynx_ticket_triage_normalize(string $text): string
{
    $text=mb_strtolower($text,'UTF-8');
    foreach (['a'=>'àáạảãâầấậẩẫăằắặẳẵ','e'=>'èéẹẻẽêềếệểễ','i'=>'ìíịỉĩ',
        'o'=>'òóọỏõôồốộổỗơờớợởỡ','u'=>'ùúụủũưừứựửữ','y'=>'ỳýỵỷỹ','d'=>'đ'] as $plain=>$letters) {
        $text=str_replace(preg_split('//u',$letters,-1,PREG_SPLIT_NO_EMPTY),$plain,$text);
    }
    return preg_replace('/\s+/u',' ',trim($text));
}

function vynx_ticket_triage_sensitive(string $text): bool
{
    $flat=vynx_ticket_triage_normalize($text);
    return preg_match('/-----BEGIN [A-Z ]*PRIVATE KEY-----|\b(?:AIza[\w-]{20,}|sk-[\w-]{16,}|gh[pousr]_[\w]{16,})|\bBearer\s+\S{8,}/u',$text)===1
        || preg_match('/(?:password|mat khau|api[_ -]?key|token|otp|secret)\s*(?::|=|la\b)\s*\S+/u',$flat)===1
        || preg_match('/[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}|\b(?:\d{1,3}\.){3}\d{1,3}\b|\b(?:0|\+84)[\d .-]{8,14}\d\b/iu',$text)===1;
}

function vynx_ticket_triage_result(string $category,string $priority,string $body,array $missing=[],bool $model=false): array
{
    return ['action'=>$model?'model':'reply','category'=>$category,'priority'=>$priority,
        'requiresHuman'=>true,'keepOpen'=>true,'body'=>$body,'missing'=>$missing];
}

function vynx_ticket_triage_plan(array $ticket): array
{
    if (($ticket['humanHandled']??false)===true) return ['action'=>'skip','reason'=>'human_owned'];
    if (!is_string($ticket['subject']??null) || !is_array($ticket['messages']??null)
        || count($ticket['messages'])<1 || count($ticket['messages'])>20) return ['action'=>'skip','reason'=>'invalid_transcript'];
    $customers=[];$sensitive=false;$truncated=($ticket['subjectTruncated']??false)===true;
    foreach ($ticket['messages'] as $turn) {
        if (!is_array($turn) || !in_array($turn['sender']??null,['customer','bot'],true)
            || !is_string($turn['message']??null) || !preg_match('//u',$turn['message'])
            || mb_strlen($turn['message'],'UTF-8')>2000
            || preg_match('/[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/',$turn['message'])) {
            return ['action'=>'skip','reason'=>'invalid_transcript'];
        }
        $truncated=$truncated || ($turn['truncated']??false)===true;
        if ($turn['sender']==='customer') {
            $customers[]=$turn['message'];
            $sensitive=$sensitive || vynx_ticket_triage_sensitive($turn['message']);
        }
    }
    if (!$customers || end($ticket['messages'])['sender']!=='customer') return ['action'=>'skip','reason'=>'no_customer_turn'];
    if (!preg_match('//u',$ticket['subject']) || mb_strlen($ticket['subject'],'UTF-8')>255) return ['action'=>'skip','reason'=>'invalid_subject'];
    $sensitive=$sensitive || vynx_ticket_triage_sensitive($ticket['subject']);
    $text=vynx_ticket_triage_normalize($ticket['subject'].' '.implode(' ',$customers));
    $latest=vynx_ticket_triage_normalize(end($customers));
    if ($sensitive) return vynx_ticket_triage_result('sensitive','high',
        'Bạn không nên gửi mật khẩu, OTP, API key hoặc thông tin riêng tư trong ticket. Nếu đã lộ thông tin xác thực, hãy thu hồi hoặc thay đổi qua kênh chính thức. Ticket cần nhân viên hỗ trợ kiểm tra; mình không sử dụng hay nhắc lại các thông tin đó.');
    if ($truncated || ($ticket['hasMore']??false)===true) return vynx_ticket_triage_result('context_incomplete','normal',
        'Hội thoại có phần dài chưa thể đối chiếu đầy đủ. Ticket cần nhân viên đọc và kiểm tra trực tiếp; mình chưa kết luận nguyên nhân hoặc yêu cầu bạn gửi lại những thông tin đã cung cấp.');
    if (preg_match('/^(?:ok|cam on(?: ban)?|thank(?:s| you)|da on|on roi|duoc roi|da duoc)[.!? ]*$/',$latest)) {
        return vynx_ticket_triage_result('update','normal',
            'Mình ghi nhận cập nhật của bạn. Ticket chưa tự đóng; nếu sự cố còn hoặc xuất hiện lại, bạn cập nhật ngay trong ticket này để đội ngũ hỗ trợ tiếp tục theo dõi.');
    }
    $security=preg_match('/\b(hack|tan cong|xam nhap|lo du lieu|ro ri|mat du lieu|du lieu bi mat|du lieu bi xoa|ransomware|malware|trai phep|bi chiem|data loss|data leak|compromised)\b/',$text)===1;
    $outage=preg_match('/\b(sap|mat ket noi|khong truy cap|khong vao|offline|downtime|timeout|timed out|connection refused|502|503|504)\b/',$text)===1;
    $billing=preg_match('/\b(thanh toan|chuyen khoan|tru tien|hoan tien|nap tien|hoa don|payment|refund|charged|billing)\b/',$text)===1;
    $operation=preg_match('/\b(cai lai|khoi dong lai|restart|reboot|reinstall|xoa|format|reset|stop|shutdown|rm -rf)\b/',$text)===1;
    $security=$security || preg_match('/\b(otp|2fa|mat khau|password|dang nhap|login|khoa tai khoan)\b/',$text)===1;
    $provisioning=preg_match('/\b(chua nhan|chua duoc cap|cho cap|provision|pending order)\b/',$text)===1;
    $urgent=$security || $outage || preg_match('/\b(khan cap|gap|urgent|emergency)\b/',$text)===1;
    $category=$security?'security':($outage?'outage':($billing?'billing':($operation?'operation':($provisioning?'provisioning':'technical'))));
    $missing=[];
    if (!preg_match('/\b(?:vps|dich vu|service|ma don|order|ma)\s*[:#-]?\s*(?=[a-z0-9-]*\d)[a-z0-9-]{1,32}\b/',$text)) $missing[]='service';
    if (!preg_match('/\b(?:[0-2]?\d:[0-5]\d|\d{1,2}[\/-]\d{1,2}|tu luc|bat dau luc|since|started at)\b/',$text)) $missing[]='time';
    if (!preg_match('/\b(?:loi\s*\d{3}|error\s*\d{3}|502|503|504|timeout|timed out|connection refused|permission denied|khong co thong bao loi)\b/',$text)) $missing[]='error';
    $greeting=preg_match('/^(?:test|alo(?: bot)?|hello|hi|chao(?: bot)?|xin chao|ho tro|can ho tro)[.!? ]*$/',$latest)===1;
    if ($greeting && count($customers)<=2 && !$urgent && $category==='technical') return vynx_ticket_triage_result('intake','normal',
        'Chào bạn, mình đã nhận yêu cầu hỗ trợ. Bạn đang gặp sự cố gì, ở mã dịch vụ hoặc đơn hàng nào? Bạn mô tả hiện tượng và thời điểm bắt đầu giúp mình nhé. Không gửi mật khẩu, OTP hay private key. Ticket vẫn mở để đội ngũ hỗ trợ theo dõi.',['symptom','service','time']);
    $leads=[
        'security'=>'Yêu cầu liên quan truy cập hoặc an toàn tài khoản cần nhân viên kiểm tra. Không gửi thông tin xác thực và không cài lại hay xóa dữ liệu chỉ để thử.',
        'outage'=>'Mình ghi nhận dấu hiệu gián đoạn dịch vụ. Ticket cần được nhân viên kiểm tra ưu tiên; mình chưa có dữ liệu trực tiếp để xác nhận nguyên nhân hoặc trạng thái VPS.',
        'billing'=>'Vấn đề thanh toán cần nhân viên đối chiếu giao dịch. Mình chưa xác nhận tiền đã vào, chưa điều chỉnh số dư hoặc thực hiện hoàn tiền.',
        'operation'=>'Thao tác thay đổi dịch vụ cần nhân viên kiểm tra và xác nhận trước. Mình chưa khởi động lại, cài lại, dừng hoặc xóa dịch vụ của bạn.',
        'provisioning'=>'Yêu cầu chưa nhận dịch vụ cần nhân viên kiểm tra đơn và tiến trình cấp. Mình chưa có kết quả thực tế để xác nhận đã cấp VPS.',
        'technical'=>'Mình đang tiếp nhận thông tin sự cố, chưa kết luận nguyên nhân và chưa thao tác lên dịch vụ.',
    ];
    $questions=['service'=>'Mã dịch vụ hoặc mã đơn đang gặp lỗi.','time'=>'Thời điểm bắt đầu xảy ra sự cố.','error'=>'Thông báo hoặc mã lỗi đang hiển thị; che thông tin riêng tư nếu gửi ảnh.'];
    $body=$leads[$category];
    if ($missing) {
        $body.="\nBạn bổ sung giúp mình những mục còn thiếu:";
        foreach ($missing as $i=>$fact) $body.="\n".($i+1).'. '.$questions[$fact];
    } else {
        $body.=' Mình đã ghi nhận mã dịch vụ, thời điểm và dấu hiệu lỗi bạn cung cấp; bạn không cần gửi lại các mục này.';
    }
    $body.="\nTicket vẫn mở, chưa được coi là đã giải quyết.";
    $model=$category==='technical' && !$urgent && !$missing && mb_strlen(implode(' ',$customers),'UTF-8')<=600;
    $result=vynx_ticket_triage_result($category,$urgent?'high':'normal',$body,$missing,$model);
    if ($model) {
        preg_match_all('/\b(?:loi|error)\s*([45]\d{2})\b/',$text,$codes);
        $facts=['serviceType'=>preg_match('/\bvps\b/',$text)?'vps':(preg_match('/\bhosting\b/',$text)?'hosting':'website'),
            'errorCodes'=>array_values(array_unique(array_slice($codes[1],0,3))),
            'symptom'=>preg_match('/\b(trang trang|white screen|blank page)\b/',$text)?'blank_page':'display_error',
            'serviceReferenceProvided'=>true,'incidentTimeProvided'=>true,'liveInspectionAvailable'=>false];
        $result['modelMessage']='Đây là ticket sự cố, không phải tư vấn bán hàng. Chỉ gợi ý tối đa 2 bước quan sát an toàn, không sửa cấu hình, không yêu cầu mật khẩu/OTP/key, không hứa thời gian, không khẳng định đã kiểm tra hoặc xử lý dịch vụ. Không chèn giá hay dữ liệu tài khoản. Nếu chưa đủ căn cứ, nói cần nhân viên kiểm tra. Chỉ có các dấu hiệu do khách báo, chưa được xác minh trực tiếp: '.json_encode($facts,JSON_UNESCAPED_UNICODE|JSON_THROW_ON_ERROR);
        if (mb_strlen($result['modelMessage'],'UTF-8')>1000) {
            $result['action']='reply';unset($result['modelMessage']);
        }
    }
    return $result;
}

function vynx_ticket_triage_validate_answer(string $answer): bool
{
    if (trim($answer)==='' || !preg_match('//u',$answer) || mb_strlen($answer,'UTF-8')>1500
        || preg_match('/[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]|<\/?[a-z]|```|\x{fffd}/iu',$answer)
        || vynx_ticket_triage_sensitive($answer)) return false;
    $text=vynx_ticket_triage_normalize($answer);
    if (preg_match('/\b(?:da|vua|se)\s+(?:kiem tra|xac nhan|xu ly|khoi dong|cai lai|hoan tien|chuyen|dong|cap|xoa|sua|nang cap|restart|reboot|reinstall|stop|delete)|\b(?:done|resolved|restarted|refunded|fixed|guaranteed)\b/',$text)) return false;
    if (preg_match('/\b(?:sudo|ssh|curl|wget|powershell|chmod|chown|systemctl|rm|reboot|format|mkfs|iptables)\b|\b\d[\d., ]*\s*(?:vnd|dong|usd|trieu|nghin|phut|minutes|hours)\b|\d\s*[₫$]/u',$text)) return false;
    if (preg_match('/\b(?:restart|reinstall|reset|tat may|xoa du lieu|cai lai|thay doi cau hinh|server dang|vps dang|he thong dang|hoat dong binh thuong|da thanh toan|chua thanh toan|khoi phuc du lieu)\b/',$text)) return false;
    if (preg_match('/\b(?:chac chan|dam bao|nguyen nhan la|definitely|certainly|root cause is)\b|100\s*%/',$text)) return false;
    if (preg_match('/(?:nhap|gui|cung cap|cho minh|share|send).{0,50}\b(?:mat khau|password|otp|private key|api key|token)\b/u',$text)) return false;
    $links=0;
    $prose=preg_replace_callback('/\[([^\]\r\n]{1,80})\]\(([^)\s]+)\)/u',static function(array $match)use(&$links):string{
        $safe=['https://vynxcloud.me/customer/ticket','https://vynxcloud.me/customer/service',
            'https://vynxcloud.me/customer/security','https://vynxcloud.me/policies/support'];
        if (!in_array($match[2],$safe,true)) return 'UNSAFE_LINK';
        $links++;return $match[1];
    },$answer);
    return $links<=3 && !str_contains($prose,'UNSAFE_LINK') && !preg_match('/https?:\/\/|www\.|javascript:|\]\(|\[[^\]]+\]:/iu',$prose);
}
