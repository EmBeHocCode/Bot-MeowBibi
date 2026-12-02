# Production PHP Preparation Handoff

2026-12-02. **Code prepared locally; NOT installed or enabled.** No original
Vynx/Basjoo source changed, no Python/.github files touched, no commit/push,
remote operation, real DB/model/provider request or credential read in this
implementation step. Prior read-only audit remains historical evidence.

## Deliverables

| File/group | Responsibility |
| --- | --- |
| `src/meow_production_read.php` | Default-off production config/proxy/S2S gates, lazy monthly-only gateway, strict request validation, actual session ticket preparation, response/deadline primitive reuse, exact five-table grants |
| `src/meow_production_read_controller.php` | POST-only JSON callback; no bootstrap/session/app DB; body<=8 KiB, response<=64 KiB; sanitized errors |
| `build.py` | Pins exact deployed controller/service hashes and frozen shared-primitives manifest; generates NEW payload, no apply/install mode |
| `entry/{admin,callback}-router.php` | Two restricted loopback workers, no file/default static fallthrough; main listener8080 untouched |
| `templates/private-factory.php` | Private JSON credential path, lazy SELECT-only PDO, exact five tables, MariaDB statement deadline2s, separate store |
| `templates/caddy-routes.conf` | Exact admin+consume/read paths only, literal trusted proxy TLS marker |
| `ops/Test-DeploymentBaseline.ps1` | Read-only deployed baseline/payload/collision verification, never overwrites |
| `ops/WorkerLauncher.cs` | Native Job Object launcher, hidden suspended child, one process, OS private-memory cap, strict resource gate, no install/restart loop |
| `tests/{production.php,run.py}` | Synthetic local contracts, original deployed send/ACL/search preservation, real ticket/session/SQL helper execution with SQLite+transport stubs |

The latest frozen payload/checksum and test counts are recorded in
`PREPARATION_RESULT.json` at handoff. Superseded local candidates stay ignored;
do not copy them or `audit/`, `runtime/`, test sessions, DB files or compiled
development binaries to production/Git.

## Build And Test Locally

```powershell
python E:/Basjoo/deploy/trial/p3-production-vynx/build.py --output E:/Basjoo/deploy/trial/p3-production-vynx/artifacts/NEW-candidate --shared-source E:/Basjoo/deploy/trial/p3-vynx/artifacts/candidate-20261202-c/site
python E:/Basjoo/deploy/trial/p3-production-vynx/tests/run.py --payload E:/Basjoo/deploy/trial/p3-production-vynx/artifacts/NEW-candidate --shared-source E:/Basjoo/deploy/trial/p3-vynx/artifacts/candidate-20261202-c/site --php C:/xampp/php/php.exe
```

The builder emits ten PHP overlay files plus restricted entry/templates. It
hash-checks the production snapshot before transformation. Existing service
helpers/search code and the ENTIRE legacy send body remain byte-identical
(only the legacy function name changes). Flag-off `vynx_ai_send` delegates
directly to that original body without loading production helpers. The generated
production send is mechanically derived from the same deployed reserve/history/
transaction code, replacing only the legacy network/direct-reply path and adding
finance/session/CSRF checks. No hidden fallback/retry when selected production fails.

Controller changes are three small overlays: conditional helper import, keep
session open for SELECTED send until ticket issue, and honest selected production
`configured` readiness. Removing those three hunks restores the deployed
controller exactly; list/search/ownership/other actions are not replaced by old
local code. Manual connection/settings retain legacy behavior and are not newly
accepted as production-tool health checks. Existing support chat does not call
`vynx_ai_send` and is not opted into this path.

## Confirmed Contract

```text
APP_ENV=production
MEOW_PRODUCTION_READ_ENABLED=1   # ONLY explicit opt-in; absent/0 => legacy/off
MEOW_PRODUCTION_CHAT_KEY=<new private production value>
MEOW_PRODUCTION_READ_KEY=<different new private production value>
MEOW_PRODUCTION_CHAT_URL=https://<approved-bot-origin>/api/internal/vynx-production-read-chat
VYNX_PRODUCTION_READ_ORIGIN=https://vynxcloud.me
VYNX_PRODUCTION_APP_ROOT=C:/Sites/VynxCloud
MEOW_PRODUCTION_FACTORY_FILE=<new private factory outside webroot>
MEOW_PRODUCTION_DB_CONFIG_FILE=<new private JSON outside webroot>
```

Callbacks: `/api/meow-production-read/consume` and `/read`. No staging flag/key,
test login or APP_ENV spoofing. Shared immutable `MeowStagingChatTurn` is reused
only as the tested TLS/envelope/deadline class; original stage prepare/transport
gates still deny production and are tested as such. Actual production config
validates distinct keys, fixed HTTPS URL/path/origin, no credentials/query/
fragment/IP-literal origin and no reuse of nonempty stage/legacy/admin/API keys.
Operator must separately prove generated keys are new when legacy/stage keys are
not present in the sanitized worker environment.

The production wrapper exposes EXACT finance.view + get_monthly_sales to Python.
Unsupported methods/tools/input are rejected before opening PDO. The private
factory is lazy: malformed/expired/non-admin-channel/initial-missing-finance
stored tickets fail before services construction/ANY SQL. Current role/session/
owner revocation must still be verified by identity SQL; those denials execute
ZERO business/report SQL. Current DB permissions are never inferred from a model
or browser role. The original shared gateway revalidates after read and before
delivery; the generated send rechecks finance/owner under the final DB lock.

Only report scope `verified_live_vps` is supported: matching legacy paid
buy/renew/upgrade invoices, not wallet, profit, Hosting or all Commerce/QR revenue.

## Private Database/Store Template

Private JSON keys: `host` must equal127.0.0.1, `database`, `username`, `password`
(>=32 bytes), `ticket_store`. No real values or sample password are included.
The operator creates the SELECT-only principal only after resource/test gates;
this package creates NO schema, rows, account or grants.

The five exact per-table SELECT grants are users,auth_sessions,
vynx_ai_conversations,tbl_invoices,vps_checkout. Missing/extra/global/write/role/
grant-option privileges fail. The trusted factory sets MariaDB session
max_statement_time=2 (actual server execution deadline) and timezone+07:00.
Unsupported server behavior fails closed; it must be verified on the exact server
version later. PDO connection timeout is separately2s. PDO_SQLite used in tests
is NOT evidence that these live grants/deadline work.

The factory/template and store must be outside webroot, not symlinks/reparse
paths, with reviewed Windows DACLs for only the two intended worker identities
and operators. No broad permission changes to the existing secrets directory.
Windows parent-junction/DACL/atomic rename/flock and concurrent-worker behavior
remain actual Windows-runtime acceptance gates, not proven by local path checks.
The admin worker must reuse the real PHP session name/path/identity access so
existing login sessions continue working; the callback never loads sessions.

## Worker/Proxy Preparation

Proposed bindings are admin127.0.0.1:18081 and callback127.0.0.1:18082, rechecked
for collisions by launcher. Caddy's existing TLS site routes only the exact
listed paths. Its literal `X-Vynx-Production-TLS: https` replaces client input;
PHP also requires socket peer loopback and exact configured Host/origin. It does
not accept arbitrary X-Forwarded-Proto as proof of TLS. Main website8080 and all
other sites/support/payment routes remain untouched.

Compile the launcher with the existing .NET Framework compiler (no install):

```powershell
C:/Windows/Microsoft.NET/Framework64/v4.0.30319/csc.exe /nologo /target:exe /out:<NEW-owned-output.exe> E:/Basjoo/deploy/trial/p3-production-vynx/ops/WorkerLauncher.cs
<NEW-owned-output.exe> --self-test
```

Only compilation and struct-layout self-test were executed locally. Self-test
creates NO Job Object or PHP worker and does not skip a real launch gate. The
actual launch interface, for a FUTURE approved operator run, is four arguments:
role(admin|callback),php.exe path,app root,private entry root. No secret may be
passed in CLI arguments. The launcher requires production+explicit flag, private
entry/logs paths outside app root, no reparse ancestors, unique role mutex, at
least256MiB free RAM AND pagefile/commit headroom for300consecutive one-second
samples, then a port recheck. It never auto-installs or registers a task.

PHP child starts suspended/hidden, is assigned to a Windows Job Object BEFORE
resume, with active-process limit1, kill-on-owned-job-close and OS process-memory
limits96MiB admin/64MiB callback. PHP allocation caps64M/32M, request timeout55s,
no uploads, post body64K, private per-worker error logs. Child environment is
allowlisted to OS basics+the new production variables, not legacy API/model/root
secrets. No automatic retries/restarts or unrelated service stops. Failure to
assign a nested job, resource/path/mutex/collision check or resume fails closed;
only the new suspended/owned child is terminated.

Do NOT run launcher now: latest bot-owner resource probe was approximately69MiB
free on Azure, not a five-minute pass. Actual Job Object memory enforcement,
concurrent startup peaks, shared Windows sessions, process identities, logs/DACLs,
request timeouts, proxy cert/CA/Host handling and real schema/grants still need
isolated Windows acceptance with adequate headroom. No upgrade/cost change is
part of this package.

## Rollback And Remaining Runtime Gates

Back up/pin exact deployed files and Caddy/task/config metadata privately, run
the read-only baseline guard, and review per-file diffs before any copying.
No installer/deployer is included. No production config/credential overwrite is
authorized merely by building a payload. Keep deployment tracking work owned by
the bot chat separate; this package touches no GitHub workflow/helper.

Rollback routing to existing main8080 restores the original flag-off path in
the main process; turn off Python production opt-in, then stop only new owned
workers/restore exact overlays through the approved procedure. Environment flags
of an already running worker are NOT live toggles: changing a parent env does
not reconfigure its child. Do not rely on that for rollback. Keep private ticket/
failed-chat evidence; do not delete financial rows/history or retry an uncertain
turn. Main website/bot/services are not restarted by this preparation.

Outstanding: resource gate; Windows synthetic end-to-end on production-derived
source; actual principal/schema/uniqueness/deadline/ACLs; verified real API+callback
HTTPS; normal-session/owner/CSRF/revocation/concurrency acceptance; reviewed
rollback and explicit cutover. Real user data is used only after those gates.
