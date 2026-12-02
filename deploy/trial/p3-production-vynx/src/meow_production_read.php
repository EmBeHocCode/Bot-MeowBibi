<?php
// Explicit production entry point; shared staging gates remain unchanged/closed.
require_once __DIR__ . '/meow_staging_chat.php';

function vynx_meow_production_selected(): bool
{
    return getenv('MEOW_PRODUCTION_READ_ENABLED') === '1';
}

function vynx_meow_production_config(): array
{
    if (!vynx_meow_production_selected() || getenv('APP_ENV') !== 'production') throw new RuntimeException('Production read unavailable');
    $chat = (string)getenv('MEOW_PRODUCTION_CHAT_KEY'); $read = (string)getenv('MEOW_PRODUCTION_READ_KEY');
    if (!preg_match('/^[!-~]{32,256}$/D',$chat) || !preg_match('/^[!-~]{32,256}$/D',$read) || hash_equals($chat,$read)) throw new RuntimeException('Production read unavailable');
    foreach (['API_KEY','ADMIN_API_KEY','VYNX_MEOW_API_KEY','MEOW_STAGING_CHAT_KEY','MEOW_READ_S2S_KEY'] as $name) {
        $other = (string)getenv($name);
        if ($other !== '' && (hash_equals($chat,$other) || hash_equals($read,$other))) throw new RuntimeException('Production read unavailable');
    }
    $url = (string)getenv('MEOW_PRODUCTION_CHAT_URL'); $parts = parse_url($url);
    $origin = (string)getenv('VYNX_PRODUCTION_READ_ORIGIN'); $host = parse_url($origin);
    foreach ([$parts,$host] as $value) {
        if (!$value || ($value['scheme'] ?? '') !== 'https' || empty($value['host']) || strlen($value['host']) > 253
            || !preg_match('/^[a-z0-9.-]+$/Di',$value['host']) || filter_var($value['host'],FILTER_VALIDATE_IP)
            || isset($value['user']) || isset($value['pass']) || isset($value['query']) || isset($value['fragment'])) throw new RuntimeException('Production read unavailable');
    }
    if (($parts['path'] ?? '') !== '/api/internal/vynx-production-read-chat' || !in_array($host['path'] ?? '',['','/'],true)
        || strlen($url)>2048 || strlen($origin)>512) throw new RuntimeException('Production read unavailable');
    return ['url'=>$url,'chat_key'=>$chat,'read_key'=>$read,'origin'=>rtrim($origin,'/')];
}

function vynx_meow_production_proxy(array $server): bool
{
    $origin = parse_url((string)getenv('VYNX_PRODUCTION_READ_ORIGIN'));
    if (getenv('APP_ENV') !== 'production' || !$origin || ($origin['scheme'] ?? '') !== 'https' || empty($origin['host'])
        || isset($origin['user']) || isset($origin['pass']) || isset($origin['query']) || isset($origin['fragment'])
        || !in_array($origin['path'] ?? '',['','/'],true)
        || !in_array((string)($server['REMOTE_ADDR'] ?? ''),['127.0.0.1','::1'],true)
        || ($server['HTTP_X_VYNX_PRODUCTION_TLS'] ?? '') !== 'https') return false;
    $expected = strtolower($origin['host']) . (isset($origin['port']) && $origin['port'] !== 443 ? ':'.$origin['port'] : '');
    return hash_equals($expected,strtolower((string)($server['HTTP_HOST'] ?? '')));
}

function vynx_meow_production_keys(array $value, array $expected): void
{
    MeowReadGateway::keys($value,$expected);
}

/** Validate untrusted input BEFORE opening a factory/DB. */
function vynx_meow_production_request(string $operation, string $body): array
{
    if (strlen($body)>8192) throw new LengthException('Request rejected');
    if (!in_array($operation,['consume','read'],true)) throw new InvalidArgumentException('Request rejected');
    $value = json_decode($body,true,16,JSON_THROW_ON_ERROR);
    if (!is_array($value) || array_is_list($value)) throw new InvalidArgumentException('Request rejected');
    vynx_meow_production_keys($value,$operation==='consume'?['ticket','request_id','conversation_id']:['delegation','request_id','conversation_id','tool','input']);
    foreach (['request_id','conversation_id'] as $name) if (!MeowReadGateway::uuid($value[$name])) throw new InvalidArgumentException('Request rejected');
    $token = $value[$operation==='consume'?'ticket':'delegation'];
    if (!is_string($token) || !preg_match('/^[a-f0-9]{64}$/D',$token)) throw new DomainException('Request rejected');
    if ($operation==='read') {
        if ($value['tool'] !== 'get_monthly_sales') throw new DomainException('Request rejected');
        if (!is_array($value['input'])) throw new InvalidArgumentException('Request rejected');
        vynx_meow_production_keys($value['input'],['month']);
        vynx_sales_month($value['input']['month']);
    }
    return $value;
}

final class MeowProductionGateway
{
    private ?MeowReadGateway $gateway=null;
    private ?MeowReadFacade $facade=null;
    private $services;
    public function __construct(private MeowReadTicketStore $store, callable $services)
    { $this->services=$services; }
    public function verify(): void
    {
        if ($this->gateway!==null) return;
        $pair=($this->services)();
        if (!is_array($pair) || count($pair)!==2 || !$pair[0] instanceof MeowReadIdentity || !$pair[1] instanceof MeowReadFacade) throw new RuntimeException('Read services unavailable');
        $this->gateway=new MeowReadGateway($this->store,$pair[0]); $this->facade=$pair[1];
    }

    private function eligible(array $request, bool $delegated = false): void
    {
        // Trusted stored channel/initial permissions can be denied before identity SQL.
        // Current role/session/owner are STILL re-derived by the original gateway.
        $this->store->change(static function (&$state) use ($request,$delegated) {
            $row = null;
            if ($delegated) {
                foreach ($state as $candidate) if ($candidate['consumed'] && hash_equals((string)$candidate['delegation'],hash('sha256',$request['delegation']))) { $row=$candidate; break; }
            } else $row=$state[hash('sha256',$request['ticket'])] ?? null;
            if (!$row || $row['binding']['channel'] !== 'admin' || $row['actor']['audience'] !== 'admin'
                || !in_array('finance.view',$row['actor']['permissions'],true)
                || !in_array('get_monthly_sales',$row['actor']['tool_allowlist'],true)
                || $row['request_id'] !== $request['request_id'] || $row['conversation_id'] !== $request['conversation_id']
                || $row['expires_at'] <= (int)floor(microtime(true)*1000)) throw new DomainException('Request rejected');
        });
    }

    public function issue(array $actor, string $room, string $csrf): array
    {
        vynx_meow_production_config();
        if (!vynx_admin_can($actor,'ai.chat') || !vynx_admin_can($actor,'finance.view')
            || session_status()!==PHP_SESSION_ACTIVE || !is_string($_SESSION['csrf_token'] ?? null)
            || !hash_equals($_SESSION['csrf_token'],$csrf)
            || (int)($_SESSION['auth_user_id'] ?? 0)!==(int)($actor['id'] ?? 0)) throw new DomainException('Request rejected');
        $this->verify();
        $ticket = vynx_meow_read_issue_for_current_chat($this->gateway,'admin',$room,$csrf);
        $this->eligible($ticket);
        return $ticket;
    }
    public function consume(array $request): array
    {
        vynx_meow_production_config();
        $request=vynx_meow_production_request('consume',json_encode($request,JSON_THROW_ON_ERROR));
        $this->eligible($request);
        $this->verify();
        $result=$this->gateway->consume($request);
        if ($result['actor']['audience'] !== 'admin' || !in_array('finance.view',$result['actor']['permissions'],true)) throw new DomainException('Request rejected');
        $result['actor']['permissions']=['finance.view'];
        $result['actor']['tool_allowlist']=['get_monthly_sales'];
        return $result;
    }
    public function read(array $request): array
    {
        vynx_meow_production_config();
        $request=vynx_meow_production_request('read',json_encode($request,JSON_THROW_ON_ERROR));
        $this->eligible($request,true);
        $this->verify();
        return $this->gateway->read($request,$this->facade);
    }
    public function delivered(array $ticket): void
    { vynx_meow_production_config(); $this->eligible($ticket); $this->verify(); $this->gateway->assertDeliveredTicket($ticket); }
}

function vynx_meow_production_factory(): MeowProductionGateway
{
    $raw=(string)getenv('MEOW_PRODUCTION_FACTORY_FILE'); $path=realpath($raw); $root=realpath(dirname(__DIR__,2));
    if (!$path || !$root || !is_file($path) || is_link($raw)
        || str_starts_with(strtolower($path),strtolower($root.DIRECTORY_SEPARATOR))) throw new RuntimeException('Production factory unavailable');
    $factory=require $path;
    if (!is_callable($factory)) throw new RuntimeException('Production factory unavailable');
    $gateway=$factory();
    if (!$gateway instanceof MeowProductionGateway) throw new RuntimeException('Production factory unavailable');
    return $gateway;
}

function vynx_meow_production_ready(): bool
{
    try { vynx_meow_production_config(); vynx_meow_production_factory()->verify(); return true; }
    catch (Throwable $error) { return false; }
}

function vynx_meow_production_dispatch(string $operation, string $body, ?callable $factory = null): array
{
    try {
        vynx_meow_production_config();
        $request=vynx_meow_production_request($operation,$body);
        $gateway=$factory ? $factory() : vynx_meow_production_factory();
        if (!$gateway instanceof MeowProductionGateway) throw new RuntimeException('Factory unavailable');
        $result=$operation==='consume'?$gateway->consume($request):$gateway->read($request);
        if (strlen(json_encode($result,JSON_THROW_ON_ERROR))>65536) throw new RuntimeException('Response unavailable');
        return [200,$result];
    } catch (LengthException $error) { return [413,['error'=>'REQUEST_REJECTED']]; }
    catch (DomainException $error) { return [403,['error'=>'REQUEST_REJECTED']]; }
    catch (JsonException|InvalidArgumentException $error) { return [400,['error'=>'REQUEST_REJECTED']]; }
    catch (Throwable $error) { return [503,['error'=>'BACKEND_UNAVAILABLE']]; }
}

function vynx_meow_production_gate(array $server): int
{
    if (!vynx_meow_production_selected() || getenv('APP_ENV') !== 'production') return 404;
    if (($server['REQUEST_METHOD'] ?? '') !== 'POST') return 405;
    if (!vynx_meow_production_proxy($server)) return 403;
    try { $config=vynx_meow_production_config(); }
    catch (Throwable $error) { return 503; }
    return hash_equals('Bearer '.$config['read_key'],(string)($server['HTTP_AUTHORIZATION'] ?? ''))?200:403;
}

function vynx_meow_production_prepare(array $actor, string $room, string $csrf, int $timeout, ?array $dependencies=null): MeowStagingChatTurn
{
    $started=hrtime(true)/1e6;
    $config=vynx_meow_production_config();
    if (session_status() !== PHP_SESSION_ACTIVE || empty($_SESSION['csrf_token']) || $csrf === ''
        || !hash_equals((string)$_SESSION['csrf_token'],$csrf) || (int)($_SESSION['auth_user_id'] ?? 0) !== (int)($actor['id'] ?? 0)) throw new DomainException('Request rejected');
    $gateway=isset($dependencies['factory'])?($dependencies['factory'])():vynx_meow_production_factory();
    if (!$gateway instanceof MeowProductionGateway) throw new RuntimeException('Factory unavailable');
    $ticket=$gateway->issue($actor,$room,$csrf); // Active trusted PHP session until here.
    session_write_close();
    $budget=(int)floor(min(45000,max(1000,$timeout*1000))-(hrtime(true)/1e6-$started));
    if ($budget<1000) throw new RuntimeException('Production read unavailable');
    // Reuse the tested immutable envelope/deadline/TLS primitive, NOT staging prepare/gates.
    return new MeowStagingChatTurn($ticket,$config['url'],$config['chat_key'],$budget,$dependencies['transport'] ?? null,
        static fn()=>$gateway->delivered($ticket));
}

function vynx_meow_production_grants(array $grants, string $database): bool
{
    if (!vynx_meow_select_grants($grants,$database)) return false;
    $tables=[];
    foreach ($grants as $grant) if (preg_match('/^GRANT SELECT ON `'.preg_quote($database,'/').'`\.`([a-z_]+)` TO /D',$grant,$m)) $tables[]=$m[1];
    sort($tables); $expected=['users','auth_sessions','vynx_ai_conversations','tbl_invoices','vps_checkout']; sort($expected);
    return $tables===$expected;
}
