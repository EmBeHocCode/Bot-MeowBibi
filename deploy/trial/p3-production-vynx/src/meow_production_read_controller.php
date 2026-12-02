<?php
// Callback only; never load app bootstrap/session or normal application DB.
$root=(string)getenv('VYNX_PRODUCTION_APP_ROOT');
if (!$root || !is_file($root.'/backend/services/meow_production_read.php')) { http_response_code(503); exit; }
require_once $root.'/backend/services/meow_production_read.php';
header('Content-Type: application/json; charset=UTF-8');
header('Cache-Control: no-store, private');
header('X-Content-Type-Options: nosniff');
$status=vynx_meow_production_gate($_SERVER);
if ($status!==200) { http_response_code($status); if($status===405)header('Allow: POST'); echo json_encode(['error'=>'REQUEST_REJECTED']); exit; }
$path=parse_url($_SERVER['REQUEST_URI'] ?? '/',PHP_URL_PATH);
if (!in_array($path,['/api/meow-production-read/consume','/api/meow-production-read/read'],true)) { http_response_code(404); exit; }
if (!preg_match('~^application/json(?:\s*;|$)~i',(string)($_SERVER['CONTENT_TYPE'] ?? ''))) { http_response_code(415); exit; }
set_error_handler(static function () { throw new RuntimeException('Read unavailable'); });
try {
    $body=file_get_contents('php://input',false,null,0,8193);
    [$status,$result]=vynx_meow_production_dispatch(basename($path),(string)$body);
} catch (Throwable $error) { $status=503; $result=['error'=>'BACKEND_UNAVAILABLE']; }
restore_error_handler();
http_response_code($status);
echo json_encode($result,JSON_UNESCAPED_UNICODE);
