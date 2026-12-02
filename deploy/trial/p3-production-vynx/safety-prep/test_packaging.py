"""Offline structural, pinned-diff, PHP lint and source-only refresh tests."""
import hashlib
import json
import os
from pathlib import Path
import subprocess
import sys
import tempfile
import unittest

HERE=Path(__file__).resolve().parent
sys.path.insert(0,str(HERE.parent/'knowledge-prep'))
from source_paths import read
from build import PINS

PHP=Path('C:/xampp/php/php.exe')
K=HERE.parent/'knowledge-prep'
S=Path(os.environ['VYNX_TEST_SAFETY_CANDIDATE']).resolve(strict=True)
B=Path(os.environ['VYNX_TEST_KNOWLEDGE_CANDIDATE']).resolve(strict=True)


def sha(data):
    return hashlib.sha256(data).hexdigest()


class Packaging(unittest.TestCase):
    def test_manifest_and_lint(self):
        manifest=json.loads((S/'manifest.json').read_text())
        self.assertEqual(sum(not x['fixture_only'] for x in manifest['files']),4)
        for row in manifest['files']:
            with self.subTest(path=row['path']):
                self.assertEqual(sha((S/row['path']).read_bytes()),row['sha256'])
                result=subprocess.run([str(PHP),'-l',str(S/row['path'])],capture_output=True,text=True,encoding='utf-8',errors='replace')
                self.assertEqual(result.returncode,0,result.stdout+result.stderr)
        self.assertEqual(manifest['baseline'],PINS)

    def test_only_intended_existing_functions_changed(self):
        readonly,_=read('backend/services/meow_readonly.php')
        patched=(S/'backend/services/meow_readonly.php').read_text(encoding='utf-8')
        original=readonly.replace('\r\n','\n')
        start=patched.index("    require_once __DIR__ . '/financial-boundary.php';")
        end=patched.index('    $report = preg_match(',start)
        self.assertEqual(patched[:start]+patched[end:],original)
        finance,_=read('backend/services/ai_finance.php')
        finance=finance.replace('\r\n','\n')
        patched=(S/'backend/services/ai_finance.php').read_text(encoding='utf-8')
        marker='// VYNX-FEATURE: AI_FINANCE | Luồng worker'
        start=finance.index('function vynx_ai_finance_context(')
        end=finance.index(marker,start)
        new_start=patched.index('function vynx_ai_finance_context(')
        new_end=patched.index(marker,new_start)
        self.assertEqual(finance[:start],patched[:new_start])
        self.assertEqual(finance[end:],patched[new_end:])

    def test_inventory_coverage(self):
        coverage=json.loads((B/'coverage.json').read_text(encoding='utf-8'))
        self.assertEqual(coverage['assignedPages'],coverage['deployedPages'])
        self.assertEqual(coverage['assignedControllers'],coverage['deployedControllers'])
        self.assertEqual(coverage['publishedGuidanceRecords'],35)
        self.assertEqual(coverage['missingRouteTargets'][0]['target'],'backend/controllers/admin/withdraw.php')
        bundle=json.loads((B/'admin-reference.json').read_text(encoding='utf-8'))
        self.assertNotIn('admin.vps-reconciliation',[r['id'] for r in bundle['records']])
        for record in bundle['records']:
            self.assertEqual(record['dataScope'],'guidance_only')
            self.assertFalse(record['autoRefresh'])

    def test_unchanged_original_readonly_regression(self):
        from source_paths import LOCAL
        test=(LOCAL/'tests/meow-readonly.php').read_text(encoding='utf-8-sig')
        old="require dirname(__DIR__) . '/backend/services/meow_readonly.php';"
        self.assertEqual(test.count(old),1)
        path=str(S/'backend/services/meow_readonly.php').replace('\\','/')
        test=test.replace(old,"require '"+path+"';",1)
        directory=Path(tempfile.mkdtemp(prefix='legacy-regression-',dir=HERE/'artifacts'))
        harness=directory/'original-test.php';harness.write_text(test,encoding='utf-8')
        env=dict(os.environ,VYNX_ADMIN_REFERENCE_ENABLED='0')
        result=subprocess.run([str(PHP),str(harness)],capture_output=True,text=True,encoding='utf-8',errors='replace',env=env)
        self.assertEqual(result.returncode,0,result.stdout+result.stderr)
        (directory/'result.txt').write_text(result.stdout,encoding='utf-8')

    def test_refresh_unchanged_and_drift(self):
        directory=Path(tempfile.mkdtemp(prefix='refresh-fixture-',dir=HERE/'artifacts'))
        root=directory/'web';private=directory/'private';root.mkdir();private.mkdir()
        source=root/'backend/services/synthetic.php';source.parent.mkdir(parents=True)
        source.write_text('<?php // synthetic source fixture\n',encoding='utf-8')
        source_hash=sha(source.read_bytes())
        bundle=json.loads((B/'admin-reference.json').read_text(encoding='utf-8'))
        bundle['records']=bundle['records'][:1]
        bundle['records'][0]['sourceFiles']=[dict(path='backend/services/synthetic.php',sha256=source_hash)]
        bundlefile=private/'bundle.json';bundlefile.write_text(json.dumps(bundle),encoding='utf-8')
        manifest=dict(schemaVersion=1,approved=True,publisherRevision=bundle['publisherRevision'],
            files=[dict(path='backend/services/synthetic.php',sha256=source_hash)])
        manifestfile=private/'manifest.json'

        def run_manifest(value):
            manifestfile.write_text(json.dumps(value),encoding='utf-8')
            return subprocess.run([str(PHP),'-d','memory_limit=16M',str(K/'refresh-reference.php'),
                str(root),str(bundlefile),sha(bundlefile.read_bytes()),str(manifestfile),
                sha(manifestfile.read_bytes()),str(private/'observation.json')],capture_output=True,text=True,encoding='utf-8',errors='replace')

        result=run_manifest(manifest)
        self.assertEqual(result.returncode,0,result.stderr)
        self.assertLessEqual(json.loads(result.stdout)['peakBytes'],16*1024*1024)
        receipt=(private/'observation.json').read_bytes()
        unapproved=dict(manifest,approved=False)
        self.assertNotEqual(run_manifest(unapproved).returncode,0)
        self.assertEqual((private/'observation.json').read_bytes(),receipt)
        incomplete=dict(manifest,files=[dict(path='backend/services/other.php',sha256=source_hash)])
        self.assertNotEqual(run_manifest(incomplete).returncode,0)
        source.write_text('<?php // intentionally changed synthetic source\n',encoding='utf-8')
        result=run_manifest(manifest)
        self.assertNotEqual(result.returncode,0)
        self.assertEqual((private/'observation.json').read_bytes(),receipt)
        pending=list(private.glob('pending-*.json'));self.assertEqual(len(pending),1)
        self.assertNotIn('intentionally changed',pending[0].read_text())


if __name__=='__main__':
    unittest.main(verbosity=2)
