"""Local-only synthetic verification. Never contacts or installs on production."""
import argparse
import hashlib
import json
import os
from pathlib import Path
import shutil
import subprocess
import sys
import tempfile

HERE = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(HERE))
import build


def run(payload, shared, php):
    checks = 0
    manifest = json.loads((payload / 'manifest.json').read_text())
    for entry in manifest['overlay']:
        assert hashlib.sha256((payload / 'overlay' / entry['path']).read_bytes()).hexdigest() == entry['sha256']
        checks += 1
    for entry in manifest['auxiliary']:
        assert hashlib.sha256((payload / entry['path']).read_bytes()).hexdigest() == entry['sha256']
        checks += 1
    originals = HERE / 'audit/production-source'
    old = (originals / 'backend/services/meow_ai.php').read_bytes()
    current = (payload / 'overlay/backend/services/meow_ai.php').read_bytes()
    signature = b'function vynx_ai_send($db, array $user, array $post): array'
    legacy_signature = signature.replace(b'vynx_ai_send(', b'vynx_ai_send_legacy(')
    assert current[current.index(legacy_signature):].replace(legacy_signature, signature, 1) == old[old.index(signature):]
    assert current[:current.index(signature)] == old[:old.index(signature)]
    checks += 2
    controller = (payload / 'overlay/backend/controllers/admin/meow_ai.php').read_text(encoding='utf-8')
    old_controller = (originals / 'backend/controllers/admin/meow_ai.php').read_text(encoding='utf-8')
    controller = controller.replace("\nif (getenv('MEOW_PRODUCTION_READ_ENABLED') === '1') require_once $root . '/backend/services/meow_production_read.php';", '')
    controller = controller.replace("if (!(getenv('MEOW_PRODUCTION_READ_ENABLED') === '1' && $action === 'send') && session_status() === PHP_SESSION_ACTIVE) session_write_close();",
                                    'if (session_status() === PHP_SESSION_ACTIVE) session_write_close();')
    controller = controller.replace("'configured' => getenv('MEOW_PRODUCTION_READ_ENABLED') === '1' ? vynx_meow_production_ready() : vynx_ai_bridge_config()['ready']",
                                    "'configured' => vynx_ai_bridge_config()['ready']")
    assert controller == old_controller
    checks += 1
    # Changing a deployed anchor must be rejected, not silently rewritten.
    try:
        build.replace_once('missing', 'expected', 'replacement')
    except ValueError:
        checks += 1
    else:
        raise AssertionError('unguarded anchor')
    runtime = HERE / 'runtime'
    runtime.mkdir(exist_ok=True)
    with tempfile.TemporaryDirectory(prefix='offline-', dir=runtime) as temp:
        temp = Path(temp)
        tampered = temp / 'tampered'
        for name in build.PINS:
            path = tampered / name
            path.parent.mkdir(parents=True, exist_ok=True)
            path.write_bytes((originals / name).read_bytes() + b'\n')
        try:
            build.overlays(tampered)
        except ValueError:
            checks += 1
        else:
            raise AssertionError('Baseline tampering accepted')
        site = temp / 'site'
        services = site / 'backend/services'
        services.mkdir(parents=True)
        for source in (shared / 'backend/services').glob('*.php'):
            shutil.copyfile(source, services / source.name)
        for name in ['auth_security.php','admin_permissions.php','sales_report.php']:
            shutil.copyfile(originals / 'backend/services' / name, services / name)
        shutil.copytree(payload / 'overlay', site, dirs_exist_ok=True)
        for source in sorted((payload / 'overlay').rglob('*.php')) + sorted((payload / 'entry').glob('*.php')) + [HERE / 'templates/private-factory.php']:
            completed = subprocess.run([str(php), '-n', '-l', str(source)], capture_output=True, timeout=20)
            assert completed.returncode == 0, completed.stderr.decode(errors='replace')
            checks += 1
        environment = dict(os.environ, P3_PRODUCTION_OFFLINE_TEST='1')
        result = subprocess.run([str(php), '-n', '-d', 'extension_dir=' + str(php.parent / 'ext'),
                                 '-d', 'extension=pdo_sqlite', '-d', 'extension=mbstring',
                                 str(HERE / 'tests/production.php'), str(site), str(temp)],
                                env=environment, capture_output=True, timeout=120)
        print(result.stdout.decode(errors='replace'), end='')
        if result.returncode:
            print(result.stderr.decode(errors='replace'), end='')
            raise RuntimeError('Synthetic PHP tests failed')
    print(f'PASS {checks} packaging/default-off/syntax checks; no install/network.')


if __name__ == '__main__':
    parser = argparse.ArgumentParser()
    parser.add_argument('--payload', type=Path, required=True)
    parser.add_argument('--shared-source', type=Path, required=True)
    parser.add_argument('--php', type=Path, required=True)
    args = parser.parse_args()
    run(args.payload.resolve(strict=True), args.shared_source.resolve(strict=True), args.php.resolve(strict=True))
