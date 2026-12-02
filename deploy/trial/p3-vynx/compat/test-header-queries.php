<?php
// CLI source/query-capture verification only. No app bootstrap, DB or network.
if (PHP_SAPI !== 'cli' || count($argv) !== 2) exit(90);
$site = realpath($argv[1]);
if (!$site || !is_file($site . '/backend/services/classdb.php')) exit(91);
$checks = 0;
function header_check(bool $condition): void {
    global $checks;
    if (!$condition) throw new RuntimeException('Header compatibility check failed: ' . ($checks + 1));
    $checks++;
}
final class HeaderQueryRecorder {
    public array $queries = [];
    public function get_row(string $sql): array {
        header_check((bool)preg_match('/^\s*SELECT\b/i', $sql));
        $this->queries[] = $sql;
        return ['total'=>5, 'total_amount'=>0];
    }
}
// These helpers are the ORIGINAL frozen files, not copied implementations.
require $site . '/backend/services/functions.php';
require $site . '/backend/services/classdb.php';
$db = new HeaderQueryRecorder();
header_check((string)usersTotal() === '5');
header_check((string)revenueDayTotal() === '0');
header_check(count($db->queries) === 2);
header_check((bool)preg_match('/COUNT\(id\).*FROM users/s', $db->queries[0]));
$income = $db->queries[1];
header_check(str_contains($income, 'SUM(amount) FROM invoices'));
header_check(str_contains($income, 'FROM_UNIXTIME(create_time)'));
header_check(str_contains($income, 'SUM(price) FROM cards'));
header_check(str_contains($income, "status = 'completed'"));
header_check(str_contains($income, 'DATE(update_date) = CURDATE()'));
header_check(!str_contains($income, 'tbl_invoices'));

$patch = file_get_contents(__DIR__ . '/20261202-console-header-v1.sql');
$withoutComments = preg_replace('/^--[^\r\n]*$/m', '', $patch);
$statements = array_values(array_filter(array_map('trim', explode(';', $withoutComments))));
header_check(count($statements) === 2);
foreach (['invoices','cards'] as $index=>$table) {
    header_check(str_starts_with($statements[$index], 'CREATE TABLE `p3_synthetic`.`' . $table . '`'));
    header_check(str_contains($statements[$index], 'PRIMARY KEY (`id`)'));
}
header_check(!preg_match('/\b(?:DROP|DELETE|TRUNCATE|UPDATE|INSERT|ALTER|GRANT|REVOKE)\b/i', $withoutComments));
header_check(!str_contains($withoutComments, 'IF NOT EXISTS'));
header_check(!str_contains($withoutComments, 'tbl_invoices'));
foreach (['amount','create_time','price','status','update_date'] as $column) header_check(str_contains($withoutComments, '`' . $column . '`'));

$files = [
    'frontend/layouts/admin/header.php', 'frontend/layouts/admin/sidebar.php',
    'frontend/layouts/admin/footer.php', 'frontend/pages/admin/meow-ai.php',
    'frontend/components/ui-sounds.php', 'frontend/components/list-navigation.php',
    'frontend/components/notification-bell.php', 'frontend/components/presentation-banner.php',
    'backend/services/admin_feedback.php'
];
foreach ($files as $name) {
    $source = file_get_contents($site . '/' . $name);
    header_check(is_array(token_get_all($source, TOKEN_PARSE)));
    if (!str_ends_with($name, '/header.php')) {
        // Render dependencies contain options reads/session/HTML, not direct SQL.
        header_check(!preg_match('/->(?:query|get_row|get_list|query_safe|get_row_safe|get_list_safe)\s*\(/', $source));
    }
}
$header = file_get_contents($site . '/frontend/layouts/admin/header.php');
header_check(str_contains($header, 'usersTotal()'));
header_check(str_contains($header, 'revenueDayTotal()'));
header_check(!preg_match('/->(?:query|get_row|get_list|query_safe|get_row_safe|get_list_safe)\s*\(/', $header));
echo "PASS $checks frozen header source/query-capture checks. No MySQL, render, HTTPS or model test performed.\n";
