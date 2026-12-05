<?php
declare(strict_types=1);
if (PHP_SAPI!=='cli' || PHP_OS_FAMILY!=='Windows' || count($argv)!==3
    || !in_array($argv[1],['--check','--once'],true) || !preg_match('/^[a-f0-9]{64}$/D',$argv[2])) exit(90);
$db=null;$lock=null;$apiRequests=0;
try {
    $dir=str_replace('\\','/',(string)realpath(__DIR__));$root='C:/Sites/VynxCloud';
    if (!preg_match('~^C:/Sites/VynxCloud-secrets/ticket-deep-[a-f0-9]{12}$~D',$dir)) throw new DomainException('Private deep worker required');
    $raw=file_get_contents($dir.'/manifest.json');
    if (strlen($raw)>65536 || !hash_equals($argv[2],hash('sha256',$raw))) throw new DomainException('Worker manifest changed');
    $manifest=json_decode($raw,true,16,JSON_THROW_ON_ERROR);
    $names=['worker.php','cycle.php','orchestrator.php','policy.php','provider.php','transport.php','minimizer.php','knowledge.php','context-contract.php',
        'baseline/identity.php','baseline/policy.php','scanner.php','state.php','metadata-parser.php',
        'lib/ticket_auto.php','lib/ticket_business_context.php','lib/ticket_workflow_business.php','lib/ticket_console_reply.php','lib/admin_permissions.php','lib/notifications.php'];
    $production=['backend/services/db.php','backend/services/basjoo_trial.php','backend/services/basjoo_navigation.json',
        'backend/services/ticket_console_reply.php','backend/services/ticket_workflow_business.php','backend/services/admin_permissions.php','backend/services/notifications.php',
        'backend/services/commerce.php','backend/services/commerce_payment.php','backend/services/commerce_fulfillment.php',
        'backend/services/commerce_provider.php','backend/services/commerce_preorder.php','backend/services/vps_health.php'];
    if (array_keys($manifest)!==['schemaVersion','scope','modelsEnabled','privateFiles','productionFiles','adapterManifestSha256','baselineManifestSha256']
        || ($manifest['schemaVersion'] ?? null)!==1 || ($manifest['scope'] ?? null)!=='ticket_deep_all_new'
        || !is_bool($manifest['modelsEnabled'] ?? null) || array_keys($manifest['privateFiles'] ?? [])!==$names
        || array_keys($manifest['productionFiles'] ?? [])!==$production) throw new DomainException('Closed deep manifest required');
    foreach ([$dir=>$manifest['privateFiles'],$root=>$manifest['productionFiles']] as $base=>$files) {
        foreach ($files as $relative=>$pin) {
            $path=$base.'/'.$relative;
            if (!is_string($pin) || !preg_match('/^[a-f0-9]{64}$/D',$pin) || is_link($path)
                || str_replace('\\','/',(string)realpath($path))!==$path || !hash_equals($pin,hash_file('sha256',$path))) {
                throw new DomainException('Reviewed source changed');
            }
        }
    }
    require $dir.'/metadata-parser.php';require $dir.'/lib/admin_permissions.php';require $dir.'/lib/notifications.php';
    require $dir.'/lib/ticket_business_context.php';require $dir.'/baseline/identity.php';
    require $dir.'/cycle.php';require $dir.'/transport.php';require $dir.'/scanner.php';require $dir.'/state.php';
    $read=static function()use($dir):?array{
        $path=$dir.'/config.json';
        if (!is_file($path) || is_link($path) || filesize($path)>4096 || (lstat($path)['nlink'] ?? 0)!==1) return null;
        return json_decode(file_get_contents($path),true,8,JSON_THROW_ON_ERROR);
    };
    $config=vynx_ticket_auto_config($read);
    if ($argv[1]==='--check' || $config===null) {
        echo json_encode(['status'=>'PASS','enabled'=>$config!==null,'modelsEnabled'=>$manifest['modelsEnabled'],
            'scope'=>'ticket_deep_all_new','sourcePinsVerified'=>33,'databaseQueries'=>0,'modelCalls'=>0,'writes'=>0]).PHP_EOL;
        exit(0);
    }
    $lockPath=$dir.'/worker.lock';
    if (is_link($lockPath)) throw new DomainException('Invalid private worker lock');
    $lock=fopen($lockPath,'c+b');
    if (!$lock || !flock($lock,LOCK_EX|LOCK_NB)) {echo "{\"status\":\"busy\",\"aiApiRequests\":0}\n";exit(0);}
    $cursorFile=$dir.'/cursor.json';
    if (!is_file($cursorFile) || is_link($cursorFile) || filesize($cursorFile)>1024 || (lstat($cursorFile)['nlink'] ?? 0)!==1) throw new DomainException('Private cursor unavailable');
    $cursorRaw=file_get_contents($cursorFile);$cursor=json_decode($cursorRaw,true,8,JSON_THROW_ON_ERROR);
    $digest=vynx_ticket_auto_config_digest($config);
    if (array_keys($cursor)!==['schemaVersion','configuration','cursor'] || $cursor['schemaVersion']!==1
        || !hash_equals($digest,$cursor['configuration']) || !is_int($cursor['cursor'])) throw new DomainException('Unknown cursor writer');
    $started=hrtime(true);$remaining=static fn():float=>35-(hrtime(true)-$started)/1e9;
    $credentials=connection_constants($root.'/config.php');
    foreach ($credentials as $name=>$value) {if(defined($name))throw new DomainException('Unexpected connection constant');define($name,$value);}
    unset($credentials,$name,$value);
    require $root.'/backend/services/db.php';$db=new DB();
    $db->query_safe('SET SESSION TRANSACTION ISOLATION LEVEL READ COMMITTED');
    $db->query_safe('SET NAMES utf8mb4');$db->query_safe('SET SESSION innodb_lock_wait_timeout=2');$db->query_safe('SET SESSION max_statement_time=2');
    $clock=$db->get_row_safe('SET STATEMENT max_statement_time=2 FOR SELECT `value` FROM options WHERE `key`=?',['timezone']);
    if (!in_array($clock['value'] ?? null,DateTimeZone::listIdentifiers(DateTimeZone::ALL_WITH_BC),true)) throw new DomainException('Website clock unavailable');
    date_default_timezone_set($clock['value']);$db->query_safe('SET time_zone = ?',[date('P')]);
    $reload=static function()use($read,$db,$remaining):?array{
        if ($remaining()<1) throw new DomainException('Cycle budget expired');
        $config=$read();if(!is_array($config) || ($config['enabled'] ?? false)!==true)return null;
        $rows=$db->get_list_safe("SET STATEMENT max_statement_time=2 FOR SELECT `key`,`value` FROM options WHERE `key` IN ('meow_ai_enabled','meow_support_ai_enabled')");
        $flags=[];foreach($rows as $row)$flags[$row['key']]=$row['value'];
        return ($flags['meow_ai_enabled'] ?? '')==='1' && ($flags['meow_support_ai_enabled'] ?? '')==='1'?$config:null;
    };
    $live=vynx_ticket_auto_config($reload);
    if ($live===null) {echo "{\"status\":\"disabled\",\"aiApiRequests\":0}\n";exit(0);}
    if (!hash_equals($digest,vynx_ticket_auto_config_digest($live))) throw new DomainException('Configuration changed');
    $generate=static function(string $prompt,array $envelope)use($root,$remaining,&$apiRequests):string{
        if ($remaining()<10) throw new DomainException('Insufficient remaining provider budget');
        require_once $root.'/backend/services/basjoo_trial.php';
        $config=vynx_basjoo_trial_config();
        return vynx_ticket_deep_transport($prompt,$envelope,$config,
            static function($payload,$timeout)use(&$apiRequests){$apiRequests++;return vynx_basjoo_trial_http($payload,$timeout);},
            static fn($cfg,$actor)=>vynx_basjoo_support_reserve($cfg,vynx_basjoo_trial_directory().'/support-usage.json',vynx_basjoo_support_customer($actor,$cfg)));
    };
    $attempts=0;
    $out=vynx_ticket_all_scan($db,$live,$cursor['cursor'],static function(int $id)use($db,$reload,$generate,$manifest,&$attempts):array{
        $out=vynx_ticket_deep_cycle($db,$reload,$id,$generate,$manifest['modelsEnabled']);
        $attempts+=(int)($out['providerAttempts'] ?? 0);return $out;
    },$remaining);
    $current=vynx_ticket_auto_config($read);
    if ($current===null || !hash_equals($digest,vynx_ticket_auto_config_digest($current))) throw new DomainException('Configuration changed before cursor save');
    $cursor['cursor']=$out['cursor'];vynx_ticket_all_save_cursor($cursorFile,$cursorRaw,$cursor);
    unset($out['modelCalls']);$out['scope']='ticket_deep_all_new';$out['providerAttempts']=$attempts;$out['aiApiRequests']=$apiRequests;
    $out['elapsedMs']=(int)((hrtime(true)-$started)/1e6);echo json_encode($out,JSON_THROW_ON_ERROR).PHP_EOL;
} catch (Throwable $error) {
    echo json_encode(['status'=>'unavailable','errorType'=>get_class($error),'retryAllowed'=>false,'aiApiRequests'=>$apiRequests,'secretsPrinted'=>false]).PHP_EOL;
    exit(1);
} finally {
    if ($db instanceof DB) $db->dis_connect();
    if (is_resource($lock)) {flock($lock,LOCK_UN);fclose($lock);}
}
