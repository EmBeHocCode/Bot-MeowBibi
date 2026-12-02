<?php
// Metadata-only admin guidance. Existing authenticated chat controller remains the boundary.
function vynx_admin_reference_options(): ?array
{
    $flag=getenv('VYNX_ADMIN_REFERENCE_ENABLED');
    if($flag!==false && $flag!=='' && $flag!=='1')return null;
    if ($flag==='1') return [
        'file'=>getenv('VYNX_ADMIN_REFERENCE_FILE') ?: '',
        'digest'=>getenv('VYNX_ADMIN_REFERENCE_SHA256') ?: '',
        'receipt'=>getenv('VYNX_ADMIN_REFERENCE_REFRESH_FILE') ?: '',
        'sourceDigest'=>getenv('VYNX_ADMIN_REFERENCE_SOURCE_MANIFEST_SHA256') ?: ''];
    $app=realpath(dirname(__DIR__,2));
    if(!$app || basename($app)!=='VynxCloud')return null;
    $private=dirname($app).DIRECTORY_SEPARATOR.'VynxCloud-secrets'.DIRECTORY_SEPARATOR.'admin-reference';
    $file=$private.DIRECTORY_SEPARATOR.'config.json';
    if(!is_file($file)||is_link($file)||filesize($file)>4096)return null;
    return vynx_admin_reference_config(json_decode((string)file_get_contents($file),true),$app,$private);
}

function vynx_admin_reference_config($config,string $app,string $private): ?array
{
    if(!is_array($config)||($config['enabled'] ?? null)!==true||($config['appRoot'] ?? null)!==$app
        ||($config['storeRoot'] ?? null)!==$private||!is_dir($private)||is_link($private)
        ||strtolower((string)realpath($private))!==strtolower($private)
        ||!preg_match('/^[a-f0-9]{64}$/D',(string)($config['approvedContentDigest'] ?? '')))return null;
    $bundle=$config['bundleName'] ?? '';
    if(!is_string($bundle)||!preg_match('/^bundle-[a-f0-9]{64}\.json$/D',$bundle))return null;
    $receipt=$config['receiptName'] ?? '';
    if($receipt!=='' && $receipt!=='observation.json')return null;
    if($receipt!=='' && (!is_string($config['sourceManifestSha256'] ?? null)
        ||!preg_match('/^[a-f0-9]{64}$/D',$config['sourceManifestSha256'])))return null;
    return ['file'=>$private.DIRECTORY_SEPARATOR.$bundle,'digest'=>$config['approvedContentDigest'],
        'receipt'=>$receipt===''?'':$private.DIRECTORY_SEPARATOR.$receipt,
        'sourceDigest'=>$config['sourceManifestSha256'] ?? ''];
}

function vynx_admin_reference_load(): ?array
{
    $options=vynx_admin_reference_options();
    if(!$options)return null;
    $file=$options['file'];
    $expected=$options['digest'];
    if (!preg_match('/^[a-f0-9]{64}$/D', $expected) || !is_file($file) || is_link($file)) return null;
    $real = realpath($file);
    $root = realpath($_SERVER['DOCUMENT_ROOT'] ?? dirname(__DIR__,2));
    if (!$real || ($root && (strtolower($real) === strtolower($root)
        || str_starts_with(strtolower($real),strtolower($root).DIRECTORY_SEPARATOR)))) return null;
    $stream = fopen($real,'rb');
    if (!$stream) return null;
    try { $raw = stream_get_contents($stream,524289); } finally { fclose($stream); }
    if (!is_string($raw) || strlen($raw)>524288 || !hash_equals($expected,hash('sha256',$raw))) return null;
    $bundle=json_decode($raw,true);
    $receiptFile=$options['receipt'];
    if ($receiptFile!=='') {
        $receiptReal=realpath($receiptFile);
        $manifestPin=$options['sourceDigest'];
        if (!$receiptReal || !$root || is_link($receiptFile)
            || str_starts_with(strtolower($receiptReal),strtolower($root).DIRECTORY_SEPARATOR)
            || filesize($receiptReal)>2048 || !preg_match('/^[a-f0-9]{64}$/D',$manifestPin)) return null;
        $receipt=json_decode((string)file_get_contents($receiptReal),true);
        if (!is_array($bundle) || !is_array($receipt) || ($receipt['schemaVersion'] ?? null)!==1
            || ($receipt['baseSha256'] ?? '')!==$expected
            || ($receipt['sourceManifestSha256'] ?? '')!==$manifestPin
            || ($receipt['publisherRevision'] ?? '')!==($bundle['publisherRevision'] ?? null)
            || !is_string($receipt['observedAt'] ?? null)
            || strtotime($receipt['observedAt'])<strtotime($bundle['observedAt'] ?? '')) return null;
        $bundle['observedAt']=$receipt['observedAt'];
        $bundle['expiresAt']=$receipt['expiresAt'] ?? null;
    }
    return vynx_admin_reference_validate($bundle,time());
}

function vynx_admin_reference_validate($bundle, int $now): ?array
{
    if (!is_array($bundle) || ($bundle['schemaVersion'] ?? null)!==1
        || ($bundle['audience'] ?? '')!=='admin' || ($bundle['origin'] ?? '')!=='https://vynxcloud.me'
        || !preg_match('/^[a-f0-9]{40}$/D',(string)($bundle['publisherRevision'] ?? ''))
        || !is_array($bundle['records'] ?? null) || count($bundle['records'])>64) return null;
    foreach (['observedAt','expiresAt'] as $key) {
        if (!is_string($bundle[$key] ?? null) || !preg_match('/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\dZ$/D',$bundle[$key])) return null;
    }
    $seen=strtotime($bundle['observedAt']); $end=strtotime($bundle['expiresAt']);
    if (!$seen || !$end || $seen>$now || $end<=$now || $end<=$seen || $end-$seen>172800) return null;
    $paths=['/cpanel/home','/cpanel/search','/cpanel/logs','/cpanel/transactions','/cpanel/users/list',
        '/cpanel/services/mode','/cpanel/hosting/server','/cpanel/hosting/package','/cpanel/hosting/history',
        '/cpanel/vps/plan','/cpanel/vps/addon','/cpanel/vps/history','/cpanel/vps/config','/cpanel/vps/reconciliation',
        '/cpanel/cronjob/history','/cpanel/cronjob/config','/cpanel/orders','/cpanel/recharge',
        '/cpanel/recharge/bank/config','/cpanel/coupons','/cpanel/promotions','/cpanel/affiliate/history',
        '/cpanel/affiliate/withdraw','/cpanel/affiliate/config','/cpanel/reviews','/cpanel/forum/posts',
        '/cpanel/email-campaigns','/cpanel/theme','/cpanel/settings','/cpanel/ticket','/cpanel/meow-ai','/cpanel/meow-finance'];
    $permissions=['admin.access','dashboard.view','ai.chat','users.view','users.write','users.delete',
        'finance.view','finance.proposal','system.view','system.write','services.write',
        'orders.view','orders.write','ticket.write','content.write','coupon.write','marketing.write'];
    $ids=[];
    foreach ($bundle['records'] as $record) {
        if (!is_array($record) || !preg_match('/^admin\.[a-z0-9-]+$/D',(string)($record['id'] ?? ''))
            || isset($ids[$record['id']]) || ($record['dataScope'] ?? '')!=='guidance_only'
            || ($record['sourceStatus'] ?? '')!=='source_verified' || ($record['autoRefresh'] ?? null)!==false
            || !in_array($record['viewPath'] ?? '',$paths,true)) return null;
        $ids[$record['id']]=true;
        foreach (['title','summary'] as $key) if (!vynx_admin_reference_text($record[$key] ?? null,1500)) return null;
        if (!vynx_admin_reference_permissions($record['requiredPermissions'] ?? null,$permissions)) return null;
        if (!is_array($record['aliases'] ?? null) || !$record['aliases'] || count($record['aliases'])>12) return null;
        foreach($record['aliases'] as $alias) if (!vynx_admin_reference_text($alias,100)) return null;
        if (!is_array($record['sourceFiles'] ?? null) || !$record['sourceFiles']) return null;
        foreach($record['sourceFiles'] as $source) {
            if (!is_array($source) || !preg_match('~^(?:backend/(?:services|controllers/admin)|frontend/(?:pages/admin|layouts/admin)|scripts)/[A-Za-z0-9_./-]+\.php$~D',(string)($source['path'] ?? ''))
                || str_contains($source['path'],'..') || !preg_match('/^[a-f0-9]{64}$/D',(string)($source['sha256'] ?? ''))) return null;
        }
        if (!is_array($record['procedures'] ?? null) || !$record['procedures'] || count($record['procedures'])>4) return null;
        foreach($record['procedures'] as $procedure) {
            if (!is_array($procedure) || ($procedure['status'] ?? '')!=='source_verified'
                || ($procedure['id'] ?? '')!==$record['id'].'.inspect'
                || !vynx_admin_reference_permissions($procedure['requiredPermissions'] ?? null,$permissions)
                || array_diff($record['requiredPermissions'],$procedure['requiredPermissions'])
                || !vynx_admin_reference_text($procedure['title'] ?? null,250)) return null;
            foreach(['steps','preconditions','limitations'] as $key) {
                if (!is_array($procedure[$key] ?? null) || !$procedure[$key] || count($procedure[$key])>8) return null;
                foreach($procedure[$key] as $line) if (!vynx_admin_reference_text($line,1500)) return null;
            }
        }
    }
    return $bundle;
}

function vynx_admin_reference_text($value,int $max): bool
{
    return is_string($value) && $value!=='' && mb_check_encoding($value,'UTF-8') && strlen($value)<=$max
        && !preg_match('/[\x00-\x1f<>]|https?:|\[[^\]]*\]\(/i',$value);
}

function vynx_admin_reference_permissions($required,array $known): bool
{
    return is_array($required) && count(array_filter($required,'is_string'))===count($required) && count($required)<=10
        && in_array('admin.access',$required,true) && in_array('ai.chat',$required,true)
        && !array_diff($required,$known) && count(array_unique($required))===count($required);
}

function vynx_admin_reference_permitted(array $actor,array $permissions): bool
{
    foreach($permissions as $permission) if(!vynx_admin_can($actor,$permission)) return false;
    return true;
}

function vynx_admin_reference_overview(string $text): bool
{
    return (bool)preg_match('/\b(panel|cpanel|quan tri|quan ly web)\b/',$text)
        && (bool)preg_match('/\b(chuc nang|tinh nang|cac muc|module|lam duoc gi|co the lam gi|co gi|menu|thong tin hien co)\b/',$text);
}

function vynx_ai_admin_reference_reply($db,string $message,string $audience,array $user,array $history=[]): ?string
{
    if ($audience!=='admin' || !vynx_admin_reference_options()) return null;
    $text=vynx_ai_readonly_normalize($message);
    $overview=vynx_admin_reference_overview($text);
    if (!$overview && preg_match('/^(?:ok|oke|duoc|dong y|thu xem|xem thu|cho (?:anh|chi|em) xem)(?:\s+(?:thu|xem|di|nhe|a))*[.!?\s]*$/D',$text)) {
        foreach(array_reverse(array_slice($history,-8)) as $turn) if(($turn['role'] ?? '')==='user') {
            $overview=vynx_admin_reference_overview(vynx_ai_readonly_normalize((string)($turn['content'] ?? '')));break;
        }
    }
    $bundle=vynx_admin_reference_load();
    if (!$bundle) return $overview ? 'Tài liệu quản trị chưa sẵn sàng hoặc đã hết hạn xác minh. Em không tự liệt kê các chức năng chưa có nguồn được duyệt.' : null;
    $matched=[];
    foreach($bundle['records'] as $record) {
        foreach($record['aliases'] as $alias) if(preg_match('/\b'.preg_quote($alias,'/').'\b/',$text)) {
            $matched[$record['id']]=$record;break;
        }
    }
    if (!$overview && !$matched) return null;
    try {
        $actor=$db->get_row_safe('SELECT id,level,banned FROM users WHERE id=?',[(int)($user['id'] ?? 0)]);
        if (!$actor || (int)$actor['id']!==(int)($user['id'] ?? 0)
            || !vynx_admin_reference_permitted($actor,['admin.access','ai.chat'])) return 'Tài khoản hiện tại không có quyền xem hướng dẫn quản trị.';
        $visible=[];
        foreach($overview ? $bundle['records'] : $matched as $record) {
            if(!vynx_admin_reference_permitted($actor,$record['requiredPermissions'])) continue;
            $procedures=array_filter($record['procedures'],static fn($p)=>vynx_admin_reference_permitted($actor,$p['requiredPermissions']));
            if($procedures) $visible[]=$record;
        }
        if (!$visible) return 'Chưa có hướng dẫn đã xác minh phù hợp với quyền hiện tại. Em không cấp thêm quyền hoặc suy đoán chức năng.';
        $lines=['Hướng dẫn cPanel từ mã nguồn đã đối chiếu, không phải dữ liệu trực tiếp:'];
        $howto=!$overview && (bool)preg_match('/\b(huong dan|cach|lam sao|how to)\b/',$text);
        $renderedProcedures=[];
        foreach(array_slice($visible,0,$overview ? 5 : ($howto ? 2 : 4)) as $record) {
            $lines[]=$record['title'].': '.$record['summary'].' https://vynxcloud.me'.$record['viewPath'];
            if($howto)foreach($record['procedures'] as $procedure){
                if(!vynx_admin_reference_permitted($actor,$procedure['requiredPermissions']))continue;
                $renderedProcedures[]=$procedure;
                foreach(array_slice($procedure['steps'],0,3) as $index=>$step)$lines[]=($index+1).'. '.$step;
                break;
            }
        }
        if($overview && count($visible)>5) $lines[]='Còn các nhóm dịch vụ, đơn hàng/thanh toán, hỗ trợ, nội dung và cài đặt tùy quyền. Mình muốn xem hướng dẫn nhóm nào trước?';
        $lines[]='Mọi thay đổi phải thực hiện tại biểu mẫu có kiểm tra quyền. Chat chưa thực hiện thao tác quản trị.';
        $current=$db->get_row_safe('SELECT id,level,banned FROM users WHERE id=?',[(int)$actor['id']]);
        if (!$current || (int)$current['id']!==(int)$actor['id']) return 'Quyền tài khoản đã thay đổi; cần tải lại trước khi xem hướng dẫn.';
        foreach($visible as $record) if(!vynx_admin_reference_permitted($current,$record['requiredPermissions'])) return 'Quyền tài khoản đã thay đổi; cần tải lại trước khi xem hướng dẫn.';
        foreach($renderedProcedures as $procedure) if(!vynx_admin_reference_permitted($current,$procedure['requiredPermissions'])) return 'Quyền tài khoản đã thay đổi; cần tải lại trước khi xem hướng dẫn.';
        return implode("\n",$lines);
    } catch(Throwable $error) {
        return 'Chưa xác minh được quyền tài khoản hiện tại; em chưa cung cấp hướng dẫn quản trị.';
    }
}
