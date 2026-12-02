<?php
// Server-owned file outside source/webroot. No hardcoded credential or app bootstrap.
return static function (): MeowProductionGateway {
    vynx_meow_production_config();
    $raw=(string)getenv('MEOW_PRODUCTION_DB_CONFIG_FILE'); $path=realpath($raw);
    $root=realpath((string)getenv('VYNX_PRODUCTION_APP_ROOT'));
    if (!$path || !$root || is_link($raw) || str_starts_with(strtolower($path),strtolower($root.DIRECTORY_SEPARATOR))) throw new RuntimeException('Private read configuration unavailable');
    $config=json_decode(file_get_contents($path),true,8,JSON_THROW_ON_ERROR);
    if (!is_array($config) || ($config['host'] ?? '')!=='127.0.0.1'
        || !preg_match('/^[A-Za-z0-9_]{1,64}$/D',(string)($config['database'] ?? ''))
        || !preg_match('/^[A-Za-z0-9_]{1,32}$/D',(string)($config['username'] ?? ''))
        || !is_string($config['password'] ?? null) || strlen($config['password'])<32
        || !is_string($config['ticket_store'] ?? null)) throw new RuntimeException('Private read configuration unavailable');
    $store=new MeowReadTicketStore($config['ticket_store'],$root);
    return new MeowProductionGateway($store,static function () use ($config): array {
        // Lazy opening lets stored non-admin/missing-finance tickets fail before ANY SQL.
        $pdo=new PDO('mysql:host=127.0.0.1;dbname='.$config['database'].';charset=utf8mb4',$config['username'],$config['password'],
            [PDO::ATTR_ERRMODE=>PDO::ERRMODE_EXCEPTION,PDO::ATTR_TIMEOUT=>2,PDO::ATTR_EMULATE_PREPARES=>false]);
        if ($pdo->getAttribute(PDO::ATTR_DRIVER_NAME)!=='mysql' || $pdo->query('SELECT DATABASE()')->fetchColumn()!==$config['database']
            || !vynx_meow_production_grants(array_column($pdo->query('SHOW GRANTS')->fetchAll(PDO::FETCH_NUM),0),$config['database'])) throw new RuntimeException('Read principal contract unavailable');
        // MariaDB server deadline, not just a connection timeout; unsupported versions fail closed.
        $pdo->exec('SET SESSION max_statement_time=2');
        $pdo->exec("SET time_zone='+07:00'");
        $db=new MeowReadDatabase($pdo);
        return [new MeowReadIdentity($db),new MeowReadFacade($db)];
    });
};
