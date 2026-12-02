<?php
// PHP's CLI development router is deliberately NOT used for HTTPS acceptance.
// Nginx maps exact routes to this FPM front controller; all other PHP stays private.
if (PHP_SAPI !== 'fpm-fcgi' || getenv('APP_ENV') !== 'staging' || getenv('P3_VYNX_ISOLATED') !== '1'
    || empty($_SERVER['HTTPS']) || strtolower((string)$_SERVER['HTTPS']) === 'off') {
    http_response_code(404); exit;
}
$root = '/vynx';
$path = parse_url($_SERVER['REQUEST_URI'] ?? '/', PHP_URL_PATH);
$method = $_SERVER['REQUEST_METHOD'] ?? '';
if (in_array($path, ['/', '/login', '/p3/login'], true)) { require __DIR__ . '/login.php'; exit; }
if ($path === '/cpanel/meow-ai' && $method === 'GET') {
    require $root . '/frontend/pages/admin/meow-ai.php'; exit;
}
if ($path === '/model/admin/meow-ai' && in_array($method, ['GET', 'POST'], true)) {
    // No settings, legacy bridge, memory-sync or shift mutation in this bounded MVP.
    $action = $method === 'GET' ? ($_GET['action'] ?? 'state') : ($_POST['action'] ?? '');
    $allowed = $method === 'GET' ? ['state','list','messages','duty'] : ['create','send'];
    if (!is_string($action) || !in_array($action, $allowed, true)) { http_response_code(403); exit; }
    if ($method === 'GET' && $action === 'state') { require __DIR__ . '/staging-state.php'; exit; }
    require $root . '/backend/controllers/admin/meow_ai.php'; exit;
}
if (in_array($path, ['/api/meow-read/consume', '/api/meow-read/read'], true)) {
    $_GET['meow_read_operation'] = basename($path);
    require $root . '/backend/controllers/public/meow_read.php'; exit;
}
http_response_code(404);
