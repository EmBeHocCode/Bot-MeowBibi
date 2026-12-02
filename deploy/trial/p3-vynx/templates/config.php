<?php
// Generated staging overlay, NOT a copy of any Vynx config or credential.
if (getenv('APP_ENV') !== 'staging' || getenv('P3_VYNX_ISOLATED') !== '1'
    || getenv('P3_DB_NAME') !== 'p3_synthetic'
    || ini_get('mysqli.default_socket') !== '/run/p3-db/mysql.sock') {
    http_response_code(503); exit('Isolated staging configuration required.');
}
$p3Password = @file_get_contents('/p3-php-private/p3_app_password');
if (!is_string($p3Password) || !preg_match('/^[A-Za-z0-9_+=\/.-]{32,128}$/D', trim($p3Password))) {
    http_response_code(503); exit('Staging credential unavailable.');
}
define('username', 'p3_app');
define('password', trim($p3Password));
define('database', 'p3_synthetic');
define('VYNX_PRESENTATION_MODE', false);
unset($p3Password);
