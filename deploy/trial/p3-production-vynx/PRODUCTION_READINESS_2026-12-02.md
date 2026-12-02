# P3 Admin Monthly Sales: Production Readiness Audit

Status: **NOT READY TO ENABLE**. Read-only preflight, 2026-12-02 Asia/Bangkok.
This document is a bounded proposal, NOT authorization to change runtime.

## 1. Scope And Evidence Boundaries

Requested production capability: existing authenticated Vynx cPanel chat may read
the existing verified-live-VPS monthly-sales report through one-use PHP tickets.
Only `get_monthly_sales`, with `ai.chat` and `finance.view`, is in scope.
Not customer support, other tools, all-site revenue, payments or resource control.

Read-only SSH connected through the existing `vynx-azure` alias. Source hashes,
task/process/listener metadata, selected proxy/launch structure, selected
nonsecret environment flags and ACLs were inspected. Six allowlisted application
source files were copied into this NEW directory for immutable comparison.
No original application or configuration was executed. No database connection,
schema query, customer/session/financial row access, secret/config credential
read, HTTP/model request, process start/restart, grant, deployment, Git commit or
push was performed by this task. No private env file was read. No full Caddy or
PHP configuration was copied or displayed; only structural metadata was emitted.

The bot owner's AWS observations/commit `fd3f1fa` and its staging results are
separate evidence, not independent production verification by this audit.

## 2. Exact Source Identity

Local reference is `C:/Users/Meow/.codex/visualizations/2026/10/26/vynx-catalog-release`,
HEAD `5d1f9cd95339213215cf21358da20859f0f2f558`, with existing dirty files
preserved. Ambient LittleCloud is NOT the Vynx source.

Production root: `C:/Sites/VynxCloud`, host `digital-shop-se`. No `.git` directory
exists there, so production Git HEAD cannot be inferred. File hashes, not local
HEAD or staging status, identify deployed bytes. Source-only snapshots live at
`audit/production-source/`; see `audit/PRODUCTION_SOURCE_MANIFEST.json`.

| Source path | Current production SHA-256 | Relationship to current local |
| --- | --- | --- |
| `backend/controllers/admin/meow_ai.php` | `86f07ac17b585e58914d76232d4bf5852d47c59651bdb1d945e4cde061ece6bc` | Different; preserve production search/controller behavior |
| `backend/services/meow_ai.php` | `6ed701369028c9d0b25fc3a159219bc2eeb7c8fd023e0f2cf0df8f3cc0006af6` | Different; local has staging/telemetry, production has search helper |
| `backend/services/sales_report.php` | `53e857fc860683996bba921c5f3bed7daa542bdbf9f80e2cf9f4a2224a5c1dfc` | Identical |
| `backend/services/admin_permissions.php` | `8540d07ab7acbd543d9dfc743f5133bdbbab9e8ec8da743b6ab517e5e2eb00eb` | Identical |
| `frontend/pages/admin/meow-ai.php` | `41ebb8bb4f5bd31de21f367915d44dc0e14770b2a2834456e20809fec9f2d463` | Identical; metadata/hash only, no snapshot needed |
| `scripts/windows-php-router.php` | `b5245665aad07b7dea9f5fd3dd3b7d51483b068d07d5e6c7c7aef68f1da867eb` | Different; no callback route |
| `backend/services/auth_security.php` | `f0c4faaa6b9f243ddb075b9e5cc739b26e3dbbb958f1134e2687986187cb030e2` | Production snapshot captured; original proxy/session logic retained |

Production `.htaccess` hash is
`fa5fe8e7c5523b8643ec8d7369c984d589b2e92a994794596e2fd83fbde60ef5`.
It is not the active Windows server router. Adding an Apache rewrite alone is
not a working Windows callback deployment.

The following P3 source files are absent on production:
`backend/services/meow_staging_chat.php`, `meow_read_gateway.php`,
`meow_read_facade.php`, `meow_read_http.php`, and
`backend/controllers/public/meow_read.php`. Their existence in local/staging
does not mean they are deployed or production-enabled.

## 3. Verified Production Transport And Blockers

Current request topology:

```text
HTTPS vynxcloud.me
  -> Caddy (C:/Caddy/Caddyfile)
  -> 127.0.0.1:8080
  -> Windows PHP 8.2 built-in server, SINGLE worker
  -> C:/Sites/VynxCloud/scripts/windows-php-router.php
```

`VynxCloudPHP` is running as SYSTEM, cwd `C:/Sites/VynxCloud`, using
`run-vynx.cmd`; process PID 3624, bind `127.0.0.1:8080`, one observed thread.
`VynxCloudCaddy` is running as SYSTEM, PID 2084. MariaDB PID 2060 runs as
`NT SERVICE/MariaDB`. The separate presentation site is PID 2032,
`100.118.136.32:8097`; it must NOT be reused as a production callback worker.

Caddy's active config path/hash:
`C:/Caddy/Caddyfile`,
`abf3676d3f95479d053cad44f739fd601cecc80a8445522fdb092b222b003fcd`.
Its Vynx upstream is `127.0.0.1:8080`; there is no `meow-read` route.
Other existing upstreams/listeners were not changed or repurposed.

### Blocker A: Re-entrant Callback Deadlock

The staging design has a PHP request waiting for Python, while Python calls
PHP `/consume` and `/read`. Pointing those callbacks to the SAME single Windows
PHP built-in server makes it wait on itself. Staging Linux FPM had two workers;
that does not prove this Windows topology works.

A dedicated callback worker is the minimal **deadlock** fix. It is not by itself
full website isolation: synchronous admin send left on the main single worker
can still block all other webshop requests while waiting up to 45 seconds.
Legacy send already has blocking network calls; that is not a reason to call
this acceptable production performance.

Recommended bounded topology for the next approved implementation:

```text
Caddy default webshop -> existing 127.0.0.1:8080, unchanged
exact /model/admin/meow-ai -> dedicated admin PHP worker A
exact /api/meow-read/consume|read -> dedicated read-only callback worker B
```

Both new workers bind ONLY unused loopback ports, selected and rechecked at
cutover; no public/Tailscale PHP listener. Existing `/cpanel/meow-ai` HTML can stay
on the main worker. Worker A reuses real sessions/bootstrap/chat DML; worker B
has no app bootstrap or app DB credential and uses only the read principal.
Two workers prevent the long admin call from blocking its own callbacks or the
main webshop. A measured multi-worker Windows FastCGI host is an alternative,
but changing the whole web serving stack is NOT a small P3 change.

An alternative with one new admin worker and callbacks on the main webshop
avoids self-deadlock but exposes website responsiveness to report SQL latency.
It needs a separately approved explicit DB statement deadline and load tests;
it is not the recommended default. No alternative was implemented.

### Blocker B: No Safe Resource Headroom Established

Observed at 2026-12-02 13:27:31 UTC / 20:27:31 Asia/Bangkok:

| Process | PID | Working set MiB | Private bytes MiB | Historical peak working set MiB |
| --- | --- | --- | --- | --- |
| Main PHP | 3624 | 0.28 | 15.91 | 84.70 |
| Demo PHP | 2032 | 0.27 | 8.61 | 80.58 |
| Caddy | 2084 | 14.41 | 73.50 | 76.11 |
| MariaDB | 2060 | 15.50 | 474.76 | 92.87 |

Physical RAM total is 1,043,196 KiB (1,018.75 MiB). Free physical RAM moved from
113,132 KiB (110.48 MiB) to 136,144 KiB (132.95 MiB) during this read-only audit.
Small PHP working sets are not safe active-load capacity estimates: private
allocations and historical peaks are much larger. These are observations of
existing processes, NOT measurements of a proposed callback/admin worker.

Proposed trial controls, to be approved/tested rather than assumed effective:
callback PHP allocation limit 32 MiB, admin 64 MiB, each inside an OS-enforced
Windows Job Object with one PHP process and a measured hard private-memory cap
(initial design targets callback 64 MiB/admin 96 MiB). A PHP `memory_limit` alone
does not cap the whole native process. Account for launcher/watchdog memory,
time limits, request/body/output caps and process restart limits too. Task
Scheduler alone is not a process-memory limiter.

Do not start these workers now. One reasonable conservative trial prerequisite
is >=256 MiB free physical RAM sustained for five minutes before bounded load,
plus measured system commit/page headroom; the operator should set and justify
the final gate. Current measurements do not satisfy that proposed prerequisite.
Obtain headroom through an explicitly approved capacity change or reviewed
alternative, not by stopping unrelated bots/services or relying on paging.

### Blocker C: Private Factory, Principal, Schema And Effective Config Unverified

Targeted private-directory metadata found legacy Meow release/env artifacts but
no identified P3 factory/ticket store. Absence was confirmed for the production
P3 source paths; no recursive read of private files was performed. The machine
and SSH user's APP_ENV/read/staging/factory flag variables were absent. The PHP
launcher references a private Meow env file, whose contents were NOT read.
Therefore the PHP process's effective APP_ENV/keys/factory configuration is
**UNKNOWN**, not proven production/staging/off merely from the SSH environment.

Private root `C:/Sites/VynxCloud-secrets` has explicit FullControl ACL entries
for SYSTEM, Administrators and the operating user only. That is useful parent
metadata, not proof of a new factory/store's actual child ACLs or runtime access.
The new callback identity will need least-privilege explicit file access without
making this entire secrets parent readable. Separately, the current Caddy config
allows Authenticated Users Modify; any future privileged proxy change should
include a narrowly approved integrity/ACL review. No ACL was changed by this audit.

INI metadata lists mysqli/pdo_mysql/mbstring/curl extension directives. Runtime
loading, CA trust and actual private-factory access remain acceptance checks.
No production DB principal, table/column/index existence or SHOW GRANTS result
was queried because no dedicated audit/read credential was supplied and reading
the existing app config/secret files was excluded. Do NOT substitute staging
schema/grants evidence or invoke bootstrap to discover them.

## 4. Minimal Production-Specific Source Proposal

All file names below are PROPOSED, not implemented release files.

| Change | Exact bounded responsibility |
| --- | --- |
| New `backend/services/meow_production_read.php` | Explicit opt-in production transport/issue helper; require APP_ENV=production plus a default-off dedicated production read flag, protected production endpoint/key/factory configuration and admin ai.chat+finance.view. Preserve the existing ticket, TTL/quota, IDs, timeout, response validation and final delivery revalidation. Do not relax staging gates. |
| New `backend/controllers/public/meow_production_read.php` plus private callback-only router outside webroot | Strict POST consume/read only; bounded JSON, Bearer, TLS/proxy validation, fixed factory. Enforce get_monthly_sales ONLY BEFORE any read/SQL. No public issue, arbitrary file/static serving, SQL, support channel or mutation route. |
| Reused reviewed `meow_read_gateway.php`, `meow_read_facade.php`, `meow_read_http.php` and required telemetry primitive if used | Keep identity/session/room/expiry/revocation checks. Preserve stage-only transport gate. The NEW production gate is distinct, not APP_ENV spoofing or an unconditional allow. Make the production boundary narrow even if shared classes know other tools. |
| Small overlay on DEPLOYED `backend/services/meow_ai.php` | Flag-off executes existing send unchanged. Flag-on skips legacy capability/provider path, reserves message with existing transaction/owner/rate locks, issues trusted admin ticket, calls production transport once, validates delivery, commits existing chat pair. Failure is unavailable/failed pending, not automatic legacy/model fallback. Preserve production search helper. |
| Small overlay on DEPLOYED `backend/controllers/admin/meow_ai.php` | Keep original access/action/CSRF checks and all unrelated actions/search/ownership. For selected send only, retain active session until ticket issue then release lock. Current line 30 closes it too early for issueCurrent; do not reopen a session to fabricate identity later. State/configured uses honest selected production readiness and the same filtered fields, not the staging adapter. |

The main Windows router need not be changed when both new exact endpoints are
routed by Caddy to their own restricted routers. If a fallback mapping is later
required, patch the deployed Windows router without replacing its other rules.
`.htaccess` is optional Apache parity only, not production activation. No UI
redesign, auth replacement, Cart, broader reports, synthetic login or fixtures
are deployed to production.

### Server-Enforced Monthly-Only Boundary

The current generic gateway identity offers more tools than this MVP. Python's
single-tool selection and missing SELECT grants must NOT be the only barriers.
The production wrapper must reject any read tool other than exact
`get_monthly_sales` before dispatch, validate exact input `{month:YYYY-MM}`, and
permit only admin-channel actors with `finance.view`. Consume must reject
non-admin/missing-finance actors and expose only the narrowed finance permission/
monthly tool to Python. Shared internal ticket validation may retain its original
stored binding; do not forge/overwrite actor/session state to narrow the response.
Negative tests must demonstrate zero SQL/model calls on forbidden tools/channels.

The original gateway must still revalidate at issue, consume, read, post-read and
delivery; the original service must recheck actor/owner at pending reservation
and final chat transaction. No web/browser/model actor claims or ai_bot shortcut.
Existing staff/SP-admin RBAC is preserved, not reinterpreted as exact role admin.

### Dedicated Database Access And Private State

Create a NEW, named production read principal through an approved operator
procedure. It needs SELECT on exactly these FIVE tables in the actual Vynx
schema, no schema/global wildcard, DML/DDL, role, grant option or app/root login:

| Table | Required column metadata |
| --- | --- |
| `users` | id, level, banned |
| `auth_sessions` | id, user_id, session_digest, revoked_at, expires_at, idle_expires_at |
| `vynx_ai_conversations` | id, owner_id, archived |
| `tbl_invoices` | id, user_id, status, amount, created_at |
| `vps_checkout` | invoice_id, user_id, amount, status, operation, request_json, updated_at |

Use per-table SELECT because the current grant validator does not support column
grants. The private factory returns the exact gateway/facade pair; its PDO uses
this principal only. Both trusted sender and callback share the SAME new private
ticket-store directory, outside webroot and any HTTP-accessible backup area. On
Windows, explicitly verify DACLs, service identities, canonical paths, symlink/
reparse behavior, atomic replacement/flock and denial to unrelated identities.
No copying sessions/customers into the store or loading app bootstrap in callback.

Operator metadata acceptance must confirm the five tables/columns, matching
integer/decimal semantics and relevant unique/index constraints (especially
vps_checkout.invoice_id join uniqueness), plus representative EXPLAIN/query-cost
evidence without returning report/customer rows. Add a tested server-side
statement deadline to the dedicated MariaDB read session; PDO's connection timeout
alone must not be called a proven SQL execution deadline. No financial migration
or historical-row update is proposed by this audit.

### TLS, Proxy And Production Flags In Both Apps

Keep APP_ENV=production. Add a separate explicit opt-in in PHP AND Python with
protected server configuration, narrow production origin/endpoint allowlists and
independent production chat/read keys (different from staging and legacy/admin
keys). Never point production at the synthetic stack or enable its test login.
AWS main API currently has no verified production admin TLS path according to
the bot owner; a real trusted HTTPS endpoint and callback trust chain are required.

Caddy routes ONLY the exact two callback paths to the new read worker, strips or
sets relevant forwarded transport headers itself and leaves normal web/support/
payment routes unchanged. Bind the worker to loopback and require the known
loopback proxy peer plus authenticated S2S request and trusted HTTPS indication.
Do not blindly trust arbitrary X-Forwarded-Proto. Current production auth helper
trusts loopback-proxy headers, while the staging read controller expects
`$_SERVER['HTTPS']`; this difference needs a production-specific, tested gate,
not copying the staging controller unchanged. Strict certificate/SAN/CA validation,
no redirects, short connect budget, <=45s total turn and no automatic retry.

## 5. Acceptance, Rollout And Rollback

Before writing a production release, approve the new topology, process/RAM budget,
private identities/grants/configuration and code scope. Stage the production-
specific path on Windows with synthetic DB and exact deployed source baseline;
Linux FPM staging cannot stand in for Windows single-worker/ACL/session tests.

Required release gates:

1. Flag-off behavior/search/private-room/chat/support regressions pass using
   production source overlay; no stage gate accepts production accidentally.
2. Exact topology handles send plus callback concurrently without self-wait or
   freezing unrelated webshop requests; test query deadline, worker crash, TLS
   failure and memory/process caps with reserved headroom. No unapproved restart.
3. Session/CSRF/owner/room/rate/finance checks pass, including role/session revoked
   before consume/read/delivery and account switch. Wrong methods, identities,
   replay/expiry, tools/input/body sizes fail before SQL; GET state issues no ticket.
4. Actual new principal/grants/factory/store/CA/proxy metadata are verified by
   operator. No secret/report rows enter logs or handoff. A separately approved
   live data acceptance then checks only this limited report via real authorized
   user, with output handled privately and model budget recorded.
5. Backup exact changed files, flags, task/proxy metadata privately, verify restore
   on the isolated candidate, plan any required process/proxy reload, then explicit
   production cutover. Preserve existing legacy workflow as rollback, not automatic
   failure fallback. No production rollout occurred in this audit.

Rollback order: disable the NEW production opt-in in both apps through the
approved scoped configuration mechanism; let an in-flight turn fail safely rather
than replaying it; restore exact deployed controller/service overlays if needed;
restore prior narrow Caddy routing while preserving all unrelated sites; stop ONLY
newly introduced owned workers after they are no longer referenced. Restore the
legacy readiness/transport branch with its existing config, not synthetic config.
Keep ticket/audit evidence private. Do not delete chat history or alter financial
records. A production grant revocation/worker stop/reload is an operator action
requiring the cutover/rollback authorization, not part of this read-only preflight.

## 6. Reporting Scope Must Stay Honest

The deployed sales helper is identical to the verified staging helper. It reads
paid `tbl_invoices` LEFT JOIN `vps_checkout`, accepts matching live buy/renew/
upgrade transactions, separates demo/unverified and uses the Ho_Chi_Minh monthly
half-open interval. Count means transactions, not customers or unique services;
amount means sales, not profit, wallet deposits or balance.

It is NOT all Vynx revenue, Hosting or all newer Commerce/QR orders. A real
Commerce payment without the legacy checkout linkage is not automatically a
verified-live-VPS transaction in this report. Live data access must preserve
`scope=verified_live_vps` and `complete=false` when unverified records exist,
including legitimate zero verified totals. Do not broaden SQL or fabricate a
total to make the production demo look populated.

Outstanding blockers: memory/topology, production-specific gated source path,
real API HTTPS, dedicated DB/schema/grants proof, private store/Windows ACLs,
effective protected production config and Windows acceptance. No safe claim of
production readiness can be made from the completed synthetic staging alone.
