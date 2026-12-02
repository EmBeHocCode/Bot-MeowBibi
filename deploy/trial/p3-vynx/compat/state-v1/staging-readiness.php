<?php
// Staging-only readiness, not a health/model probe. No ticket is issued here.
function p3_staging_config_valid(array $env): bool
{
    if (($env['APP_ENV'] ?? '') !== 'staging' || ($env['P3_VYNX_ISOLATED'] ?? '') !== '1'
        || ($env['MEOW_STAGING_CHAT_ENABLED'] ?? '') !== '1' || ($env['MEOW_READ_TOOLS_ENABLED'] ?? '') !== '1') return false;
    // Mirror the frozen prepare_inner configuration checks, but NEVER call it:
    // prepare_inner issues a one-use ticket and therefore must not run from GET.
    $key = (string)($env['MEOW_STAGING_CHAT_KEY'] ?? '');
    $readKey = (string)($env['MEOW_READ_S2S_KEY'] ?? '');
    $parts = parse_url((string)($env['MEOW_STAGING_CHAT_URL'] ?? ''));
    if (!preg_match('/^[!-~]{32,256}$/D', $key) || !preg_match('/^[!-~]{32,256}$/D', $readKey)
        || hash_equals($key, $readKey) || !$parts || ($parts['scheme'] ?? '') !== 'https'
        || empty($parts['host']) || ($parts['path'] ?? '') !== '/api/internal/vynx-read-chat'
        || isset($parts['user']) || isset($parts['pass']) || isset($parts['query']) || isset($parts['fragment'])) return false;
    foreach (['API_KEY','ADMIN_API_KEY','VYNX_MEOW_API_KEY'] as $name) {
        $other = (string)($env[$name] ?? '');
        if ($other !== '' && (hash_equals($key, $other) || hash_equals($readKey, $other))) return false;
    }
    return true;
}

function p3_staging_configuration_ready(): bool
{
    $env = [];
    foreach (['APP_ENV','P3_VYNX_ISOLATED','MEOW_STAGING_CHAT_ENABLED','MEOW_READ_TOOLS_ENABLED',
        'MEOW_STAGING_CHAT_KEY','MEOW_READ_S2S_KEY','MEOW_STAGING_CHAT_URL',
        'API_KEY','ADMIN_API_KEY','VYNX_MEOW_API_KEY'] as $name) $env[$name] = (string)getenv($name);
    if (!vynx_meow_staging_selected() || !p3_staging_config_valid($env)) return false;
    try {
        // Original loader validates private path + callable + exact gateway/facade
        // types. Original factory constructs SELECT-only PDO/grants and private store.
        vynx_meow_read_factory();
        return true;
    } catch (Throwable $error) {
        // Do not expose SQL, factory path, key, password or upstream details.
        return false;
    }
}
