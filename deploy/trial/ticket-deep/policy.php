<?php
declare(strict_types=1);
require_once __DIR__.'/context-contract.php';
require_once __DIR__.'/knowledge.php';

function vynx_ticket_deep_plan(array $minimized, ?array $context, int $now): array
{
    $intent=$minimized['intent'];
    $base=['category'=>'technical','priority'=>'normal','requiresHuman'=>false,'keepOpen'=>true,
        'modelEligible'=>false,'allowedKnowledge'=>[],'question'=>$minimized['question'],
        'statusBlock'=>'','fallback'=>'','contextVersion'=>null,'product'=>$minimized['facts']['product']];
    $boundaries=[
        'sensitive'=>['sensitive','high','Nội dung có thông tin riêng tư cần được bảo vệ. Mình không chuyển thông tin đó sang AI. Bạn không gửi thêm mật khẩu, OTP hoặc khóa truy cập; ticket cần nhân viên kiểm tra qua kênh phù hợp.'],
        'incomplete'=>['context_incomplete','normal','Hội thoại có phần dài chưa thể đối chiếu đầy đủ. Mình chưa kết luận từ phần nội dung bị cắt; ticket cần nhân viên đọc đầy đủ trước khi hướng dẫn tiếp.'],
        'security'=>['security','high','Yêu cầu liên quan an toàn tài khoản hoặc dữ liệu cần nhân viên kiểm tra. Mình chưa thao tác lên dịch vụ; bạn không gửi thông tin xác thực và không xóa dữ liệu để thử.'],
        'operation'=>['operation','normal','Yêu cầu thay đổi dịch vụ hoặc giao dịch cần người có thẩm quyền xác minh. Mình chưa thực hiện thao tác đó; ticket vẫn mở để nhân viên hỗ trợ.'],
    ];
    if (isset($boundaries[$intent])) {
        [$category,$priority,$body]=$boundaries[$intent];
        return array_replace($base,['category'=>$category,'priority'=>$priority,'requiresHuman'=>true,'fallback'=>$body,'question'=>'none']);
    }
    if ($intent==='ack') return array_replace($base,['category'=>'update','question'=>'none',
        'fallback'=>'Mình ghi nhận cập nhật của bạn. Ticket vẫn mở; nếu cần hỗ trợ tiếp, bạn trả lời ngay trong ticket này để giữ đúng ngữ cảnh.']);
    if ($minimized['ambiguousReference']) return array_replace($base,['question'=>'reference',
        'fallback'=>'Có nhiều mã trong yêu cầu nên mình chưa chọn đơn hoặc dịch vụ để đối chiếu. Bạn cho biết mã nào cần hỗ trợ trong lượt này nhé.']);
    if ($intent==='delivery' && $context===null && $minimized['selection']['reference']===null) {
        $prompts=$minimized['facts']['referencePromptCount'] ?? 0;
        if (!is_int($prompts) || $prompts<0 || $prompts>12) throw new DomainException('Bounded reference collection required');
        $body=vynx_ticket_deep_reference_prompt($base['product'],$prompts>0);
        // Collect the required private hint deterministically before model or business access.
        return array_replace($base,['category'=>'provisioning','question'=>'reference','referenceCollection'=>true,
            'requiresHuman'=>$prompts>=2,'fallback'=>$body]);
    }
    if ($context!==null) {
        $context=vynx_ticket_deep_context($context,$now);
        $base['contextVersion']=$context['version']===str_repeat('0',64)?null:$context['version'];
        if ($context['status']!=='verified') {
            $fallback=$context['status']==='not_found'
                ? 'Mình chưa tìm thấy đơn hoặc dịch vụ phù hợp trong phạm vi tài khoản đang gửi ticket. Bạn kiểm tra lại mã trong trang quản lý giúp mình; không cần gửi thông tin đăng nhập.'
                : ($context['status']==='ambiguous'
                    ? 'Có nhiều kết quả thuộc tài khoản nên mình chưa xác định được yêu cầu cần kiểm tra. Bạn chọn rõ một mã đơn hoặc mã dịch vụ giúp mình nhé.'
                    : 'Hiện mình chưa đọc được dữ liệu nghiệp vụ đáng tin cậy. Mình chưa xác nhận thanh toán hay trạng thái dịch vụ; ticket cần nhân viên kiểm tra, không coi dữ liệu thiếu là trạng thái chưa thanh toán.');
            return array_replace($base,['category'=>'provisioning','requiresHuman'=>$context['status']==='unavailable',
                'question'=>$context['status']==='unavailable'?'none':'reference','fallback'=>$fallback]);
        }
        $payment=['paid'=>'đã thanh toán','unpaid'=>'chưa ghi nhận thanh toán',
            'partial'=>'mới ghi nhận thanh toán một phần','unknown'=>'chưa xác định'];
        $fulfillment=['pending'=>'chờ cấp dịch vụ','processing'=>'đang xử lý cấp dịch vụ','completed'=>'đã ghi nhận hoàn tất cấp dịch vụ',
            'review'=>'cần đối soát hoặc kiểm tra thủ công','refunded'=>'đã ghi nhận hoàn tiền','unknown'=>'chưa xác định'];
        $service=['active'=>'đang được ghi nhận là hoạt động','pending'=>'đang chờ','suspended'=>'đang tạm ngưng',
            'expired'=>'đã hết hạn','none'=>'chưa có bản ghi dịch vụ liên kết','unknown'=>'chưa xác định'];
        $time=(new DateTimeImmutable('@'.$context['observedAt']))->setTimezone(new DateTimeZone('Asia/Ho_Chi_Minh'))->format('d/m/Y H:i:s');
        $orderScope=$minimized['selection']['kind']==='order';
        $base['statusBlock']='Theo dữ liệu website lúc '.$time.' (giờ Việt Nam):'
            .($orderScope?"\n- Thanh toán: ".$payment[$context['payment']].'.':"")
            .($orderScope?"\n- Cấp dịch vụ: ".$fulfillment[$context['fulfillment']].'.':"")
            .(!$orderScope?"\n- Dịch vụ: ".$service[$context['service']].'.':"")
            .($context['demo']?"\nĐây là dữ liệu DEMO, không phải xác nhận đã cấp máy chủ thật.":'')
            ."\nĐây không phải kết quả đo hoặc kiểm tra trực tiếp bên trong máy chủ.";
        $base['contextVersion']=$context['version'];
        $base['product']=$context['product'];
        $base['category']=$intent==='delivery'?'provisioning':'technical';
        $base['question']=$intent==='technical' && !$minimized['facts']['errorCodes'] && $minimized['facts']['symptom']==='unspecified'
            ? 'symptom' : ($intent==='technical' && !$minimized['facts']['timeProvided']?'time':'none');
        $base['allowedKnowledge']=$intent==='delivery'?['service_panel']:['service_panel','error_observation'];
        if ($context['payment']==='paid' && in_array($context['fulfillment'],['pending','processing','review'],true)) {
            $base['allowedKnowledge'][]='payment_once';
        }
        $base['requiresHuman']=$context['demo']
            || ($orderScope && (in_array($context['fulfillment'],['review','refunded','unknown'],true)
                || in_array($context['payment'],['partial','unknown'],true)
                || ($context['fulfillment']==='completed' && $context['service']==='none')))
            || (!$orderScope && in_array($context['service'],['suspended','expired','none','unknown'],true));
        $base['fallback']='Mình chỉ đối chiếu được trạng thái nêu trên, chưa kết luận nguyên nhân từ thông tin chưa được kiểm chứng.';
    } else {
        $base['question']=$minimized['selection']['reference']===null?'reference':($minimized['facts']['timeProvided']?'error':'time');
        $base['fallback']=$base['question']==='reference'
            ? 'Để đối chiếu đúng yêu cầu, bạn cung cấp mã đơn hoặc mã dịch vụ cần hỗ trợ giúp mình nhé. Mình không cần mật khẩu hay OTP.'
            : 'Bạn mô tả thông báo lỗi hoặc thời điểm bắt đầu giúp mình; mình chưa có kết quả kiểm tra trực tiếp dịch vụ.';
        $base['allowedKnowledge']=$intent==='technical'?['service_panel','error_observation']:['service_panel'];
    }
    if ($intent==='outage') {
        $base['category']='outage';$base['priority']='high';$base['requiresHuman']=true;
        $base['fallback']='Mình ghi nhận dấu hiệu gián đoạn bạn báo. Ticket cần được nhân viên kiểm tra ưu tiên; chưa có căn cứ để kết luận nguyên nhân hoặc tự khởi động lại dịch vụ.';
    } else {
        $base['modelEligible']=in_array($intent,['delivery','technical'],true);
    }
    if ($minimized['facts']['repeatUnresolved']) {
        $base['requiresHuman']=true;
        $base['fallback'].=' Yêu cầu vẫn chưa được giải quyết qua các lượt hỗ trợ nên cần nhân viên kiểm tra tiếp.';
    }
    return $base;
}

function vynx_ticket_deep_render(array $plan, ?array $model, array $identity): array
{
    $human=$plan['requiresHuman'] || ($model!==null && $model['action']==='escalate');
    $body=$plan['statusBlock'];
    $body.=($body!==''?"\n\n":'').($model['body'] ?? $plan['fallback']);
    $knowledge=$model['knowledgeIds'] ?? array_slice($plan['allowedKnowledge'],0,2);
    if (in_array('payment_once',$plan['allowedKnowledge'],true) && !in_array('payment_once',$knowledge,true)) $knowledge[]='payment_once';
    foreach ($knowledge as $id) $body.="\n".vynx_ticket_deep_knowledge($plan['product'])[$id];
    if ($human) $body.="\nTicket cần nhân viên kiểm tra thêm; ticket vẫn mở, chưa được coi là đã giải quyết.";
    elseif (($plan['referenceCollection'] ?? false)!==true) {
        $body.="\nBạn có thể trả lời tiếp trong ticket này. Ticket vẫn mở, mình chưa thao tác thay đổi dịch vụ.";
    }
    // Only server-authored text is address-rewritten; arbitrary model prose is left intact.
    if ($model===null) $body=vynx_ticket_address_scripted($body,$identity);
    if (mb_strlen($body,'UTF-8')>2000) throw new DomainException('Bounded ticket reply required');
    return ['body'=>$body,'requiresHuman'=>$human,'keepOpen'=>true,'category'=>$plan['category'],'priority'=>$plan['priority']];
}
