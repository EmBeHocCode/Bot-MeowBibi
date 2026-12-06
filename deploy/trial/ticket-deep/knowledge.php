<?php
declare(strict_types=1);

function vynx_ticket_deep_reference_prompt(string $product, bool $repeat=false): string
{
    $label=match($product) {'vps'=>' VPS','hosting'=>' Hosting','unknown'=>'',default=>throw new DomainException('Known product required')};
    $link='[Đơn hàng của tôi](https://vynxcloud.me/customer/orders)';
    return $repeat
        ? 'Mình vẫn chưa có link chi tiết đơn nên chưa thể đối chiếu chính xác. Bạn mở '.$link.', chọn đúng đơn rồi gửi link chi tiết đơn cần hỗ trợ vào đây nhé.'
        : 'Để kiểm tra đúng đơn'.$label.', bạn mở '.$link.', chọn đúng đơn rồi gửi link chi tiết đơn cần hỗ trợ vào đây nhé.';
}

function vynx_ticket_deep_is_reference_prompt(string $message): bool
{
    static $known=null;
    if ($known===null) {
        $known=[];
        $pairs=[['mình','bạn'],['mình','anh'],['mình','chị'],['mình','em'],['em','anh'],['em','chị'],['anh','em'],['chị','em']];
        foreach (['vps','hosting','unknown'] as $product) foreach ([false,true] as $repeat) {
            $template=vynx_ticket_deep_reference_prompt($product,$repeat);
            foreach ($pairs as [$self,$recipient]) {
                // Enumerate only rewrites of trusted server templates, never rewrite message input.
                $body=strtr($template,['Mình'=>mb_convert_case($self,MB_CASE_TITLE,'UTF-8'),'mình'=>$self,
                    'Bạn'=>mb_convert_case($recipient,MB_CASE_TITLE,'UTF-8'),'bạn'=>$recipient]);
                $known[$body]=true;
            }
        }
    }
    return isset($known[$message]);
}

function vynx_ticket_deep_knowledge(string $product='unknown'): array
{
    $destination=match($product) {
        'vps'=>'[VPS của tôi](https://vynxcloud.me/customer/history/vps)',
        'hosting'=>'[Hosting của tôi](https://vynxcloud.me/customer/history/hosting)',
        default=>'[VPS của tôi](https://vynxcloud.me/customer/history/vps) hoặc [Hosting của tôi](https://vynxcloud.me/customer/history/hosting)',
    };
    return [
        'service_panel'=>'Bạn có thể mở '.$destination.' để đối chiếu trạng thái trên website. Trạng thái này không phải số đo CPU, RAM hoặc kết quả kiểm tra bên trong máy chủ.',
        'error_observation'=>'Bạn đối chiếu thông báo lỗi trên trang quản lý với lỗi ở ứng dụng đang dùng; chỉ quan sát, chưa thay đổi cấu hình hay khởi động lại dịch vụ.',
        'payment_once'=>'Bạn không chuyển tiền thêm cho cùng yêu cầu chỉ vì chưa thấy dịch vụ được cấp.',
    ];
}
