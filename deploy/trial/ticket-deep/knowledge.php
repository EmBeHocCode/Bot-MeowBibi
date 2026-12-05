<?php
declare(strict_types=1);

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
