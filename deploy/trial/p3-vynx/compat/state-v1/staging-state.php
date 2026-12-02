<?php
// GET state adapter ONLY for the isolated P3 entrypoint. Not an app controller.
if (PHP_SAPI !== 'fpm-fcgi' || getenv('APP_ENV') !== 'staging' || getenv('P3_VYNX_ISOLATED') !== '1'
    || empty($_SERVER['HTTPS']) || strtolower((string)$_SERVER['HTTPS']) === 'off'
    || ($_SERVER['REQUEST_METHOD'] ?? '') !== 'GET'
    || parse_url($_SERVER['REQUEST_URI'] ?? '/', PHP_URL_PATH) !== '/model/admin/meow-ai'
    || ($_GET['action'] ?? 'state') !== 'state') {
    http_response_code(404); exit;
}
if ((int)($_SERVER['CONTENT_LENGTH'] ?? 0) > 65536) { http_response_code(413); exit; }
require_once '/vynx/backend/bootstrap/init.php';
require_once '/vynx/backend/services/meow_ai.php';
require_once '/vynx/backend/services/support_ai.php';
require_once '/vynx/backend/services/ai_private_memory.php';
require_once __DIR__ . '/staging-state-payload.php';
ini_set('display_errors', '0');
while (ob_get_level() > 0) ob_end_clean();
header('Content-Type: application/json; charset=UTF-8');
header('Cache-Control: no-store, private');
header('X-Content-Type-Options: nosniff');
$access = vynx_ai_access('GET', $data_user ?? [], $_POST, (string)($_SESSION['csrf_token'] ?? ''));
if ($access !== 200) {
    http_response_code($access);
    echo json_encode(['status'=>'error','message'=>'Authentication or access denied.']); exit;
}
if (!vynx_ai_action_access($data_user, 'state', 'GET')) {
    http_response_code(403);
    echo json_encode(['status'=>'error','message'=>'Action not allowed.']); exit;
}
if (session_status() === PHP_SESSION_ACTIVE) session_write_close();
try {
    $db->query('SET NAMES utf8mb4');
    echo json_encode(p3_staging_state_payload($db, $data_user), JSON_UNESCAPED_UNICODE | JSON_THROW_ON_ERROR);
} catch (Throwable $error) {
    http_response_code(502);
    error_log('P3 staging state unavailable: ' . get_class($error));
    echo json_encode(['status'=>'error','message'=>'Staging state unavailable.']);
}
