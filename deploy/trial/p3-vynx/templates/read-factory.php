<?php
// Mount outside /vynx; expose neither this file nor its password to Nginx.
if (getenv('APP_ENV') !== 'staging' || getenv('P3_VYNX_ISOLATED') !== '1'
    || getenv('P3_DB_NAME') !== 'p3_synthetic') throw new RuntimeException('Staging required');
require_once '/vynx/backend/services/meow_read_http.php';
return static function (): array {
    $password = @file_get_contents('/p3-php-private/p3_read_password');
    if (!is_string($password) || !preg_match('/^[A-Za-z0-9_+=\/.-]{32,128}$/D', trim($password))) throw new RuntimeException('Read principal unavailable');
    $pdo = new PDO('mysql:unix_socket=/run/p3-db/mysql.sock;dbname=p3_synthetic;charset=utf8mb4',
        'p3_read', trim($password), [PDO::ATTR_ERRMODE=>PDO::ERRMODE_EXCEPTION, PDO::ATTR_TIMEOUT=>3]);
    $pdo->exec("SET time_zone = '+07:00'");
    $db = new MeowReadDatabase($pdo); // Real SHOW GRANTS check, not mocked grants.
    $store = new MeowReadTicketStore('/p3-php-private/tickets', '/vynx');
    return [new MeowReadGateway($store, new MeowReadIdentity($db)), new MeowReadFacade($db)];
};
