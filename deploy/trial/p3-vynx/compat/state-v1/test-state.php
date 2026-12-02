<?php
// Offline unit/contract tests. Uses SQLite-memory factory fixtures, NOT MySQL.
if (PHP_SAPI !== 'cli' || count($argv) !== 2) exit(90);
$site = realpath($argv[1]);
if (!$site || !is_file($site . '/backend/services/meow_ai.php')) exit(91);
require $site . '/backend/services/functions.php';
require $site . '/backend/services/meow_ai.php';
require $site . '/backend/services/support_ai.php';
require __DIR__ . '/staging-state-payload.php';
if (!function_exists('vynx_url')) { function vynx_url($path): string { return (string)$path; } }
$_SERVER['DOCUMENT_ROOT'] = $site;
$checks = 0;
function state_check(bool $condition): void {
    global $checks;
    if (!$condition) throw new RuntimeException('State adapter check failed: ' . ($checks + 1));
    $checks++;
}
$env = ['APP_ENV'=>'staging','P3_VYNX_ISOLATED'=>'1','MEOW_STAGING_CHAT_ENABLED'=>'1','MEOW_READ_TOOLS_ENABLED'=>'1',
    'MEOW_STAGING_CHAT_KEY'=>str_repeat('a',64),'MEOW_READ_S2S_KEY'=>str_repeat('b',64),
    'MEOW_STAGING_CHAT_URL'=>'https://p3.api.invalid:9443/api/internal/vynx-read-chat',
    'API_KEY'=>'','ADMIN_API_KEY'=>'','VYNX_MEOW_API_KEY'=>''];
state_check(p3_staging_config_valid($env));
foreach ([['APP_ENV','production'],['APP_ENV','test'],['P3_VYNX_ISOLATED','0'],['MEOW_STAGING_CHAT_ENABLED','0'],
    ['MEOW_READ_TOOLS_ENABLED','0'],['MEOW_STAGING_CHAT_KEY',''],['MEOW_STAGING_CHAT_KEY',str_repeat('a',31)],
    ['MEOW_STAGING_CHAT_KEY',str_repeat('a',257)],['MEOW_READ_S2S_KEY',str_repeat('a',64)],
    ['MEOW_READ_S2S_KEY',str_repeat('b',32)."\n"],['API_KEY',str_repeat('a',64)],
    ['ADMIN_API_KEY',str_repeat('b',64)],['VYNX_MEOW_API_KEY',str_repeat('a',64)],
    ['MEOW_STAGING_CHAT_URL','http://p3.api.invalid/api/internal/vynx-read-chat'],
    ['MEOW_STAGING_CHAT_URL','https://p3.api.invalid/api/web-chat'],
    ['MEOW_STAGING_CHAT_URL','https://p3.api.invalid/api/internal/vynx-read-chat?x=1'],
    ['MEOW_STAGING_CHAT_URL','https://p3.api.invalid/api/internal/vynx-read-chat#x'],
    ['MEOW_STAGING_CHAT_URL','https://user:pass@p3.api.invalid/api/internal/vynx-read-chat'],
    ['MEOW_STAGING_CHAT_URL','/api/internal/vynx-read-chat']] as [$name,$value]) {
    state_check(!p3_staging_config_valid(array_replace($env, [$name=>$value])));
}
state_check(p3_staging_config_valid(array_replace($env, ['MEOW_STAGING_CHAT_KEY'=>str_repeat('c',32),'MEOW_READ_S2S_KEY'=>str_repeat('d',256)])));
foreach ($env as $name=>$value) putenv($name . '=' . $value);
putenv('MEOW_READ_FACTORY_FILE=/nonexistent/p3-read-factory.php');
state_check(!p3_staging_configuration_ready());
putenv('MEOW_READ_FACTORY_FILE=' . $site . '/backend/services/functions.php');
state_check(!p3_staging_configuration_ready()); // Actual private-path rejection.

$runtime = dirname(__DIR__,2) . '/runtime';
if (!is_dir($runtime) && !mkdir($runtime,0700)) exit(92);
$private = $runtime . '/state-test-' . bin2hex(random_bytes(8));
if (!mkdir($private,0700)) exit(92);
$factory = $private . '/factory.php';
try {
    file_put_contents($factory, "<?php return static function () { throw new RuntimeException('synthetic-private-grant-error'); };\n");
    putenv('MEOW_READ_FACTORY_FILE=' . $factory);
    state_check(!p3_staging_configuration_ready());
    file_put_contents($factory, '<?php return static fn()=>[];');
    state_check(!p3_staging_configuration_ready()); // Original loader rejects bad types.
    $code = '<?php return static function () { $pdo = new PDO("sqlite::memory:"); $db = new MeowReadDatabase($pdo);'
        . 'return [new MeowReadGateway(new MeowReadTicketStore(' . var_export($private,true) . ',' . var_export($site,true)
        . '),new MeowReadIdentity($db)),new MeowReadFacade($db)]; };';
    file_put_contents($factory, $code);
    $before = scandir($private);
    state_check(p3_staging_configuration_ready());
    state_check(scandir($private) === $before); // No ticket, lock or scratch writes.
    putenv('MEOW_STAGING_CHAT_ENABLED=0');
    state_check(!p3_staging_configuration_ready());
    putenv('MEOW_STAGING_CHAT_ENABLED=1');

    final class StateFixtureDb {
        public function site(string $key) {
            return ['meow_ai_enabled'=>'1','meow_ai_timeout'=>'45','meow_ai_max_message'=>'2000',
                    'meow_ai_fast'=>'0','meow_support_ai_enabled'=>'0'][$key] ?? null;
        }
        public function get_row_safe(string $sql, array $parameters = []) {
            if (in_array($sql, ["SHOW TABLES LIKE 'vynx_ai_conversations'", "SHOW TABLES LIKE 'vynx_ai_messages'"],true)) return ['table'=>'fixture'];
            if (str_starts_with($sql,'SHOW TABLES LIKE ')) return false;
            throw new RuntimeException('Unexpected fixture query');
        }
    }
    $db = new StateFixtureDb();
    state_check(vynx_ai_access('GET', [], [], '') === 401);
    foreach (['member','ai_bot'] as $role) state_check(vynx_ai_access('GET',['id'=>1,'level'=>$role,'banned'=>0],[],'') !== 200
        || !vynx_ai_action_access(['id'=>1,'level'=>$role,'banned'=>0],'state','GET'));
    state_check(vynx_ai_access('GET',['id'=>1,'level'=>'admin','banned'=>1],[],'') === 403);
    foreach (['admin','staff','sp_admin'] as $index=>$role) {
        $actor = ['id'=>$index+101,'level'=>$role,'banned'=>0,'username'=>'p3_'.$role,'name'=>'Synthetic '.$role,'avatar'=>''];
        state_check(vynx_ai_access('GET',$actor,[],'') === 200);
        state_check(vynx_ai_action_access($actor,'state','GET'));
        $result = p3_staging_state_payload($db,$actor);
        $manage = vynx_ai_can($actor,'system.write');
        state_check($result['can_manage'] === $manage);
        state_check($result['configured'] === true && $result['storage_ready'] === true);
        state_check($result['settings'] === ($manage ? vynx_ai_settings($db)
            : array_intersect_key(vynx_ai_settings($db),array_flip(['enabled','max_message']))));
        state_check($result['participants'] === vynx_ai_participants($db,$actor));
        state_check(array_key_exists('duty',$result) === $manage);
        if ($manage) state_check($result['duty'] === vynx_support_duty($db,(int)$actor['id']));
        $keys = array_keys($result); sort($keys);
        $expected = ['status','can_manage','settings','configured','storage_ready','participants'];
        if ($manage) $expected[] = 'duty'; sort($expected);
        state_check($keys === $expected);
        foreach (['synthetic-private-grant-error',$factory,$env['MEOW_STAGING_CHAT_KEY'],$env['MEOW_READ_S2S_KEY']] as $secret) {
            state_check(!str_contains(json_encode($result),$secret));
        }
    }
    putenv('MEOW_READ_FACTORY_FILE=/nonexistent/p3-read-factory.php');
    state_check(p3_staging_state_payload($db,['id'=>101,'level'=>'admin','banned'=>0,'username'=>'p3_admin'])['configured'] === false);
    state_check(scandir($private) === $before);
} finally {
    // Only the named file and directory created by this test are removed.
    if (is_file($factory)) unlink($factory);
    if (is_dir($private)) rmdir($private);
}

$router = str_replace("\r\n", "\n", file_get_contents(__DIR__ . '/router.php'));
$original = str_replace("\r\n", "\n", file_get_contents(dirname($site) . '/entry/router.php'));
$branch = "    if (\$method === 'GET' && \$action === 'state') { require __DIR__ . '/staging-state.php'; exit; }\n";
state_check(substr_count($router,$branch) === 1);
state_check(str_replace($branch,'',$router) === $original);
$handler = file_get_contents(__DIR__ . '/staging-state.php');
foreach (["vynx_ai_access('GET'", "vynx_ai_action_access(\$data_user, 'state', 'GET')",
    'Cache-Control: no-store, private','X-Content-Type-Options: nosniff','/vynx/backend/bootstrap/init.php'] as $needle) state_check(str_contains($handler,$needle));
foreach (['staging-readiness.php','staging-state-payload.php','staging-state.php','router.php'] as $name) {
    $source = file_get_contents(__DIR__ . '/' . $name);
    state_check(is_array(token_get_all($source,TOKEN_PARSE)));
    foreach (['vynx_meow_read_issue_for_current_chat(', 'issueCurrent(', 'curl_exec(', 'curl_init(', 'vynx_meow_staging_prepare('] as $forbidden) state_check(!str_contains($source,$forbidden));
}
echo "PASS $checks offline state-adapter checks; no MySQL/HTTPS/browser/model execution.\n";
