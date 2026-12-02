"""Prepare hash-pinned financial containment overlays; never apply/deploy."""
import argparse
import hashlib
import json
from pathlib import Path
import sys

HERE=Path(__file__).resolve().parent
sys.path.insert(0,str(HERE.parent/'knowledge-prep'))
from source_paths import read

PINS={
 'backend/services/meow_readonly.php':'793ca275265da8b5a2a1b4dce0d159f31240c6871844d40a2dde89bddf508f82',
 'backend/services/ai_finance.php':'5662c58dfb233ce9c66453500c65c74795fe1c23528b221a3bf88b4ccd336651',
}


def build(output):
    output=output.absolute()
    if output.parent!=HERE/'artifacts' or output.exists() or output.is_symlink():
        raise ValueError('Use a NEW child of safety-prep/artifacts')
    payload={}
    original={}
    for path,pin in PINS.items():
        text,row=read(path)
        if row['sha256']!=pin:raise ValueError('Deployed source hash changed')
        original[path]=text
    path='backend/services/meow_readonly.php'
    text=original[path]
    nl='\r\n' if '\r\n' in text else '\n'
    anchor="    $report = preg_match('/\\b(doanh thu|loi nhuan|hang cho|don can doi soat|bao cao (?:hom nay|van hanh|tong quan)|thong ke (?:hom nay|van hanh|tong quan)|(?:bao cao|thong ke).*(?:hoa don|nguoi dung|khach hang|so du|tien nap|ticket|hosting|ten mien|coupon|ton kho|cpu|ram|thang|tuan|nam))\\b/', $text)"
    if text.count(anchor)!=1:raise ValueError('Intent anchor changed')
    insert="    require_once __DIR__ . '/financial-boundary.php';"+nl+"    $financialBoundary = vynx_ai_financial_boundary($message,$audience,$user,$history,"+nl+"        static fn($id) => $db->get_row_safe('SELECT id,level,banned FROM users WHERE id=?',[$id]));"+nl+"    if ($financialBoundary !== null) return $financialBoundary;"+nl+"    require_once __DIR__ . '/admin-reference.php';"+nl+"    $adminReference = vynx_ai_admin_reference_reply($db,$message,$audience,$user,$history);"+nl+"    if ($adminReference !== null) return $adminReference;"+nl
    payload[path]=(text.replace(anchor,insert+anchor,1)).encode('utf-8')
    path='backend/services/ai_finance.php'
    text=original[path]
    start=text.index('function vynx_ai_finance_context(')
    end=text.index('// VYNX-FEATURE: AI_FINANCE | Luồng worker',start)
    replacement="""function vynx_ai_finance_context($db, array $actor): array
{
    if (!vynx_ai_finance_ready($db)) return ['available'=>false];
    try { vynx_ai_finance_actor($db,$actor); }
    catch (VynxAiFinanceDenied $error) { return ['available'=>false]; }
    // No period-bound aggregate is supplied to this legacy chat integration.
    // Do NOT send raw TOPUP samples, amounts or policy budgets for model summation.
    return ['available'=>false,'source'=>'Vynx backend / finance_context_boundary_v2',
        'scope'=>'financial_report_unavailable','reason'=>'NO_PERIOD_BOUND_AGGREGATE',
        'currency'=>'VND','collected_at'=>date(DATE_ATOM),
        'execution'=>'Chat cannot execute financial actions. Use only a separately verified period-bound backend report.'];
}

"""
    if '\r\n' in text:replacement=replacement.replace('\n','\r\n')
    payload[path]=(text[:start]+replacement+text[end:]).encode('utf-8')
    payload['backend/services/financial-boundary.php']=(HERE/'financial-boundary.php').read_bytes()
    payload['backend/services/admin-reference.php']=(HERE.parent/'knowledge-prep/admin-reference.php').read_bytes()
    text,row=read('backend/services/admin_permissions.php')
    payload['backend/services/admin_permissions.php']=text.encode('utf-8')
    output.parent.mkdir(exist_ok=True)
    output.mkdir()
    files=[]
    for path,data in payload.items():
        target=output/path;target.parent.mkdir(parents=True,exist_ok=True);target.write_bytes(data)
        files.append({'path':path,'sha256':hashlib.sha256(data).hexdigest(),'bytes':len(data),
                      'fixture_only':path=='backend/services/admin_permissions.php'})
    manifest={'schemaVersion':1,'status':'PREPARATION_ONLY','baseline':PINS,'files':files,
              'scope':'legacy_financial_claim_containment_no_new_queries','no_runtime_install':True}
    (output/'manifest.json').write_text(json.dumps(manifest,indent=2)+'\n')
    print(json.dumps({'files':len(files),'bytes':sum(x['bytes'] for x in files),'installed':False}))


if __name__=='__main__':
    parser=argparse.ArgumentParser();parser.add_argument('--output',type=Path,required=True)
    build(parser.parse_args().output)
