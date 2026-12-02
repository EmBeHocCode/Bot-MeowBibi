<?php
// Dedicated callback worker; never serve files or normal app controllers.
$root=(string)getenv('VYNX_PRODUCTION_APP_ROOT');
if (!$root || !is_file($root.'/backend/controllers/public/meow_production_read.php')) { http_response_code(503); return true; }
$path=parse_url($_SERVER['REQUEST_URI'] ?? '/',PHP_URL_PATH);
if (!in_array($path,['/api/meow-production-read/consume','/api/meow-production-read/read'],true)) { http_response_code(404); return true; }
require $root.'/backend/controllers/public/meow_production_read.php';
return true;
