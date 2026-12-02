<?php
// Run inside the NEW staging PHP container only. SELECT/metadata only, no model.
if (PHP_SAPI !== 'cli' || getenv('APP_ENV') !== 'staging' || getenv('P3_VYNX_ISOLATED') !== '1'
    || getenv('P3_DB_NAME') !== 'p3_synthetic') exit(90);
try {
    require '/vynx/backend/services/meow_read_http.php';
    $password = trim((string)file_get_contents('/p3-php-private/p3_app_password'));
    if (!preg_match('/^[A-Za-z0-9_+=\/.-]{32,128}$/D', $password)) throw new RuntimeException();
    $app = new PDO('mysql:unix_socket=/run/p3-db/mysql.sock;dbname=p3_synthetic;charset=utf8mb4',
        'p3_app', $password, [PDO::ATTR_ERRMODE=>PDO::ERRMODE_EXCEPTION, PDO::ATTR_TIMEOUT=>3]);
    if ($app->query('SELECT purpose FROM p3_fixture_marker WHERE id=1')->fetchColumn() !== 'P3_SYNTHETIC_ONLY_NOT_CUSTOMER_DATA') throw new RuntimeException();
    // The app needs DML only. Bootstrap metadata must already find every column/index.
    $appGrants = $app->query('SHOW GRANTS')->fetchAll(PDO::FETCH_COLUMN);
    $appDml = false;
    foreach ($appGrants as $grant) {
        if (preg_match('/^GRANT USAGE ON \*\.\* TO /D', $grant)) continue;
        if (!preg_match('/^GRANT (SELECT, INSERT, UPDATE, DELETE) ON `p3_synthetic`\.\* TO /D', $grant)
            || stripos($grant, 'WITH GRANT OPTION') !== false) throw new RuntimeException();
        $appDml = true;
    }
    if (!$appDml) throw new RuntimeException();
    [$gateway,$facade] = vynx_meow_read_factory();
    $actor = ['audience'=>'admin','subject'=>101,'permissions'=>['finance.view'],
        'tool_allowlist'=>['get_monthly_sales'],'request_id'=>'11111111-1111-4111-8111-111111111111',
        'conversation_id'=>'22222222-2222-4222-8222-222222222222'];
    $snapshot = $facade->read($actor, 'get_monthly_sales', ['month'=>'2026-11']);
    $report = $snapshot['data'] ?? [];
    if (empty($snapshot['available']) || ($report['count'] ?? null) !== 3 || ($report['amount'] ?? null) !== 225000
        || ($report['complete'] ?? null) !== false || ($report['scope'] ?? null) !== 'verified_live_vps') throw new RuntimeException();
    echo "PASS synthetic marker, restricted app grants, factory/read grants and report fixture; no model calls.\n";
} catch (Throwable $error) {
    fwrite(STDERR, "FAIL synthetic preflight (details suppressed; check isolated schema/socket/permissions).\n"); exit(1);
}
