"""Create NEW local payloads; never install, overwrite a repo or contact a server."""
import argparse
import hashlib
import json
from pathlib import Path
import shutil

HERE = Path(__file__).resolve().parent
PINS = {
    'backend/controllers/admin/meow_ai.php': '86f07ac17b585e58914d76232d4bf5852d47c59651bdb1d945e4cde061ece6bc',
    'backend/services/meow_ai.php': '6ed701369028c9d0b25fc3a159219bc2eeb7c8fd023e0f2cf0df8f3cc0006af6',
}


def replace_once(text, old, new):
    if text.count(old) != 1:
        raise ValueError('Expected deployed source anchor changed; stop')
    return text.replace(old, new, 1)


def overlays(baseline):
    raw = {}
    for name, expected in PINS.items():
        data = (baseline / name).read_bytes()
        if hashlib.sha256(data).hexdigest() != expected:
            raise ValueError('Deployed source hash mismatch: ' + name)
        raw[name] = data.decode('utf-8')
    service = raw['backend/services/meow_ai.php']
    nl = '\r\n' if '\r\n' in service else '\n'
    signature = 'function vynx_ai_send($db, array $user, array $post): array'
    start = service.index(signature)
    original = service[start:]
    production = replace_once(original, signature, 'function vynx_meow_production_send($db, array $user, array $post, ?array $productionDependencies = null): array')
    prefix = """    vynx_meow_production_config();
    if (session_status() !== PHP_SESSION_ACTIVE || empty($_SESSION['csrf_token'])
        || !is_string($post['csrf_token'] ?? null) || !hash_equals((string)$_SESSION['csrf_token'],$post['csrf_token'])
        || (int)($_SESSION['auth_user_id'] ?? 0) !== (int)($user['id'] ?? 0)
        || !vynx_ai_can($user,'finance.view')) throw new DomainException('Production chat access denied');
""".replace('\n', nl)
    opening = 'function vynx_meow_production_send($db, array $user, array $post, ?array $productionDependencies = null): array' + nl + '{' + nl
    production = replace_once(production, opening, opening + prefix)
    production = replace_once(production,
        "    $config = vynx_ai_bridge_config();" + nl + "    vynx_ai_check_bridge($config);" + nl, '')
    head = "        $text = vynx_ai_readonly_reply($db, $message, 'admin', $user, $history);"
    tail = '        $db->transaction(static function ($db) use ($owner, $id, $messageId, $text) {'
    if production.count(head) != 1 or production.count(tail) != 1:
        raise ValueError('Send path anchors changed')
    left, right = production.index(head), production.index(tail)
    production = production[:left] + (
        "        $turn = vynx_meow_production_prepare($user,$id,(string)$post['csrf_token'],$settings['timeout'],$productionDependencies);" + nl
        + "        $text = $turn->reply($message,$history);" + nl) + production[right:]
    old = "if (!$actor || !vynx_ai_action_access($actor, 'send', 'POST'))"
    if production.count(old) != 2:
        raise ValueError('Reserve/delivery guards changed')
    production = production.replace(old, "if (!$actor || !vynx_ai_action_access($actor, 'send', 'POST') || !vynx_ai_can($actor,'finance.view'))")
    wrapper = """function vynx_ai_send($db, array $user, array $post): array
{
    if (getenv('MEOW_PRODUCTION_READ_ENABLED') !== '1') return vynx_ai_send_legacy($db,$user,$post);
    require_once __DIR__ . '/meow_production_read.php';
    require_once __DIR__ . '/meow_production_send.php';
    return vynx_meow_production_send($db,$user,$post);
}

""".replace('\n', nl)
    service = service[:start] + wrapper + original.replace(signature, signature.replace('vynx_ai_send(', 'vynx_ai_send_legacy('), 1)
    controller = raw['backend/controllers/admin/meow_ai.php']
    require = "require_once $root . '/backend/services/meow_ai.php';"
    controller = replace_once(controller, require, require + nl + "if (getenv('MEOW_PRODUCTION_READ_ENABLED') === '1') require_once $root . '/backend/services/meow_production_read.php';")
    controller = replace_once(controller,
        'if (session_status() === PHP_SESSION_ACTIVE) session_write_close();',
        "if (!(getenv('MEOW_PRODUCTION_READ_ENABLED') === '1' && $action === 'send') && session_status() === PHP_SESSION_ACTIVE) session_write_close();")
    controller = replace_once(controller, "'configured' => vynx_ai_bridge_config()['ready']",
        "'configured' => getenv('MEOW_PRODUCTION_READ_ENABLED') === '1' ? vynx_meow_production_ready() : vynx_ai_bridge_config()['ready']")
    return {'backend/services/meow_ai.php': service,
            'backend/controllers/admin/meow_ai.php': controller,
            'backend/services/meow_production_send.php': '<?php' + nl + production}


def build(output, shared):
    # Packaging has NO apply/install mode; output is confined to this owned directory.
    output = output.absolute()
    if output.parent != HERE / 'artifacts' or output.exists() or output.is_symlink():
        raise ValueError('Choose a NEW immediate child of p3-production-vynx/artifacts')
    parent = output.parent
    parent.mkdir(exist_ok=True)
    if parent.is_symlink() or getattr(parent.stat(), 'st_file_attributes', 0) & 0x400:
        raise ValueError('Reparse output rejected')
    generated = overlays(HERE / 'audit/production-source')
    frozen_manifest = (shared.parent / 'manifest.json').read_bytes()
    if hashlib.sha256(frozen_manifest).hexdigest() != '9acc9ca4feb5e85b1381e42de8e204a76196a9084241cc655dcff9d771f2da76':
        raise ValueError('Shared primitive manifest is not the reviewed frozen candidate')
    manifest = json.loads(frozen_manifest)
    entries = {x['path']: x for x in manifest['files']}
    names = ['meow_read_gateway.php','meow_read_facade.php','meow_read_http.php','meow_staging_chat.php','meow_read_telemetry.php']
    payload = {name: value.encode('utf-8') for name, value in generated.items()}
    for name in names:
        relative = 'backend/services/' + name
        data = (shared / relative).read_bytes()
        if hashlib.sha256(data).hexdigest() != entries[relative]['sha256']:
            raise ValueError('Frozen primitive changed: ' + name)
        payload[relative] = data
    payload['backend/services/meow_production_read.php'] = (HERE / 'src/meow_production_read.php').read_bytes()
    payload['backend/controllers/public/meow_production_read.php'] = (HERE / 'src/meow_production_read_controller.php').read_bytes()
    output.mkdir(mode=0o700)
    for name, data in payload.items():
        path = output / 'overlay' / name
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_bytes(data)
    for directory in ['entry','templates']:
        shutil.copytree(HERE / directory, output / directory)
    auxiliary = []
    for directory in ['entry','templates']:
        for path in sorted((output / directory).rglob('*')):
            if path.is_file():
                data = path.read_bytes()
                auxiliary.append({'path':path.relative_to(output).as_posix(),'bytes':len(data),'sha256':hashlib.sha256(data).hexdigest()})
    result = {'schema': 1, 'production_baseline': PINS, 'mode': 'PREPARATION_ONLY_NO_INSTALL',
              'overlay': [{'path':name,'bytes':len(data),'sha256':hashlib.sha256(data).hexdigest()} for name,data in sorted(payload.items())],
              'auxiliary': auxiliary}
    (output / 'manifest.json').write_text(json.dumps(result, indent=2)+'\n',encoding='utf-8')
    return result


if __name__ == '__main__':
    parser = argparse.ArgumentParser()
    parser.add_argument('--output',type=Path,required=True)
    parser.add_argument('--shared-source',type=Path,required=True)
    args = parser.parse_args()
    result = build(args.output,args.shared_source)
    print(json.dumps({'overlay_files':len(result['overlay']),'bytes':sum(x['bytes'] for x in result['overlay']),'installed':False}))
