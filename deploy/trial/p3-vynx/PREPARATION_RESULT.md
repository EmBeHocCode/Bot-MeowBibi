# P3 Vynx Local Preparation Result

Checked 2026-12-02, Asia/Bangkok. All work is confined to the new
`E:/Basjoo/deploy/trial/p3-vynx/` directory. Nothing was committed or published.

## Delivered

- Safe tracked-source selector/copy script and allowlist with pinned source HEAD,
  traversal/reparse rejection, footprint caps, hashes, no overwrite and no cleanup.
- Eight-table synthetic MySQL schema, five fixture identities, deterministic
  monthly-report expectations, operator-JSON-driven private SQL/secret generator.
- Generated config, private read factory, synthetic login adapter and bounded
  FPM router; original Console/bootstrap/service/UI source unchanged.
- PHP INI/FPM pool and TLS-only Nginx location snippet aligned to bot-owner paths.
- SELECT-only staging preflight, offline tests and detailed operator handoff.

Final local payload:
`E:/Basjoo/deploy/trial/p3-vynx/artifacts/candidate-20261202-c/`

Source identity:
`C:/Users/Meow/.codex/visualizations/2026/10/26/vynx-catalog-release`
at HEAD `5d1f9cd95339213215cf21358da20859f0f2f558`, with selected working-tree
bytes recorded individually. The candidate has 1,397 tracked source files /
28,927,159 bytes (27.59 MiB), plus four tiny synthetic overlays and the manifest.
`site/` mounts at `/vynx`; `entry/` at `/p3-php-entry`; factory stays outside
webroot. No original configuration, env, customer files or database were copied.

## Executed Evidence

```powershell
python E:/Basjoo/deploy/trial/p3-vynx/test_preparation.py --php C:/xampp/php/php.exe --bundle E:/Basjoo/deploy/trial/p3-vynx/artifacts/candidate-20261202-c -v
```

**17 tests passed, 0 skipped, 26.956 seconds**, PHP CLI 8.2.12 / Python 3.15.2.
These are preparation tests, not counts of HTTPS journeys or SQL migrations.
Final rerun after the empty-schema initialization adjustment: **17/17 passed,
0 skipped, 1.702 seconds** (warm filesystem cache).

Coverage includes all candidate source/overlay hashes, allowed and forbidden
paths, output boundary, unchanged Console source selection, PHP syntax, actual
Composer eager autoload, early production guards, private synthetic generation,
distinct keys/passwords, exact five-table SELECT grants in generated SQL,
existing-output refusal, fixed synthetic DB/socket paths, separate session name,
bounded route actions, literal HTTPS assertion and same-origin CSP.

The final generator supports the entrypoint-created EMPTY `p3_synthetic` schema
with `CREATE DATABASE IF NOT EXISTS`. The operator must assert zero tables and
no existing fixture principals first. Table/user creation remains fail-closed
on existence; no reset/upsert/migration of existing data is permitted.

The runtime generator was exercised only with locally generated throwaway
**test** JSON in a private test directory. Tests removed their own temporary
files. No existing AWS/operator secret file was read. The actual AWS runtime
secrets remain operator-owned and are only consumed there when approved.

The first broad asset plan hit the local 128 MiB source cap and stopped without
copying. The asset allowlist was narrowed to Console dependencies. Candidates
`a` and `b` are superseded local snapshots, retained rather than cleaned/pruned.
Two later small edits removed unused metadata/imports only; final source and
overlay bytes in candidate `c` are unchanged by those edits.

## Not Executed / Remaining Gates

No SSH/cloud/Docker operations, server changes, package installs, live/synthetic
DB connections, HTTP requests or model calls were made by this task. The actual
MariaDB 11.4 import, app/read grants, PHP 8.3 Alpine image/extensions, socket
UID/mode, private file ACLs, trusted TLS/CA/DNS/Host setup, authenticated Console
browser tests and measured memory/disk footprint remain pending with bot owner.
`verify_synthetic.php` is ready but has not been executed against a database.

The isolated login is an adapter using the real Vynx session-establishment code,
not evidence of production login/CAPTCHA/Google/2FA acceptance. Legacy UI controls
outside the P3 route allowlist are intentionally unavailable. The original
legacy-bridge readiness banner can appear while the separate staging send
transport is usable. CDN-dependent icons/widgets are blocked by staging CSP.

No payment, provider, customer-support, memory-sync or production route is opened.
The operator must still enforce total hard memory <=800 MiB and additional disk
<=1.5 GiB, including pulled/build layers and DB files. No pruning or production
reuse is a valid workaround. Real model attempts used by this task: **0**.
