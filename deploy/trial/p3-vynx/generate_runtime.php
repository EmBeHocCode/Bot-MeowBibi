<?php
// CLI only; creates NEW synthetic secrets/init SQL, never connects to a database.
if (PHP_SAPI !== 'cli') exit(90);
$args = getopt('', ['directory:', 'private-json:']);
$privateFile = $args['private-json'] ?? '';
if (!is_string($privateFile) || !is_file($privateFile) || is_link($privateFile)) {
    fwrite(STDERR, "Required: operator-private JSON containing synthetic values, never production credentials.\n"); exit(91);
}
try { $private = json_decode(file_get_contents($privateFile), true, 8, JSON_THROW_ON_ERROR); }
catch (Throwable $error) { fwrite(STDERR, "Invalid operator-private JSON.\n"); exit(91); }
$required = ['app_password','read_password','db_root_password','login_password','chat_key','read_key'];
foreach ($required as $name) {
    // A narrow alphabet keeps generated SQL/secret files unambiguous and safe.
    if (!is_array($private) || !is_string($private[$name] ?? null)
        || !preg_match('/^[A-Za-z0-9_+=\/.-]{32,128}$/D', $private[$name])) {
        fwrite(STDERR, "Synthetic values must be independent random hex/base64url strings, 32-128 characters.\n"); exit(91);
    }
}
if (count(array_unique(array_intersect_key($private, array_flip($required)))) !== count($required)) {
    fwrite(STDERR, "Synthetic secrets must be distinct.\n"); exit(91);
}
$destination = $args['directory'] ?? '';
if (!is_string($destination) || $destination === '' || file_exists($destination)
    || is_link($destination) || !is_dir(dirname($destination))) {
    fwrite(STDERR, "Choose a NEW private directory with an existing parent.\n"); exit(91);
}
$parent = realpath(dirname($destination));
if (!$parent || basename($destination) === '..' || basename($destination) === '.') exit(91);
umask(0077);
if (!mkdir($destination, 0700)) exit(92);
$destination = realpath($destination);
if (!$destination || dirname($destination) !== $parent) exit(92);
$write = static function (string $name, string $content) use ($destination): void {
    $handle = fopen($destination . '/' . $name, 'xb');
    if (!$handle || fwrite($handle, $content) !== strlen($content)) throw new RuntimeException('Private output failed');
    fclose($handle);
    if (DIRECTORY_SEPARATOR !== '\\' && !chmod($destination . '/' . $name, 0600)) throw new RuntimeException('Private mode failed');
};
$app = $private['app_password']; $read = $private['read_password'];
$write('p3_app_password', $app . "\n");
$write('p3_read_password', $read . "\n");
$write('p3_root_password', $private['db_root_password'] . "\n");
$write('MEOW_STAGING_CHAT_KEY', $private['chat_key'] . "\n");
$write('MEOW_READ_S2S_KEY', $private['read_key'] . "\n");
$sql = "-- OPERATOR MUST ASSERT p3_synthetic has ZERO tables before this import.\n";
$sql .= "CREATE DATABASE IF NOT EXISTS p3_synthetic CHARACTER SET utf8mb4;\nUSE p3_synthetic;\n";
$sql .= file_get_contents(__DIR__ . '/synthetic-schema.sql') . "\n";
$accounts = [];
foreach ([101=>'admin',102=>'staff',103=>'sp_admin',104=>'member',105=>'other'] as $id=>$role) {
    $username = 'p3_' . $role;
    $password = $private['login_password'];
    $hash = password_hash($password, PASSWORD_BCRYPT, ['cost'=>10]);
    $level = $role === 'other' ? 'admin' : $role;
    $sql .= "INSERT INTO users (id,username,password,name,level) VALUES ($id,'$username','$hash','Synthetic $role','$level');\n";
    $accounts[] = ['username'=>$username,'password'=>$password,'id'=>$id,'role'=>$level];
}
// Preseed the legacy runtime option so bootstrap needs neither INSERT nor DDL.
$sql .= "INSERT INTO options (`key`,value) VALUES ('sepay_webhook_api_key','" . bin2hex(random_bytes(32)) . "');\n";
$sql .= "CREATE USER 'p3_app'@'localhost' IDENTIFIED BY '$app';\n";
$sql .= "GRANT SELECT,INSERT,UPDATE,DELETE ON p3_synthetic.* TO 'p3_app'@'localhost';\n";
$sql .= "CREATE USER 'p3_read'@'localhost' IDENTIFIED BY '$read';\n";
foreach (['users','auth_sessions','vynx_ai_conversations','tbl_invoices','vps_checkout'] as $table) {
    $sql .= "GRANT SELECT ON p3_synthetic.`$table` TO 'p3_read'@'localhost';\n";
}
$write('00-p3-init.sql', $sql);
$write('fixture-accounts.json', json_encode($accounts, JSON_PRETTY_PRINT | JSON_THROW_ON_ERROR) . "\n");
echo "Created synthetic runtime files. No DB connection; no secrets printed.\n";
