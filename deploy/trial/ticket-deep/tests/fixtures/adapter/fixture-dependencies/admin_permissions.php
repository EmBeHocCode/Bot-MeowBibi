<?php
/*
 * VYNX-FEATURE: ADMIN_DASHBOARD | Dashboard quản trị
 * VYNX-FEATURE: ADMIN_PERMISSIONS | Tài khoản và phân quyền quản trị
 * VYNX-FEATURE: AI_ACCOUNT | Danh tính tài khoản AI không phải quản trị viên
 * VYNX-FEATURE: ADMIN_WALLET | Điều chỉnh số dư tài khoản bởi quản trị
 */

if (!function_exists('vynx_admin_role')) {
    function vynx_admin_role(array $user): string
    {
        // VYNX-FEATURE: ADMIN_PERMISSIONS | Đọc vai trò từ hồ sơ người dùng, không từ tên/ảnh hiển thị.
        // Kiểm tài khoản AI trước để nó luôn được xem là ai_bot. Còn lại lấy cột level, bỏ khoảng trắng,
        // chuyển về chữ thường; giá trị không nằm trong danh sách được xem như member, không tự nâng quyền.
        if (function_exists('vynx_is_ai_account') && vynx_is_ai_account($user)) {
            return 'ai_bot';
        }

        $role = strtolower(trim((string)($user['level'] ?? 'member')));
        return in_array($role, ['admin', 'sp_admin', 'staff', 'ai_bot'], true) ? $role : 'member';
    }
}

if (!function_exists('vynx_admin_role_label')) {
    function vynx_admin_role_label(array $user): string
    {
        return match (vynx_admin_role($user)) {
            'admin' => 'Admin tối cao',
            'sp_admin' => 'SP-Admin',
            'staff' => 'Staff',
            'ai_bot' => 'AI Bot',
            default => 'Member',
        };
    }
}

if (!function_exists('vynx_admin_can')) {
    /* VYNX-FEATURE: ADMIN_PERMISSIONS
     * Tra quyền theo tài khoản/role thực tế; bị khóa, member hoặc ai_bot không mặc định có quyền quản trị.
     */
    function vynx_admin_can(array $user, string $permission): bool
    {
        /* CHỨC NĂNG: KIỂM TRA QUYỀN QUẢN TRỊ TRƯỚC KHI XỬ LÝ
         * $user phải do backend lấy sau xác thực, không phải hồ sơ trình duyệt tự gửi lên.
         * $permission là tên việc cần xin quyền, ví dụ finance.view là xem tài chính, users.write là sửa tài khoản.
         * Hàm chỉ trả true/false để nơi gọi quyết định cho đi tiếp hay dừng, không tự thực hiện việc đó.
         * Ví dụ được xem danh sách tài khoản chưa chắc được sửa tài khoản; các quyền là những tên riêng biệt.
         */
        if (empty($user['id']) || !empty($user['banned'])) {
            return false;
        }

        $role = vynx_admin_role($user);
        // VYNX-FEATURE: AI_ACCOUNT | Có ID nhưng là khách thường hoặc tài khoản AI thì vẫn từ chối quyền quản trị.
        // AI xuất hiện trong chat admin không làm tài khoản bot có quyền của người admin đang chat với nó.
        if ($role === 'ai_bot' || $role === 'member') {
            return false;
        }

        if ($role === 'admin') {
            // VYNX-FEATURE: ADMIN_PERMISSIONS | Admin tối cao được mọi permission qua helper này, kể cả tên chưa nằm trong matrix.
            // Vì vậy caller phải dùng permission cố định của nghiệp vụ, không lấy tên quyền tùy ý từ request.
            return true;
        }

        // VYNX-FEATURE: ADMIN_PERMISSIONS | $matrix là bảng phân công cho SP-Admin và Staff.
        // Mỗi dòng vai trò chứa tên các việc vai trò đó được làm. Ví dụ cả hai có users.view,
        // nhưng chỉ SP-Admin có users.write ở bảng này. Không tìm thấy tên quyền thì trả false ở cuối hàm.
        $matrix = [
            'sp_admin' => [
                'admin.access', 'dashboard.view', 'ai.chat',
                'system.view',
                'users.view', 'users.write', 'users.delete',
                'finance.view', 'finance.proposal',
                'services.write', 'orders.view', 'orders.write',
                'ticket.write',
                'content.write',
                'coupon.write',
            ],
            'staff' => [
                'admin.access', 'dashboard.view', 'ai.chat',
                'users.view',
                'finance.view', 'finance.proposal',
                'services.write', 'orders.view',
                'ticket.write',
                'content.write',
                'coupon.write',
            ],
        ];

        // $matrix[$role] lấy danh sách quyền của vai trò; ?? [] dùng danh sách rỗng nếu không có vai trò đó.
        // in_array(..., true) tìm đúng tên quyền với so sánh chặt, không đổi kiểu giá trị để đoán khớp.
        return in_array($permission, $matrix[$role] ?? [], true);
    }
}

if (!function_exists('vynx_admin_require')) {
    function vynx_admin_require(array $user, string $permission, bool $json = false): void
    {
        // VYNX-FEATURE: ADMIN_PERMISSIONS | Khác vynx_admin_can chỉ trả đúng/sai, hàm require này còn dừng request khi thiếu quyền.
        // Được phép thì return để code gọi phía sau chạy tiếp. Nó chưa kiểm form hợp lệ, tài nguyên thuộc ai
        // hoặc giao dịch còn được sửa không; từng controller vẫn phải kiểm các điều đó tại chỗ thực hiện.
        if (vynx_admin_can($user, $permission)) {
            return;
        }

        // VYNX-FEATURE: ADMIN_PERMISSIONS | $json=true dành cho nút/form gọi API: trả mã HTTP 403 kèm JSON lỗi.
        // exit dừng hẳn để đoạn sửa dữ liệu sau lời gọi require không còn cơ hội chạy khi người dùng thiếu quyền.
        // Với trang HTML, thử điều hướng về trang gốc; nếu không có lớp Redirect thì trả chữ Forbidden.
        if ($json) {
            http_response_code(403);
            exit(function_exists('JsonMsg')
                ? JsonMsg('error', 'Bạn không có quyền thực hiện thao tác này.')
                : json_encode(['status' => 'error', 'msg' => 'Bạn không có quyền thực hiện thao tác này.'], JSON_UNESCAPED_UNICODE));
        }

        if (class_exists('Redirect')) {
            new Redirect('/');
            exit;
        }

        http_response_code(403);
        exit('Forbidden');
    }
}

if (!function_exists('vynx_admin_can_manage_user')) {
    /* VYNX-FEATURE: ADMIN_PERMISSIONS
     * Chặn sửa tài khoản hoặc nâng role ngoài thẩm quyền; tránh tự xóa/khóa tài khoản quản trị của mình.
     */
    function vynx_admin_can_manage_user(array $actor, array $target, array $changes = []): bool
    {
        // QUẢN LÝ TÀI KHOẢN: $actor là người bấm Lưu, $target là tài khoản đang được sửa.
        // $changes chứa các giá trị dự định đổi, chưa phải dữ liệu đã lưu. Ví dụ đổi level từ member sang staff.
        // Trước hết xét người thao tác có users.write không, rồi mới xét họ có được sửa người cụ thể này không.
        $actorRole = vynx_admin_role($actor);
        $targetRole = vynx_admin_role($target);
        $actorId = (int)($actor['id'] ?? 0);
        $targetId = (int)($target['id'] ?? 0);

        if (!vynx_admin_can($actor, 'users.write')) {
            return false;
        }

        if (!empty($changes['delete']) && $actorId > 0 && $actorId === $targetId) {
            // VYNX-FEATURE: ADMIN_PERMISSIONS | Không tự xóa chính mình dù đang có users.delete; tránh mất phiên quản trị đang dùng.
            return false;
        }

        // VYNX-FEATURE: ADMIN_PERMISSIONS | Nếu form định đổi level thì xét vai trò mới; không đổi thì xét vai trò đang có.
        // Phải xét cả đích đến: một người được sửa member không có nghĩa được biến member đó thành admin.
        // Hàm này chưa kiểm tên level mới có hợp lệ không; nơi nhận form vẫn cần kiểm danh sách giá trị được nhận.
        $newRole = array_key_exists('level', $changes)
            ? strtolower(trim((string)$changes['level']))
            : $targetRole;
        // [Xét trạng thái sau sửa] Không gửi banned thì giữ trạng thái target hiện có, không mặc định mở khóa.
        // So cả trạng thái mới/role mới để ngăn admin tự khóa hoặc tự hạ quyền ở các điều kiện sau.
        $newBanned = array_key_exists('banned', $changes) ? (string)$changes['banned'] : (string)($target['banned'] ?? '0');

        // VYNX-FEATURE: ADMIN_PERMISSIONS | Người không phải admin tối cao không được sửa tài khoản admin/bot hoặc nâng lên hai role đó.
        if ($actorRole !== 'admin') {
            if (in_array($targetRole, ['admin', 'ai_bot'], true)) {
                return false;
            }
            if (in_array($newRole, ['admin', 'ai_bot'], true)) {
                return false;
            }
        }

        // VYNX-FEATURE: ADMIN_PERMISSIONS | Chặn tự hạ quyền hoặc tự khóa admin đang thao tác, tránh mất lối quản trị.
        if ($actorRole === 'admin' && $actorId > 0 && $actorId === $targetId) {
            if ($newRole !== 'admin' || $newBanned === '1') {
                return false;
            }
        }

        return true;
    }
}
