<?php
// CLI-only synthetic probe. No webshop bootstrap, database or browser session.
if (PHP_SAPI !== 'cli' || getenv('B5_SYNTHETIC_ONLY') !== '1') exit(94);
try {
    $root = realpath((string)getenv('B5_VYNX_ROOT'));
    if (!$root || !is_file($root . '/backend/services/support_ai.php')) throw new RuntimeException();
    $input = stream_get_contents(STDIN, 49153);
    if (strlen($input) > 49152) throw new RuntimeException();
    $request = json_decode($input, true, 16, JSON_THROW_ON_ERROR);
    require_once $root . '/backend/services/support_ai.php';
    if (($request['check'] ?? '') === 'admin-denied') {
        try { vynx_ai_check_bridge(vynx_ai_bridge_config()); }
        catch (RuntimeException $error) {
            echo json_encode(['success'=>true, 'adminDenied'=>true]);
            exit;
        }
        throw new RuntimeException();
    }
    if (!is_array($request) || !is_string($request['session'] ?? null)
        || !preg_match('/^vynx-support-[a-f0-9]{64}$/D', $request['session'])
        || !is_array($request['history'] ?? null) || count($request['history']) > 12) throw new RuntimeException();
    $message = vynx_ai_text($request['message'] ?? null, 4000);
    $reply = vynx_support_ai_response(['session'=>$request['session'], 'message'=>$message,
        'history'=>$request['history']], ['timeout'=>55, 'fast'=>false], null);
    echo json_encode(['success'=>true, 'reply'=>$reply, 'databaseAttached'=>false,
        'sourceFunction'=>'vynx_support_ai_response'], JSON_UNESCAPED_UNICODE | JSON_THROW_ON_ERROR);
} catch (Throwable $error) {
    fwrite(STDERR, "Synthetic PHP bridge probe failed\n");
    exit(1);
}
