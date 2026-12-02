<?php
// CLI/SYNTHETIC ONLY. No web bootstrap, credentials, model, DB server or network.
if (PHP_SAPI!=='cli' || count($argv)!==3 || getenv('P3_PRODUCTION_OFFLINE_TEST')!=='1') exit(90);
$site=realpath($argv[1]); $workspace=realpath($argv[2]);
if (!$site || !$workspace || !str_contains(str_replace('\\','/',$workspace),'/p3-production-vynx/runtime/')) exit(91);
date_default_timezone_set('Asia/Ho_Chi_Minh');
require $site.'/backend/services/functions.php';
require $site.'/backend/services/meow_ai.php';
$checks=0;
function check(bool $value): void { global $checks; if(!$value) throw new RuntimeException('Production test failed: '.($checks+1)); $checks++; }
function denied(callable $operation): void { try {$operation();} catch(Throwable $error){check(true);return;} check(false); }

putenv('MEOW_PRODUCTION_READ_ENABLED=0');
final class DisabledDb { public function site($key) { return '0'; } }
check(!function_exists('vynx_meow_production_selected'));
denied(static fn()=>vynx_ai_send(new DisabledDb(),['id'=>101,'level'=>'admin','banned'=>0],[]));
check(!class_exists('MeowReadGateway',false)); // Flag-off loads no P3 helpers.
require $site.'/backend/services/meow_production_read.php';
require $site.'/backend/services/meow_production_send.php';
foreach(['API_KEY','ADMIN_API_KEY','VYNX_MEOW_API_KEY','MEOW_STAGING_CHAT_KEY','MEOW_READ_S2S_KEY'] as $key) putenv($key.'=');
$env=['APP_ENV'=>'production','MEOW_PRODUCTION_READ_ENABLED'=>'1','MEOW_PRODUCTION_CHAT_KEY'=>str_repeat('a',64),
 'MEOW_PRODUCTION_READ_KEY'=>str_repeat('b',64),'MEOW_PRODUCTION_CHAT_URL'=>'https://bot.fixture.invalid/api/internal/vynx-production-read-chat',
 'VYNX_PRODUCTION_READ_ORIGIN'=>'https://vynx.fixture.invalid'];
foreach($env as $key=>$value) putenv($key.'='.$value);
check(vynx_meow_production_config()['origin']==='https://vynx.fixture.invalid');
foreach([['APP_ENV','staging'],['MEOW_PRODUCTION_READ_ENABLED','0'],['MEOW_PRODUCTION_READ_KEY',str_repeat('a',64)],
 ['MEOW_PRODUCTION_CHAT_KEY','short'],['MEOW_PRODUCTION_CHAT_URL','http://bot.fixture.invalid/api/internal/vynx-production-read-chat'],
 ['MEOW_PRODUCTION_CHAT_URL','https://bot.fixture.invalid/api/internal/vynx-read-chat'],
 ['MEOW_PRODUCTION_CHAT_URL','https://bot.fixture.invalid/api/internal/vynx-production-read-chat?x=1'],
 ['VYNX_PRODUCTION_READ_ORIGIN','https://user:pass@vynx.fixture.invalid'],['MEOW_PRODUCTION_CHAT_KEY',str_repeat('a',257)],
 ['MEOW_PRODUCTION_CHAT_KEY',str_repeat('a',32)."\n"]] as [$key,$value]) {
 putenv($key.'='.$value);denied(static fn()=>vynx_meow_production_config());putenv($key.'='.$env[$key]);
}
foreach(['API_KEY','ADMIN_API_KEY','VYNX_MEOW_API_KEY','MEOW_STAGING_CHAT_KEY','MEOW_READ_S2S_KEY'] as $key){
 putenv($key.'='.$env['MEOW_PRODUCTION_CHAT_KEY']);denied(static fn()=>vynx_meow_production_config());putenv($key.'=');
}
putenv('MEOW_STAGING_CHAT_ENABLED=1');putenv('MEOW_READ_TOOLS_ENABLED=1');
denied(static fn()=>vynx_meow_staging_prepare('admin',str_repeat('1',32),'csrf','',45)); // Even explicit stage flags cannot open production.
putenv('MEOW_STAGING_CHAT_ENABLED=0');putenv('MEOW_READ_TOOLS_ENABLED=0');
$server=['REMOTE_ADDR'=>'127.0.0.1','HTTP_HOST'=>'vynx.fixture.invalid','HTTP_X_VYNX_PRODUCTION_TLS'=>'https',
 'REQUEST_METHOD'=>'POST','HTTP_AUTHORIZATION'=>'Bearer '.$env['MEOW_PRODUCTION_READ_KEY']];
check(vynx_meow_production_gate($server)===200);
foreach(['REMOTE_ADDR'=>'8.8.8.8','HTTP_HOST'=>'attacker.invalid','HTTP_X_VYNX_PRODUCTION_TLS'=>'http','HTTP_AUTHORIZATION'=>'Bearer invalid'] as $key=>$value)
 check(vynx_meow_production_gate(array_replace($server,[$key=>$value]))===403);
check(vynx_meow_production_gate(array_replace($server,['REQUEST_METHOD'=>'GET']))===405);
check(!vynx_meow_production_proxy(['REMOTE_ADDR'=>'127.0.0.1','HTTP_HOST'=>'vynx.fixture.invalid','HTTP_X_FORWARDED_PROTO'=>'https']));
putenv('MEOW_PRODUCTION_READ_ENABLED=0');check(vynx_meow_production_gate($server)===404);putenv('MEOW_PRODUCTION_READ_ENABLED=1');
$grants=["GRANT USAGE ON *.* TO 'read'@'localhost'"];
foreach(['users','auth_sessions','vynx_ai_conversations','tbl_invoices','vps_checkout'] as $table)$grants[]="GRANT SELECT ON `fixture`.`$table` TO 'read'@'localhost'";
check(vynx_meow_production_grants($grants,'fixture'));
check(!vynx_meow_production_grants(array_slice($grants,0,4),'fixture'));
foreach(["GRANT SELECT ON `fixture`.`invoices` TO 'read'@'localhost'","GRANT SELECT ON `fixture`.* TO 'read'@'localhost'",
 "GRANT UPDATE ON `fixture`.`users` TO 'read'@'localhost'","GRANT SELECT ON `fixture`.`users` TO 'read'@'localhost' WITH GRANT OPTION"] as $bad)
 check(!vynx_meow_production_grants(array_merge($grants,[$bad]),'fixture'));

final class ReadPDO extends PDO {
 public int $reads=0; public int $business=0; public $onBusiness=null;
 public function prepare(string $query,array $options=[]):PDOStatement|false {
  $this->reads++;if(str_contains($query,'FROM tbl_invoices')){$this->business++;if($this->onBusiness)($this->onBusiness)();}
  return parent::prepare($query,$options);
 }
}
$pdo=new ReadPDO('sqlite:'.$workspace.'/synthetic.db');
$pdo->setAttribute(PDO::ATTR_ERRMODE,PDO::ERRMODE_EXCEPTION);
$pdo->sqliteCreateFunction('JSON_UNQUOTE',static fn($value)=>$value);
$pdo->sqliteCreateFunction('IF',static fn($test,$yes,$no)=>$test?$yes:$no);
$pdo->exec("CREATE TABLE users(id INTEGER PRIMARY KEY,level TEXT,banned INTEGER);
 CREATE TABLE auth_sessions(id INTEGER,user_id INTEGER,session_digest TEXT,revoked_at TEXT,expires_at TEXT,idle_expires_at TEXT);
 CREATE TABLE vynx_ai_conversations(id TEXT PRIMARY KEY,owner_id INTEGER,archived INTEGER,title TEXT,created_at TEXT,updated_at TEXT);
 CREATE TABLE vynx_ai_messages(id INTEGER PRIMARY KEY AUTOINCREMENT,conversation_id TEXT,speaker TEXT,content TEXT,status TEXT,created_at TEXT);
 CREATE TABLE tbl_invoices(id INTEGER PRIMARY KEY,user_id INTEGER,status TEXT,amount INTEGER,created_at TEXT);
 CREATE TABLE vps_checkout(invoice_id INTEGER UNIQUE,user_id INTEGER,amount INTEGER,status TEXT,operation TEXT,request_json TEXT,updated_at TEXT);
 INSERT INTO tbl_invoices VALUES(1,101,'paid',150000,'2026-11-01 00:00:00'),(2,101,'paid',50000,'2026-11-15 00:00:00'),(3,101,'paid',25000,'2026-11-30 23:59:59');
 INSERT INTO vps_checkout VALUES(1,101,150000,'paid','buy','{\"provider\":\"live\"}','2026-11-01 00:00:00'),(2,101,50000,'paid','renew','{\"provider\":\"live\"}','2026-11-15 00:00:00'),(3,101,25000,'paid','upgrade','{\"provider\":\"live\"}','2026-11-30 23:59:59')");
$sessionDir=$workspace.'/sessions';mkdir($sessionDir,0700);session_save_path($sessionDir);
$storeDir=$workspace.'/tickets';mkdir($storeDir,0700);
$store=new MeowReadTicketStore($storeDir,$site);
$db=new MeowReadDatabase($pdo);$identity=new MeowReadIdentity($db);$facade=new MeowReadFacade($db);
$opens=0;
$services=static function()use($identity,$facade,&$opens){$opens++;return[$identity,$facade];};
$new=static fn()=>new MeowProductionGateway($store,$services);
$actor=['id'=>101,'level'=>'admin','banned'=>0];$room=str_repeat('1',32);
$reset=static function(string $role='admin')use($pdo,$room,$store){
 if(session_status()===PHP_SESSION_ACTIVE)session_write_close();
 session_id('p3-test-'.bin2hex(random_bytes(8)));session_start();
 $_SESSION=['csrf_token'=>'fixture-csrf','auth_user_id'=>101,'auth_session_id'=>101,'user'=>'p3_admin'];
 $pdo->exec('DELETE FROM users;DELETE FROM auth_sessions;DELETE FROM vynx_ai_conversations;DELETE FROM vynx_ai_messages');
 $pdo->prepare('INSERT INTO users VALUES(101,?,0)')->execute([$role]);
 $expires=date('Y-m-d H:i:s',time()+3600);
 $pdo->prepare('INSERT INTO auth_sessions VALUES(101,101,?,NULL,?,?)')->execute([hash('sha256',session_id()),$expires,$expires]);
 $pdo->prepare('INSERT INTO vynx_ai_conversations VALUES(?,101,0,?,?,?)')->execute([$room,'Fixture',date('Y-m-d H:i:s'),date('Y-m-d H:i:s')]);
 $store->change(static function(&$state){$state=[];});
};
$request=static fn($token)=>['delegation'=>$token,'request_id'=>'11111111-1111-4111-8111-111111111111',
 'conversation_id'=>'22222222-2222-4222-8222-222222222222','tool'=>'get_monthly_sales','input'=>['month'=>'2026-11']];
$fake=$request(str_repeat('f',64));$before=$pdo->reads;$openBefore=$opens;
foreach(['list_public_plans','list_my_vps','get_my_vps_status','delete_vps','get_monthly_sales '] as $tool){
 $bad=array_replace($fake,['tool'=>$tool]);[$status]=vynx_meow_production_dispatch('read',json_encode($bad),$new);check($status===403);
}
foreach([['month'=>'2026-13'],['month'=>'2026-11','sql'=>'SELECT * FROM users'],['month'=>202611],[]] as $input){
 [$status]=vynx_meow_production_dispatch('read',json_encode(array_replace($fake,['input'=>$input])),$new);check($status===400);
}
check($pdo->reads===$before && $opens===$openBefore);
[$status]=vynx_meow_production_dispatch('read',str_repeat('x',8193),$new);check($status===413);
foreach(['null','{}','[]','{'] as $body){[$status]=vynx_meow_production_dispatch('consume',$body,$new);check($status===400);}

foreach(['admin','staff','sp_admin'] as $role){
 $reset($role);$gateway=$new();$account=['id'=>101,'level'=>$role,'banned'=>0];
 check(vynx_ai_access('POST',$account,['csrf_token'=>'fixture-csrf'],'fixture-csrf')===200);
 $ticket=$gateway->issue($account,$room,'fixture-csrf');$consumed=$gateway->consume($ticket);
 check($consumed['actor']['permissions']===['finance.view']);check($consumed['actor']['tool_allowlist']===['get_monthly_sales']);
 $read=['delegation'=>$consumed['delegation'],'request_id'=>$ticket['request_id'],'conversation_id'=>$ticket['conversation_id'],
  'tool'=>'get_monthly_sales','input'=>['month'=>'2026-11']];
 $snapshot=$gateway->read($read);check($snapshot['available'] && $snapshot['data']['count']===3 && $snapshot['data']['amount']===225000);
 $gateway->delivered($ticket);denied(static fn()=>$gateway->consume($ticket));
}
check(vynx_ai_access('POST',[],['csrf_token'=>'fixture-csrf'],'fixture-csrf')===401);
check(vynx_ai_access('POST',$actor,['csrf_token'=>'wrong'],'fixture-csrf')===403);
$reset('member');denied(static fn()=>$new()->issue(['id'=>101,'level'=>'member','banned'=>0],$room,'fixture-csrf'));
$reset();$pdo->exec('UPDATE users SET banned=1');denied(static fn()=>$new()->issue($actor,$room,'fixture-csrf'));
$reset();denied(static fn()=>$new()->issue($actor,str_repeat('9',32),'fixture-csrf'));
$reset();denied(static fn()=>$new()->issue($actor,$room,'wrong'));
$before=$pdo->reads;$openBefore=$opens;denied(static fn()=>$new()->issue($actor,$room,'wrong'));check($pdo->reads===$before&&$opens===$openBefore);
putenv('MEOW_PRODUCTION_READ_ENABLED=0');
[$status]=vynx_meow_production_dispatch('read',json_encode($fake),$new);check($status===503);
putenv('MEOW_PRODUCTION_READ_ENABLED=1');

foreach(['channel','finance','expires'] as $failure){
 $reset();$gateway=$new();$ticket=$gateway->issue($actor,$room,'fixture-csrf');
 $store->change(static function(&$state)use($failure){foreach($state as &$row){
  if($failure==='channel'){$row['binding']['channel']='support';$row['binding']['room']=str_repeat('1',64);$row['actor']['audience']='customer';}
  if($failure==='finance')$row['actor']['permissions']=['catalog.public.read'];
  if($failure==='expires')$row['expires_at']=0;
 }});
 $before=$pdo->reads;$openBefore=$opens;denied(static fn()=>$new()->consume($ticket));check($pdo->reads===$before && $opens===$openBefore);
}
foreach(['consume','read','delivery'] as $point){foreach(['revoke','role','owner','archive','session_digest','session_expiry','idle_expiry','banned'] as $change){
 $reset();$gateway=$new();$ticket=$gateway->issue($actor,$room,'fixture-csrf');$consumed=null;
 if($point!=='consume')$consumed=$gateway->consume($ticket);
 if($point==='delivery')$gateway->read(['delegation'=>$consumed['delegation'],'request_id'=>$ticket['request_id'],'conversation_id'=>$ticket['conversation_id'],'tool'=>'get_monthly_sales','input'=>['month'=>'2026-11']]);
 $mutation=['revoke'=>"UPDATE auth_sessions SET revoked_at='revoked'",'role'=>"UPDATE users SET level='member'",
  'owner'=>'UPDATE vynx_ai_conversations SET owner_id=999','archive'=>'UPDATE vynx_ai_conversations SET archived=1',
  'session_digest'=>"UPDATE auth_sessions SET session_digest='wrong'",'session_expiry'=>"UPDATE auth_sessions SET expires_at='2000-01-01 00:00:00'",
  'idle_expiry'=>"UPDATE auth_sessions SET idle_expires_at='2000-01-01 00:00:00'",'banned'=>'UPDATE users SET banned=1'][$change];$pdo->exec($mutation);
 $business=$pdo->business;
 if($point==='consume')denied(static fn()=>$gateway->consume($ticket));
 elseif($point==='read')denied(static fn()=>$gateway->read(['delegation'=>$consumed['delegation'],'request_id'=>$ticket['request_id'],'conversation_id'=>$ticket['conversation_id'],'tool'=>'get_monthly_sales','input'=>['month'=>'2026-11']]));
 else denied(static fn()=>$gateway->delivered($ticket));
 check($pdo->business===$business);
}}
$reset();$gateway=$new();$ticket=$gateway->issue($actor,$room,'fixture-csrf');
denied(static fn()=>$gateway->consume(array_replace($ticket,['conversation_id'=>'33333333-3333-4333-8333-333333333333'])));
$reset();$gateway=$new();$ticket=$gateway->issue($actor,$room,'fixture-csrf');$consumed=$gateway->consume($ticket);
$read=['delegation'=>$consumed['delegation'],'request_id'=>$ticket['request_id'],'conversation_id'=>$ticket['conversation_id'],'tool'=>'get_monthly_sales','input'=>['month'=>'2026-11']];
$pdo->onBusiness=static fn()=>$pdo->exec("UPDATE users SET level='member'");$business=$pdo->business;
denied(static fn()=>$gateway->read($read));check($pdo->business===$business+1);$pdo->onBusiness=null;
$reset();$gateway=$new();$ticket=$gateway->issue($actor,$room,'fixture-csrf');$consumed=$gateway->consume($ticket);
$read=['delegation'=>$consumed['delegation'],'request_id'=>$ticket['request_id'],'conversation_id'=>$ticket['conversation_id'],'tool'=>'get_monthly_sales','input'=>['month'=>'2026-11']];
for($i=0;$i<6;$i++)check($gateway->read($read)['available']);
$business=$pdo->business;denied(static fn()=>$gateway->read($read));check($pdo->business===$business);
$reset();$gateway=$new();$ticket=$gateway->issue($actor,$room,'fixture-csrf');$consumed=$gateway->consume($ticket);
$read=['delegation'=>$consumed['delegation'],'request_id'=>$ticket['request_id'],'conversation_id'=>$ticket['conversation_id'],'tool'=>'get_monthly_sales','input'=>['month'=>'2026-11']];
$pdo->onBusiness=static function(){throw new PDOException('synthetic-private-database-error');};
$unavailable=$gateway->read($read);check(!$unavailable['available']&&$unavailable['data']===null);check(!str_contains(json_encode($unavailable),'synthetic-private-database-error'));$pdo->onBusiness=null;
$reset();$gateway=$new();$GLOBALS['p3_test_gateway']=$gateway;
$factoryPath=$workspace.'/private-test-factory.php';file_put_contents($factoryPath,'<?php return static fn()=>$GLOBALS["p3_test_gateway"];');
putenv('MEOW_PRODUCTION_FACTORY_FILE='.$factoryPath);$storeBefore=file_get_contents($storeDir.'/meow-read-tickets.json');
check(vynx_meow_production_ready());check(file_get_contents($storeDir.'/meow-read-tickets.json')===$storeBefore); // GET readiness issues no ticket.
putenv('MEOW_PRODUCTION_FACTORY_FILE='.$site.'/backend/services/functions.php');check(!vynx_meow_production_ready());
putenv('MEOW_PRODUCTION_FACTORY_FILE='.$factoryPath);file_put_contents($factoryPath,'<?php return static fn()=>[];');check(!vynx_meow_production_ready());
putenv('MEOW_PRODUCTION_FACTORY_FILE=/missing/production-factory.php');check(!vynx_meow_production_ready());

final class Writer {
 public int $transactions=0;public bool $failCommit=false;public $beforeFinal=null;
 public function __construct(private PDO $pdo){}
 public function site($key){return['meow_ai_enabled'=>'1','meow_ai_timeout'=>'45','meow_ai_max_message'=>'2000'][$key]??null;}
 public function query_safe($sql,$values=[]){
  if(preg_match("/^SHOW TABLES LIKE '([a-z_]+)'$/",$sql,$m)){$sql="SELECT name FROM sqlite_master WHERE type='table' AND name=?";$values=[$m[1]];}
  $sql=str_replace([' FOR UPDATE','NOW()','SELECT LAST_INSERT_ID() AS id'],['',"datetime('now')",'SELECT last_insert_rowid() AS id'],$sql);
  $sql=preg_replace("/DATE_SUB\(datetime\('now'\), INTERVAL (\d+) (SECOND|MINUTE)\)/","datetime('now','-$1 $2')",$sql);
  $stmt=$this->pdo->prepare($sql);$stmt->execute($values);return$stmt;
 }
 public function get_row_safe($sql,$values=[]){return$this->query_safe($sql,$values)->fetch(PDO::FETCH_ASSOC)?:[];}
 public function get_list_safe($sql,$values=[]){return$this->query_safe($sql,$values)->fetchAll(PDO::FETCH_ASSOC);}
 public function transaction($operation){$this->transactions++;if($this->transactions===2&&$this->beforeFinal)($this->beforeFinal)();
  $this->pdo->beginTransaction();try{$result=$operation($this);if($this->failCommit)throw new RuntimeException('Synthetic commit failure');$this->pdo->commit();return$result;}
  catch(Throwable $e){$this->pdo->rollBack();throw$e;}}
}
$reset();$writer=new Writer($pdo);$post=['id'=>$room,'message'=>'Monthly sales 2026-11','csrf_token'=>'wrong'];$before=$pdo->reads;
denied(static fn()=>vynx_meow_production_send($writer,$actor,$post));check($pdo->reads===$before);
$post['csrf_token']='fixture-csrf';$_SESSION['auth_user_id']=999;denied(static fn()=>vynx_meow_production_send($writer,$actor,$post));check($pdo->reads===$before);
$calls=0;
foreach(['success','revoked_delivery','revoked_commit','rollback','bad_ids','http_error','actions','unknownmode','oversize'] as $mode){
 $reset();$writer=new Writer($pdo);$gateway=$new();
 $transport=static function($url,$key,$body,$budget)use($mode,$gateway,$pdo,$writer,&$calls){
  $calls++;check(session_status()!==PHP_SESSION_ACTIVE);check($budget>0&&$budget<=45000);
  $request=json_decode($body,true,16,JSON_THROW_ON_ERROR);$ticket=$request['gateway'];
  $consumed=$gateway->consume($ticket);check($consumed['actor']['tool_allowlist']===['get_monthly_sales']);
  $snapshot=$gateway->read(['delegation'=>$consumed['delegation'],'request_id'=>$ticket['request_id'],'conversation_id'=>$ticket['conversation_id'],'tool'=>'get_monthly_sales','input'=>['month'=>'2026-11']]);check($snapshot['available']);
  if($mode==='revoked_delivery')$pdo->exec("UPDATE auth_sessions SET revoked_at='revoked'");
  if($mode==='revoked_commit')$writer->beforeFinal=static fn()=>$pdo->exec('UPDATE users SET banned=1');
  if($mode==='rollback')$writer->failCommit=true;
  if($mode==='http_error')return['status'=>503,'body'=>'upstream-private-error'];
  return['status'=>200,'body'=>json_encode(['success'=>true,'data'=>['reply'=>$mode==='oversize'?str_repeat('x',12001):'Synthetic verified reply','request_id'=>$mode==='bad_ids'?'wrong':$ticket['request_id'],
   'conversation_id'=>$ticket['conversation_id'],'actionsEnabled'=>$mode==='actions','mode'=>$mode==='unknownmode'?'mutating':'verified_read']])];
 };
 $dependencies=['factory'=>static fn()=>$gateway,'transport'=>$transport];
 $post=['id'=>$room,'message'=>'Monthly sales 2026-11','csrf_token'=>'fixture-csrf'];$beforeCalls=$calls;
 if($mode==='success')check(vynx_meow_production_send($writer,$actor,$post,$dependencies)['status']==='success');
 else denied(static fn()=>vynx_meow_production_send($writer,$actor,$post,$dependencies));
 check($calls===$beforeCalls+1); // No retry/fallback.
 $count=(int)$pdo->query("SELECT COUNT(*) FROM vynx_ai_messages WHERE speaker='assistant'")->fetchColumn();check($count===($mode==='success'?1:0));
 if($mode!=='success')check($pdo->query("SELECT status FROM vynx_ai_messages WHERE speaker='user'")->fetchColumn()==='failed');
}
if(session_status()===PHP_SESSION_ACTIVE)session_write_close();
echo "PASS $checks production PHP offline checks; transport stubs, synthetic SQLite only, zero providers.\n";
