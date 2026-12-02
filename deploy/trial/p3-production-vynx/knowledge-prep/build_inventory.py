"""Offline, hash-verified source metadata publisher. Never bootstraps Vynx."""
import argparse
import hashlib
import json
import re
from datetime import datetime, timedelta
from pathlib import Path
from modules import MODULES
from labels import LABELS
from source_paths import ROOT, ROWS, META, read

HERE = Path(__file__).resolve().parent
ROUTER = 'scripts/windows-php-router.php'
SHARED = ['backend/services/admin_permissions.php', 'frontend/layouts/admin/header.php',
          'frontend/layouts/admin/sidebar.php', ROUTER]


def encode(value):
    return (json.dumps(value, ensure_ascii=False, indent=2) + '\n').encode('utf-8')


def build(output):
    if output.parent.resolve() != (HERE/'artifacts').resolve() or output.exists():
        raise ValueError('Use a new knowledge-prep/artifacts child')
    router, _ = read(ROUTER)
    routes = []
    for number, line in enumerate(router.splitlines(), 1):
        match = re.search(r"'#\^([^']+)\$#'\s*=>\s*'([^']+)'", line)
        if match and (match[1].startswith('cpanel/') or match[2].startswith('backend/controllers/admin/')):
            target = match[2].split('?')[0]
            routes.append(dict(pattern=match[1], target=target, line=number,
                               target_source_verified=target in ROWS,
                               safe_view=target.startswith('frontend/pages/admin/')))
    source_cache = {}

    def evidence(path):
        if path not in ROWS:
            return None
        text, row = read(path)
        source_cache[path] = row
        refs = []
        for number, line in enumerate(text.splitlines(), 1):
            if re.search(r'vynx_admin_(?:require|can)\(|csrf|REQUEST_METHOD|function vynx_', line):
                refs.append(number)
        return dict(path=path, sha256=row['sha256'], canonicalLfSha256=row['lf_sha256'],
                    referenceLines=refs[:100], provenance='production_source_hash_verified',
                    runtimeVerified=False)

    shared = [path for path in SHARED if path in ROWS]
    if len(shared) != len(SHARED):
        raise ValueError('Shared ACL/header/router source evidence missing')
    inventory, records = [], []
    for original in MODULES:
        item = dict(original)
        paths = (['frontend/pages/admin/'+s for s in item['pages']]
                 + ['backend/services/'+s for s in item['services']]
                 + ['backend/controllers/admin/'+s for s in item['controllers']] + shared)
        refs = [e for path in dict.fromkeys(paths) if (e := evidence(path))]
        missing = [path for path in paths if path not in ROWS]
        verified_routes = []
        for path in item['paths']:
            hits = [r for r in routes if r['pattern'] == path.lstrip('/') and r['safe_view'] and r['target_source_verified']]
            if not hits:
                raise ValueError('Unsafe or unverified view path: '+path)
            verified_routes.append(dict(path=path, url='https://vynxcloud.me'+path,
                                        routerLine=hits[0]['line'], target=hits[0]['target']))
        item.update(sourceFiles=refs, unverifiedDependencies=missing, verifiedRoutes=verified_routes,
                    sourceStatus='source_verified', runtimeVerified=False, autoRefresh=False,
                    businessState='source_present_runtime_unknown', demoLive='unknown_at_runtime',
                    actualGuardEvidence='See referenceLines; publisher permissions may be stricter than legacy page guards.',
                    stateAndErrorEvidence='Features/conditions describe source constraints, not runtime execution results.')
        inventory.append(item)
        if not item['publish'] or not verified_routes:
            continue
        title, summary, aliases = LABELS[item['module_id']]
        permissions = sorted(set(item['permissions']+['ai.chat']))
        if item['module_id'] == 'admin.overview':
            permissions = sorted(set(permissions+['dashboard.view','finance.view']))
        limitations = ['Đây là hướng dẫn từ mã nguồn đã đối chiếu, không phải trạng thái hoặc dữ liệu trực tiếp.',
                       'Chat chưa thực hiện thay đổi; mọi biểu mẫu vẫn kiểm tra quyền và điều kiện ở backend.']
        if item['gaps']:
            limitations.append('Có giới hạn xác minh; chỉ hướng dẫn mở trang, không khẳng định mọi thao tác hoạt động.')
        records.append(dict(id=item['module_id'], title=title, summary=summary, aliases=aliases,
            viewPath=verified_routes[0]['path'], requiredPermissions=permissions,
            procedures=[dict(id=item['module_id']+'.inspect', title='Mở và kiểm tra '+title,
                            steps=['Mở trang '+title+'.', 'Kiểm tra bộ lọc, bản ghi hoặc biểu mẫu tại trang đích.'],
                            preconditions=['Đăng nhập cPanel và có đủ quyền được backend kiểm tra.'],
                            limitations=limitations, requiredPermissions=permissions, status='source_verified')],
            sourceFiles=[dict(path=x['path'],sha256=x['sha256']) for x in refs],
            sourceStatus='source_verified', dataScope='guidance_only', autoRefresh=False))
    pages = {p for m in inventory for p in ['frontend/pages/admin/'+s for s in m['pages']]}
    controllers = {p for m in inventory for p in ['backend/controllers/admin/'+s for s in m['controllers']]}
    actual_pages = {p for p in ROWS if p.startswith('frontend/pages/admin/')}
    actual_controllers = {p for p in ROWS if p.startswith('backend/controllers/admin/')}
    revision = hashlib.sha1(encode(records)).hexdigest()  # Content revision, NOT a deployment commit.
    observed = json.loads(META.read_text(encoding='utf-8'))['checked_utc']
    expiry = datetime.fromisoformat(observed.replace('Z','+00:00')) + timedelta(hours=48)
    bundle = dict(schemaVersion=1,origin='https://vynxcloud.me',audience='admin',publisherRevision=revision,
                  observedAt=observed,expiresAt=expiry.isoformat().replace('+00:00','Z'), records=records)
    coverage = dict(modules=len(inventory), publishedGuidanceRecords=len(records),
        deployedPages=len(actual_pages), assignedPages=len(actual_pages & pages),
        unassignedPages=sorted(actual_pages-pages), deployedControllers=len(actual_controllers),
        assignedControllers=len(actual_controllers & controllers), unassignedControllers=sorted(actual_controllers-controllers),
        routeCount=len(routes), missingRouteTargets=[r for r in routes if not r['target_source_verified']],
        semanticLimits=['No runtime business-flow tests, DB access, HTTP200 acceptance, or deployed SHA claim.',
          'Shared Commerce client and forum POST handlers are outside this admin-source capture; detailed actions remain pending.',
          'Source presence and role matrix do not prove every legacy page enforces a fine-grained guard.',
          'Only static view guidance is activated; write procedures and live reports are not published.'])
    output.mkdir(parents=True)
    files = {'inventory.json':dict(schemaVersion=1,audience='admin',checkedAt=observed,modules=inventory),
             'routes.json':dict(schemaVersion=1,routes=routes),'coverage.json':coverage,
             'admin-reference.json':bundle,
             'approved-source-manifest.json':dict(schemaVersion=1,approved=False,
                  publisherRevision=revision, files=[dict(path=p,sha256=r['sha256']) for p,r in sorted(source_cache.items())])}
    manifest = []
    for name, value in files.items():
        data = encode(value); (output/name).write_bytes(data)
        manifest.append(dict(path=name,sha256=hashlib.sha256(data).hexdigest(),bytes=len(data)))
    (output/'manifest.json').write_bytes(encode(dict(status='PREPARATION_ONLY_NOT_APPROVED',files=manifest,
        publisherRevisionMeaning='SHA1 of canonical reviewed guidance content, NOT a Git/deployment SHA.')))
    print(json.dumps(coverage,ensure_ascii=False,indent=2))


if __name__ == '__main__':
    parser=argparse.ArgumentParser();parser.add_argument('--output',type=Path,required=True)
    build(parser.parse_args().output)
