<?php
// Private scheduled publisher. No HTTP route, bootstrap, output file or provider opt-in.
if (PHP_SAPI !== 'cli') { http_response_code(404); exit; }
try {
    $binding = json_decode(file_get_contents(__DIR__.'/binding.json'), true, 8, JSON_THROW_ON_ERROR);
    if (!preg_match('/^agt_[a-f0-9]{12}$/D', $binding['agent_id'] ?? '')
        || !is_int($binding['workspace_id'] ?? null) || $binding['workspace_id'] < 1) {
        throw new RuntimeException();
    }
    require 'C:/Sites/VynxCloud/config.php';
    require_once 'C:/Sites/VynxCloud/backend/services/db.php';
    require_once 'C:/Sites/VynxCloud/backend/services/bot_public_catalog.php';
    $db = new DB();
    $snapshot = vynx_bot_catalog_snapshot($db, $binding['agent_id'], $binding['workspace_id'], false);
    $json = json_encode($snapshot, JSON_THROW_ON_ERROR | JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES);
    if (strlen($json) > 262144) throw new RuntimeException();
    fwrite(STDOUT, $json);
} catch (Throwable $error) {
    fwrite(STDERR, "PUBLIC_CATALOG_PRODUCER_FAILED\n");
    exit(1);
}
