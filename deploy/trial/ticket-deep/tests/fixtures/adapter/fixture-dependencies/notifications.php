<?php
/*
 * VYNX-FEATURE: NOTIFICATIONS | Chuông thông báo và đánh dấu đã đọc
 */

/**
 * Dùng chung cơ chế thông báo lưu trong DB cho Console, ticket và diễn đàn.
 * Không cố định cứng danh sách loại thông báo để các sự kiện thanh toán, khuyến mại và dịch vụ có thể dùng lại.
 */

function notification_excerpt($value, $length = 150)
{
    $plain = trim(preg_replace('/\s+/u', ' ', strip_tags((string)$value)));
    if (function_exists('mb_strlen') && mb_strlen($plain, 'UTF-8') > $length) {
        return mb_substr($plain, 0, $length, 'UTF-8') . '…';
    }

    return strlen($plain) > $length ? substr($plain, 0, $length) . '…' : $plain;
}

function notification_create($db, $userId, $type, $title, $message, $relatedType = null, $relatedId = null)
{
    // VYNX-FEATURE: NOTIFICATIONS | Lưu đoạn trích giới hạn độ dài vào bảng dùng chung; ID đích dùng để dựng link nội bộ.
    $userId = (int)$userId;
    if ($userId <= 0) {
        return false;
    }

    return $db->insert_safe('forum_notifications', [
        'user_id' => $userId,
        'type' => notification_excerpt($type, 40),
        'title' => notification_excerpt($title, 180),
        'message' => notification_excerpt($message, 500),
        'related_type' => $relatedType !== null ? notification_excerpt($relatedType, 30) : null,
        'related_id' => $relatedId !== null ? (int)$relatedId : null,
        'is_read' => 0,
        'created_at' => date('Y-m-d H:i:s'),
    ]);
}

function notification_create_for_admins($db, $type, $title, $message, $relatedType = null, $relatedId = null, $excludeUserId = 0)
{
    // VYNX-FEATURE: NOTIFICATIONS | Gửi từng admin chưa khóa, bỏ người được loại trừ; hiện chỉ chọn level admin, không mọi vai trò nhân viên.
    $admins = $db->get_list_safe(
        "SELECT `id` FROM `users` WHERE `level` = ? AND `banned` = 0 ORDER BY `id` ASC",
        ['admin']
    );
    $created = 0;

    foreach ($admins as $admin) {
        $adminId = (int)$admin['id'];
        if ($adminId <= 0 || $adminId === (int)$excludeUserId) {
            continue;
        }
        if (notification_create($db, $adminId, $type, $title, $message, $relatedType, $relatedId)) {
            $created++;
        }
    }

    return $created;
}

function notification_url(array $notification, $isAdmin = false)
{
    // VYNX-FEATURE: NOTIFICATIONS | Dựng route cố định theo loại đối tượng/người xem, không dùng URL tùy ý từ nội dung thông báo.
    // Link là điều hướng, không cấp quyền; trang đích vẫn phải kiểm quyền sở hữu hoặc RBAC.
    $relatedType = (string)($notification['related_type'] ?? '');
    $relatedId = max(0, (int)($notification['related_id'] ?? 0));
    if ($relatedType === 'security') return '/customer/security';
    if ($relatedType === 'commerce_order') return $isAdmin ? '/cpanel/orders' : '/customer/orders';

    if ($relatedType === 'invoice' && $relatedId > 0) {
        return $isAdmin ? '/cpanel/transactions' : '/deposit';
    }

    if ($relatedType === 'ticket' && $relatedId > 0) {
        return $isAdmin ? '/cpanel/ticket/view/' . $relatedId : '/customer/ticket/view/' . $relatedId;
    }
    if ($relatedType === 'post' && $relatedId > 0) {
        return '/forum/post/' . $relatedId;
    }
    if ($relatedType === 'conversation' && $relatedId > 0) {
        return '/forum?conversation=' . $relatedId . '#forum-chat';
    }

    return $isAdmin ? '/cpanel/home' : '/home';
}

function notification_icon($type)
{
    $icons = [
        'security' => 'ri-shield-keyhole-line',
        'ticket_message' => 'ri-customer-service-2-line',
        'ticket_reply' => 'ri-chat-check-line',
        'chat' => 'ri-chat-3-line',
        'comment' => 'ri-message-2-line',
        'reply' => 'ri-reply-line',
        'reaction' => 'ri-emotion-happy-line',
        'promotion' => 'ri-price-tag-3-line',
        'billing' => 'ri-bank-card-line',
    ];

    return $icons[(string)$type] ?? 'ri-notification-3-line';
}

function notification_counts($db, $userId)
{
    // VYNX-FEATURE: NOTIFICATIONS | Đếm mục chưa đọc của một user: total gồm mọi loại, ticket/forum chỉ là các nhóm con.
    $row = $db->get_row_safe(
        "SELECT
            COUNT(*) AS `total`,
            SUM(`type` IN ('ticket_message', 'ticket_reply')) AS `ticket`,
            SUM(`type` IN ('chat', 'comment', 'reply', 'reaction')) AS `forum`
         FROM `forum_notifications`
         WHERE `user_id` = ? AND `is_read` = 0",
        [(int)$userId]
    );

    return [
        'total' => (int)($row['total'] ?? 0),
        'ticket' => (int)($row['ticket'] ?? 0),
        'forum' => (int)($row['forum'] ?? 0),
    ];
}

/* VYNX-FEATURE: NOTIFICATIONS
 * Chỉ nạp thông báo của người dùng được truyền vào, không phải inbox chung toàn hệ thống.
 */
function notification_load_inbox($db, $userId, $isAdmin = false, $limit = 12)
{
    $limit = max(1, min(30, (int)$limit));
    $rows = $db->get_list_safe(
        "SELECT `id`, `type`, `title`, `message`, `related_type`, `related_id`, `is_read`, `created_at`
         FROM `forum_notifications`
         WHERE `user_id` = ?
         ORDER BY `created_at` DESC, `id` DESC
         LIMIT " . $limit,
        [(int)$userId]
    );
    $items = [];

    foreach ($rows as $row) {
        $timestamp = strtotime((string)$row['created_at']);
        $items[] = [
            'id' => (int)$row['id'],
            'type' => (string)$row['type'],
            'title' => (string)$row['title'],
            'message' => (string)$row['message'],
            'url' => notification_url($row, $isAdmin),
            'icon' => notification_icon($row['type']),
            'is_read' => (int)$row['is_read'] === 1,
            'created_at' => (string)$row['created_at'],
            'created_label' => $timestamp ? timeAgo($timestamp) : '',
        ];
    }

    return [
        'items' => $items,
        'counts' => notification_counts($db, $userId),
    ];
}

/* VYNX-FEATURE: NOTIFICATIONS
 * Đánh dấu đã đọc có điều kiện user_id để không sửa thông báo của tài khoản khác.
 */
function notification_mark_read($db, $userId, $notificationId = 0)
{
    // [Một mục hay toàn bộ chuông] ID dương chỉ đánh dấu đúng ID + user; 0 đi nhánh tất cả mục chưa đọc của user.
    // Dù biết ID thông báo người khác, điều kiện user_id vẫn ngăn đổi trạng thái của họ.
    if ((int)$notificationId > 0) {
        return $db->update_safe(
            'forum_notifications',
            ['is_read' => 1],
            '`id` = ? AND `user_id` = ?',
            [(int)$notificationId, (int)$userId]
        );
    }

    return $db->query_safe(
        'UPDATE `forum_notifications` SET `is_read` = 1 WHERE `user_id` = ? AND `is_read` = 0',
        [(int)$userId]
    );
}

function notification_mark_related_read($db, $userId, $relatedType, $relatedId, array $types = [])
{
    // VYNX-FEATURE: NOTIFICATIONS | Đánh dấu theo user + đối tượng; nếu truyền types chỉ cập nhật đúng nhóm sự kiện đó.
    // Placeholder sinh theo số loại, còn giá trị vẫn bind để không ghép nội dung vào SQL.
    $sql = 'UPDATE `forum_notifications` SET `is_read` = 1 WHERE `user_id` = ? AND `related_type` = ? AND `related_id` = ? AND `is_read` = 0';
    $params = [(int)$userId, (string)$relatedType, (int)$relatedId];

    if (!empty($types)) {
        // [Lọc đúng loại sự kiện] Sinh đủ dấu ? cho IN (...), còn tên loại đưa qua params chứ không ghép thẳng SQL.
        // Mở ticket không tự đánh dấu đã đọc thông báo bài viết dù hai loại cùng bảng forum_notifications.
        $placeholders = implode(',', array_fill(0, count($types), '?'));
        $sql .= ' AND `type` IN (' . $placeholders . ')';
        foreach ($types as $type) {
            $params[] = (string)$type;
        }
    }

    return $db->query_safe($sql, $params);
}
