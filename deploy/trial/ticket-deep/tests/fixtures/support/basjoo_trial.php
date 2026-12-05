<?php
// Support transport; the legacy filename is retained for a scoped, reversible rollout.
// Identity comes only from the controller after its visit/CSRF/ownership checks.
function vynx_basjoo_trial_directory(): string
{
    return rtrim((string)getenv('ProgramData'), '/\\') . '/VynxBasjooTrial';
}

function vynx_basjoo_trial_config(): array
{
    $path = vynx_basjoo_trial_directory() . '/config.json';
    if (!is_file($path) || filesize($path) > 4096) return [];
    try { $config = json_decode((string)file_get_contents($path), true, 8, JSON_THROW_ON_ERROR); }
    catch (Throwable $error) { return []; }
    if (is_array($config) && ($config['mode'] ?? '') === 'support') {
        if (($config['enabled'] ?? null) !== true) return [];
        if (($config['daily_limit'] ?? null) !== 200 || ($config['customer_daily_limit'] ?? null) !== 20 ||
            !preg_match('/^[a-f0-9]{64}$/D', (string)($config['identity_secret'] ?? '')) ||
            !preg_match('/^[a-f0-9]{16}$/D', (string)($config['run_id'] ?? ''))) throw new RuntimeException('Support configuration unavailable');
        return $config;
    }
    if (!is_array($config) || ($config['enabled'] ?? null) !== true ||
        ($config['username'] ?? '') !== 'meowadmin' || !is_int($config['expires_at'] ?? null) ||
        !is_int($config['max_requests'] ?? null) || $config['max_requests'] < 1 || $config['max_requests'] > 10 ||
        !preg_match('/^[a-f0-9]{64}$/D', (string)($config['identity_secret'] ?? '')) ||
        !preg_match('/^[a-f0-9]{16}$/D', (string)($config['run_id'] ?? ''))) return [];
    return $config;
}

function vynx_basjoo_trial_selected(array $actor, array $config, ?int $now = null): bool
{
    if (($config['mode'] ?? '') === 'support') {
        if (($config['enabled'] ?? false) !== true || !empty($actor['banned']) || ($actor['level'] ?? '') === 'ai_bot') return false;
        if (($actor['is_guest'] ?? false) === true) {
            return ($actor['id'] ?? null) === 0 && preg_match('/^[a-f0-9]{64}$/D', (string)($actor['guest_key'] ?? '')) === 1;
        }
        $id = $actor['id'] ?? null;
        return (is_int($id) || (is_string($id) && ctype_digit($id))) &&
            filter_var($id, FILTER_VALIDATE_INT, ['options'=>['min_range'=>1]]) !== false;
    }
    return ($config['enabled'] ?? false) === true && (int)($config['expires_at'] ?? 0) > ($now ?? time()) &&
        ($config['username'] ?? '') === 'meowadmin' && ($actor['username'] ?? '') === $config['username'] &&
        (int)($actor['id'] ?? 0) > 0 && empty($actor['banned']) && ($actor['level'] ?? '') === 'admin';
}

function vynx_basjoo_support_customer(array $actor, array $config): string
{
    if (!vynx_basjoo_trial_selected($actor, $config)) throw new RuntimeException('Invalid support identity');
    $identity = ($actor['is_guest'] ?? false) === true ? 'guest:' . $actor['guest_key'] : 'user:' . (int)$actor['id'];
    return hash_hmac('sha256', 'quota:' . $identity, $config['identity_secret']);
}

function vynx_basjoo_support_reserve(array $config, string $path, string $customer, ?int $now = null): bool
{
    if (!preg_match('/^[a-f0-9]{64}$/D', $customer)) throw new RuntimeException('Invalid support identity');
    $today = (new DateTimeImmutable('@' . ($now ?? time())))->setTimezone(new DateTimeZone('Asia/Ho_Chi_Minh'))->format('Y-m-d');
    $handle = @fopen($path, 'x+b');
    $created = $handle !== false;
    if (!$created) $handle = @fopen($path, 'r+b');
    if (!$handle) throw new RuntimeException('Support budget unavailable');
    try {
        if (!flock($handle, LOCK_EX)) throw new RuntimeException('Support budget unavailable');
        $raw = stream_get_contents($handle, 65537);
        if ($created) $state = ['run_id'=>$config['run_id'], 'day'=>$today, 'used'=>0, 'customers'=>[]];
        else {
            try { $state = json_decode($raw, true, 6, JSON_THROW_ON_ERROR); }
            catch (Throwable $error) { throw new RuntimeException('Support budget unavailable'); }
        }
        if (strlen($raw) > 65536 || !is_array($state) || ($state['run_id'] ?? '') !== $config['run_id'] ||
            !preg_match('/^\d{4}-\d{2}-\d{2}$/D', (string)($state['day'] ?? '')) ||
            !is_int($state['used'] ?? null) || $state['used'] < 0 || $state['used'] > $config['daily_limit'] ||
            !is_array($state['customers'] ?? null) || count($state['customers']) > $config['daily_limit']) throw new RuntimeException('Support budget unavailable');
        $date = DateTimeImmutable::createFromFormat('!Y-m-d', $state['day']);
        if (!$date || $date->format('Y-m-d') !== $state['day'] || $state['day'] > $today) throw new RuntimeException('Support budget unavailable');
        $sum = 0;
        foreach ($state['customers'] as $key=>$count) {
            if (!preg_match('/^[a-f0-9]{64}$/D', (string)$key) || !is_int($count) || $count < 0 ||
                $count > $config['customer_daily_limit']) throw new RuntimeException('Support budget unavailable');
            $sum += $count;
        }
        if ($sum > $state['used']) throw new RuntimeException('Support budget unavailable');
        if ($state['day'] < $today) $state = ['run_id'=>$config['run_id'], 'day'=>$today, 'used'=>0, 'customers'=>[]];
        if ($state['used'] >= $config['daily_limit'] || ($state['customers'][$customer] ?? 0) >= $config['customer_daily_limit']) return false;
        $state['used']++;
        $state['customers'][$customer] = ($state['customers'][$customer] ?? 0) + 1;
        $encoded = json_encode($state, JSON_THROW_ON_ERROR);
        rewind($handle);
        if (!ftruncate($handle, 0) || fwrite($handle, $encoded) !== strlen($encoded) || !fflush($handle) ||
            (function_exists('fsync') && !fsync($handle))) throw new RuntimeException('Support budget unavailable');
        return true;
    } finally { flock($handle, LOCK_UN); fclose($handle); }
}

function vynx_basjoo_trial_payload(array $job, array $config): array
{
    $message = $job['message'] ?? null;
    if (!is_string($message) || !preg_match('//u', $message) || trim($message) === '' ||
        mb_strlen($message, 'UTF-8') > 1000 || preg_match('/[\x00-\x08\x0b\x0c\x0e-\x1f]/', $message) ||
        !preg_match('/^vynx-support-[a-f0-9]{64}$/D', (string)($job['session'] ?? ''))) {
        throw new RuntimeException('Invalid canary message');
    }
    $identity = $config['run_id'] . ':' . (int)$job['basjoo_trial_actor']['id'] . ':' . $job['session'];
    return [
        'agent_id' => 'agt_bf652d192eb5',
        'session_id' => 'vynxtrial_' . hash_hmac('sha256', 'session:' . $identity, $config['identity_secret']),
        'visitor_id' => 'vynxtrial_' . hash_hmac('sha256', 'visitor:' . $identity, $config['identity_secret']),
        'message' => $message, 'locale' => 'vi-VN', 'timezone' => 'Asia/Ho_Chi_Minh',
        'params' => ['max_tokens' => 768, 'temperature' => 0.3],
    ];
}

function vynx_basjoo_trial_reserve(array $config, string $path): bool
{
    $handle = @fopen($path, 'x+b');
    $created = $handle !== false;
    if (!$created) $handle = @fopen($path, 'r+b');
    if (!$handle) throw new RuntimeException('Canary budget unavailable');
    try {
        if (!flock($handle, LOCK_EX)) throw new RuntimeException('Canary budget unavailable');
        $raw = stream_get_contents($handle, 4097);
        if ($created) $state = ['run_id' => $config['run_id'], 'used' => 0];
        else {
            try { $state = json_decode($raw, true, 4, JSON_THROW_ON_ERROR); }
            catch (Throwable $error) { throw new RuntimeException('Canary budget unavailable'); }
        }
        if (!is_array($state) || ($state['run_id'] ?? '') !== $config['run_id'] ||
            !is_int($state['used'] ?? null) || $state['used'] < 0) throw new RuntimeException('Canary budget unavailable');
        if ($state['used'] >= $config['max_requests']) return false;
        $state['used']++;
        $encoded = json_encode($state, JSON_THROW_ON_ERROR);
        rewind($handle);
        if (!ftruncate($handle, 0) || fwrite($handle, $encoded) !== strlen($encoded) || !fflush($handle)) {
            throw new RuntimeException('Canary budget unavailable');
        }
        if (function_exists('fsync') && !fsync($handle)) throw new RuntimeException('Canary budget unavailable');
        return true;
    } finally { flock($handle, LOCK_UN); fclose($handle); }
}

function vynx_basjoo_trial_parse(string $body, string $session): string
{
    if (strlen($body) > 131072 || !preg_match('//u', $body)) throw new RuntimeException('Invalid canary response');
    $reply = ''; $done = null; $last = '';
    foreach (preg_split('/\r?\n\r?\n/', $body) as $block) {
        $event = ''; $data = [];
        foreach (preg_split('/\r?\n/', $block) as $line) {
            if (str_starts_with($line, 'event:')) $event = trim(substr($line, 6));
            if (str_starts_with($line, 'data:')) $data[] = ltrim(substr($line, 5));
        }
        if (!$data) continue;
        if (!in_array($event, ['sources', 'content', 'thinking', 'thinking_done', 'done'], true)) throw new RuntimeException('Invalid canary response');
        $value = json_decode(implode("\n", $data), true, 16, JSON_THROW_ON_ERROR);
        if (!is_array($value) || $done !== null) throw new RuntimeException('Invalid canary response');
        if ($event === 'content') {
            if (!is_string($value['content'] ?? null)) throw new RuntimeException('Invalid canary response');
            $reply .= $value['content'];
        }
        if ($event === 'done') $done = $value;
        $last = $event;
    }
    if ($last !== 'done' || ($done['session_id'] ?? '') !== $session ||
        !in_array($done['mode'] ?? '', ['ai', 'scripted'], true) || ($done['taken_over'] ?? false) !== false ||
        !is_int($done['message_id'] ?? null) || $done['message_id'] < 1 || trim($reply) === '' ||
        mb_strlen($reply, 'UTF-8') > 12000 || preg_match('/[\x00-\x08\x0b\x0c\x0e-\x1f]/', $reply)) {
        throw new RuntimeException('Invalid canary response');
    }
    $registry = json_decode((string)file_get_contents(__DIR__ . '/basjoo_navigation.json'), true, 8, JSON_THROW_ON_ERROR);
    if (($registry['origin'] ?? '') !== 'https://vynxcloud.me' ||
        preg_match('/<\/?[A-Za-z]|\x{fffd}|[\x{3400}-\x{9fff}]|\[\[vynx:|#source-\d|(?:javascript|vbscript|data):/iu', $reply)) {
        throw new RuntimeException('Invalid canary navigation');
    }
    $prose = preg_replace_callback('/(!?)\[([^\]\r\n]+)\]\(([^)\s]+)\)/u', static function ($match) use ($registry) {
        $target = $match[3];
        if ($match[1] !== '' || !str_starts_with($target, $registry['origin'] . '/') ||
            !in_array(substr($target, strlen($registry['origin'])), $registry['paths'], true)) throw new RuntimeException('Invalid canary navigation');
        return $match[2];
    }, $reply);
    if (preg_match('/https?:\/\/|www\.|^\s*\[[^\]]+\]:/imu', $prose)) throw new RuntimeException('Invalid canary navigation');
    return $reply;
}

function vynx_basjoo_trial_http(array $payload, int $timeout): string
{
    $curl = curl_init('http://100.116.247.49:8085/api/v1/chat/stream');
    $body = '';
    curl_setopt_array($curl, [CURLOPT_POST => true, CURLOPT_FOLLOWLOCATION => false,
        CURLOPT_PROTOCOLS => CURLPROTO_HTTP, CURLOPT_PROXY => '', CURLOPT_CONNECTTIMEOUT => 5,
        CURLOPT_TIMEOUT => max(5, min(45, $timeout)),
        CURLOPT_HTTPHEADER => ['Content-Type: application/json', 'Accept: text/event-stream', 'Origin: http://100.116.247.49:8085'],
        CURLOPT_POSTFIELDS => json_encode($payload, JSON_UNESCAPED_UNICODE | JSON_THROW_ON_ERROR),
        CURLOPT_WRITEFUNCTION => static function ($curl, string $chunk) use (&$body): int {
            if (strlen($body) + strlen($chunk) > 131072) return 0;
            $body .= $chunk; return strlen($chunk);
        }]);
    try {
        $ok = curl_exec($curl);
        if ($ok === false || (int)curl_getinfo($curl, CURLINFO_HTTP_CODE) !== 200 ||
            !str_starts_with(strtolower((string)curl_getinfo($curl, CURLINFO_CONTENT_TYPE)), 'text/event-stream')) {
            throw new RuntimeException('Canary upstream unavailable');
        }
    } finally { curl_close($curl); }
    return $body;
}

function vynx_basjoo_trial_answer(array $job, array $settings, array $config, callable $transport, callable $reserve): ?string
{
    if (!vynx_basjoo_trial_selected((array)($job['basjoo_trial_actor'] ?? []), $config)) return null;
    if (is_string($job['message'] ?? null) && mb_strlen($job['message'], 'UTF-8') > 1000) {
        return 'Mình nhận tối đa 1.000 ký tự mỗi tin. Bạn gửi câu hỏi ngắn hơn giúp mình nhé; tin này chưa gọi AI.';
    }
    $payload = vynx_basjoo_trial_payload($job, $config);
    if (!$reserve($config)) {
        if (($config['mode'] ?? '') === 'support') return 'Mình tạm hết lượt hỗ trợ tự động hôm nay. Bạn có thể mở [Yêu cầu hỗ trợ](https://vynxcloud.me/customer/ticket) để được đội ngũ Vynx hỗ trợ nhé.';
        return 'Bản thử Basjoo đã dùng hết 10 lượt. Bạn báo quản trị viên để duyệt lượt thử tiếp nhé; mình chưa gửi thêm yêu cầu AI.';
    }
    return vynx_basjoo_trial_parse($transport($payload, (int)($settings['timeout'] ?? 45)), $payload['session_id']);
}

function vynx_basjoo_trial_reply(array $job, array $settings): ?string
{
    $config = vynx_basjoo_trial_config();
    return vynx_basjoo_trial_answer($job, $settings, $config, 'vynx_basjoo_trial_http',
        static function ($config) use ($job) {
            if (($config['mode'] ?? '') === 'support') return vynx_basjoo_support_reserve($config,
                vynx_basjoo_trial_directory() . '/support-usage.json', vynx_basjoo_support_customer($job['basjoo_trial_actor'], $config));
            return vynx_basjoo_trial_reserve($config, vynx_basjoo_trial_directory() . '/usage.json');
        });
}
