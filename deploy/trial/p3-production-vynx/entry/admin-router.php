<?php
// Dedicated admin worker; no static-file fallthrough, no other app routes.
$root=(string)getenv('VYNX_PRODUCTION_APP_ROOT');
if (!$root || !is_file($root.'/backend/services/meow_production_read.php')) { http_response_code(503); return true; }
require_once $root.'/backend/services/meow_production_read.php';
if (parse_url($_SERVER['REQUEST_URI'] ?? '/',PHP_URL_PATH)!=='/model/admin/meow-ai'
    || !vynx_meow_production_proxy($_SERVER)) { http_response_code(404); return true; }
$_SERVER['HTTPS']='on'; // Only after fixed-origin + literal trusted loopback-proxy checks.
require $root.'/backend/controllers/admin/meow_ai.php';
return true;
