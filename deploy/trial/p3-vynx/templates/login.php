<?php
// Synthetic fixture authentication only; this is NOT acceptance of Vynx production login.
if (getenv('APP_ENV') !== 'staging' || getenv('P3_VYNX_ISOLATED') !== '1'
    || empty($_SERVER['HTTPS']) || strtolower((string)$_SERVER['HTTPS']) === 'off') {
    http_response_code(404); exit;
}
require_once '/vynx/backend/bootstrap/init.php';
header('Cache-Control: no-store');
header('X-Robots-Tag: noindex, nofollow');
$error = '';
if (($_SERVER['REQUEST_METHOD'] ?? '') === 'POST') {
    $csrf = $_POST['csrf_token'] ?? null;
    if (!is_string($csrf) || !hash_equals(generate_csrf_token(), $csrf)) { http_response_code(403); exit('CSRF rejected'); }
    $attempts = (int)($_SESSION['p3_login_attempts'] ?? 0);
    $since = (int)($_SESSION['p3_login_since'] ?? 0);
    if (time() - $since >= 60) { $attempts = 0; $_SESSION['p3_login_since'] = time(); }
    if ($attempts >= 5) { http_response_code(429); exit('Try again after 60 seconds.'); }
    $_SESSION['p3_login_attempts'] = $attempts + 1;
    $name = $_POST['username'] ?? null; $pass = $_POST['password'] ?? null;
    $account = is_string($name) && preg_match('/^p3_(admin|staff|sp_admin|member|other)$/D', $name)
        ? $db->get_row_safe('SELECT * FROM users WHERE username=?', [$name]) : null;
    if ($account && is_string($pass) && strlen($pass) <= 128 && password_verify($pass, $account['password']) && empty($account['banned'])) {
        vynx_establish_authenticated_session($db, $account, 'p3_synthetic', false);
        $_SESSION['p3_login_attempts'] = 0;
        header('Location: /cpanel/meow-ai', true, 303); exit;
    }
    http_response_code(401); $error = 'Invalid staging credentials.';
} elseif (($_SERVER['REQUEST_METHOD'] ?? '') !== 'GET') { http_response_code(405); exit; }
$escape = static fn($text) => htmlspecialchars((string)$text, ENT_QUOTES | ENT_SUBSTITUTE, 'UTF-8');
?>
<!doctype html><html lang="en"><meta charset="utf-8"><title>P3 Synthetic Login</title>
<main><h1>P3 Synthetic Login</h1><p><?= $escape($error) ?></p>
<form method="post" action="/p3/login"><input type="hidden" name="csrf_token" value="<?= $escape(generate_csrf_token()) ?>">
<label>Fixture account <input name="username" autocomplete="username" required maxlength="32"></label>
<label>Password <input name="password" type="password" autocomplete="current-password" required maxlength="128"></label>
<button type="submit">Sign in</button></form></main></html>
