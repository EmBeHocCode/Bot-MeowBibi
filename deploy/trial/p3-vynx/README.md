# P3 Vynx Isolated Staging Preparation

Status: local preparation only, 2026-12-02. No deployment, database access,
container creation, package installation or model calls were performed here.
Ownership is restricted to this NEW directory. Existing Vynx and Basjoo files
are unchanged by this task.

## 1. Source and Bundle

Source: `C:/Users/Meow/.codex/visualizations/2026/10/26/vynx-catalog-release`,
HEAD `5d1f9cd95339213215cf21358da20859f0f2f558`.
Do not substitute LittleCloud or the partial GateA snapshot.

```powershell
python E:/Basjoo/deploy/trial/p3-vynx/build_bundle.py --source C:/Users/Meow/.codex/visualizations/2026/10/26/vynx-catalog-release
python E:/Basjoo/deploy/trial/p3-vynx/build_bundle.py --source C:/Users/Meow/.codex/visualizations/2026/10/26/vynx-catalog-release --output E:/Basjoo/deploy/trial/p3-vynx/artifacts/NEW-candidate
```

Omitting `--output` is read-only. Existing output paths are rejected, never
overwritten or deleted. Only tracked source matching `allowlist.json` is copied;
working-tree bytes are hashed, including any selected dirty file. HEAD alone
does NOT identify dirty runtime bytes. `manifest.json` records each source hash,
size, overlay hash and the dirty-path list. Rebuild after changing a template.

The current selection is 1,397 tracked files, 28,927,159 bytes (27.59 MiB), plus
four tiny synthetic overlays and the manifest. It is a **Console-only source
subset**, NOT a full website or a production release. The 128 MiB source cap
caused the first broad asset selection to stop before copying; the allowlist
was narrowed to Console assets. Earlier local candidates remain unmodified.

Included unchanged: real Console page, controller, service, layouts, bootstrap,
session/auth/RBAC helpers, gateway/facade/sales-report code, and Composer runtime.
Generated Google API service classes are omitted; core Composer eager loading
was independently executed offline and succeeded. Other routes are not exposed.
The bundle retains relevant vendor license files and available root license.

Excluded: original `config.php`, env files, credentials, customer uploads,
avatars/frames, cached data, SQL dumps, databases, tests/CLI harness, workers,
application controllers other than the two required P3 controllers, source
`.htaccess`, and the Windows development router. No live catalog is seeded.

## 2. Fixed Orchestration Interface

The bot chat owns all AWS Docker, TLS/CA, mounts, networking, egress and budgets.
This directory supplies source/templates only, never a command to start/restart
production. Fixed mapping:

| Bundle/config | Staging container destination |
| --- | --- |
| `site/` | `/vynx`, read-only |
| `entry/` | `/p3-php-entry`, read-only |
| private factory template | `/p3-php-private/read-factory.php`, read-only file |
| generated config template | `/vynx/config.php`, read-only file |
| generated app/read password files | `/p3-php-private/p3_app_password`, `p3_read_password`, read-only |
| PHP session directory | `/p3-php-private/sessions`, writable ONLY by PHP UID 999 |
| ticket store | `/p3-php-private/tickets`, UID 999, mode 0700, outside webroot |
| PHP-FPM socket | `/run/p3-php/fpm.sock`, only isolated Nginx/PHP share it |
| synthetic MariaDB socket | `/run/p3-db/mysql.sock`, only isolated DB/PHP share it |
| trusted CA bundle | `/p3-trust/ca-bundle.pem`, read-only |

Unchanged `backend/services/db.php:28` always connects to `localhost` via MySQLi.
It cannot use a Docker database hostname without a source change. The dedicated
Unix socket and `mysqli.default_socket` solve that without changing the class.
The PDO read factory points at the same synthetic socket/database; session
revocation and chat commits are therefore visible immediately.

DB name is fixed to `p3_synthetic`; app is `p3_app@localhost`; read principal is
`p3_read@localhost`. No root/global DB account is used by PHP. Do not mount a
production socket, key file, DB volume, host directory or environment file.

Required PHP environment (values supplied by operator, never source/chat):

```text
APP_ENV=staging
P3_VYNX_ISOLATED=1
P3_DB_NAME=p3_synthetic
MEOW_READ_FACTORY_FILE=/p3-php-private/read-factory.php
MEOW_READ_TOOLS_ENABLED=1
MEOW_STAGING_CHAT_ENABLED=1
MEOW_STAGING_CHAT_URL=https://p3.api.invalid:9443/api/internal/vynx-read-chat
MEOW_STAGING_CHAT_KEY=<operator chat_key>
MEOW_READ_S2S_KEY=<operator read_key>
```

Do not pass production `API_KEY`, `ADMIN_API_KEY`, `VYNX_MEOW_API_KEY`, SMTP,
SePay, VPS/Hosting or shared-memory credentials. Leave the legacy bridge URL/key
empty. Python separately receives its own staging agent/workspace settings and
`VYNX_READ_ORIGIN=https://p3.vynx.invalid:9443`; the bot owner controls them.

Use the operator's pinned official PHP 8.3 FPM Alpine candidate with `mysqli`,
`pdo_mysql`, `mbstring`, `curl`, `openssl`, `json`, `session`, `hash` and `filter`.
No GD/ZIP/image processing is required by this bounded path. `pdo_sqlite` is
NOT needed for the MySQL staging path; it is required for old CLI SQLite tests.
This task did not build/pull an image or verify PHP 8.3/Alpine runtime support.

Load `php-staging.ini` and `php-fpm-pool.conf` explicitly, without the image's
default TCP-listening FPM pool. Start FPM foreground as UID/GID 999:999. Two
workers allow send -> Python -> PHP callback without single-worker deadlock;
each has a 32 MiB PHP allocation limit. The operator's PHP cgroup cap is 128 MiB.
Actual peak/RSS and concurrency have NOT been measured; OOM is a stop condition.
Files/sockets/secrets must be readable by the assigned service identities, not
world-readable. Never `chmod 777` the private parent/ticket/session directories.

## 3. Synthetic Schema and Private Runtime Generation

Actual secrets are generated only on AWS by the bot operator. This task never
reads that existing JSON locally. The generator accepts a private JSON with:

```text
app_password, read_password, db_root_password, login_password, chat_key, read_key
```

All six must be distinct random strings, 32-128 ASCII characters from the
hex/base64/base64url alphabet `[A-Za-z0-9_+=/.-]`. Other formats fail before SQL is
emitted; do not print or modify an existing secret to work around a failure.

Inside a one-off isolated PHP CLI process, with the preparation directory mounted
read-only at `/p3-prep` and a NEW operator-private output directory:

```sh
php /p3-prep/generate_runtime.php --private-json=/operator-private/runtime.json --directory=/operator-private/NEW-generated
```

The script makes NO DB connection. It writes split secret files, five synthetic
fixture credentials and `00-p3-init.sql`, all mode 0600 on Unix. Nothing secret is
printed; never copy these outputs to source, logs, screenshots or the handoff.
The SQL is only for a freshly initialized isolated MariaDB 11.4 instance. The
official entrypoint may already have created `p3_synthetic`: the generator uses
`CREATE DATABASE IF NOT EXISTS`, but the operator MUST first assert that the
schema has ZERO tables and both fixture principals do not exist. All CREATE TABLE
and CREATE USER commands remain fail-on-existence, never upsert/reset. Do not
import into a populated schema or rerun as a reset. The operator owns loading it
through the private initial-database process and secret mount wiring.

`synthetic-schema.sql` has eight tables: `p3_fixture_marker`, `options`, `users`,
`auth_sessions`, `vynx_ai_conversations`, `vynx_ai_messages`, `tbl_invoices`,
`vps_checkout`. App rights are SELECT/INSERT/UPDATE/DELETE only on this schema,
with no DDL. Bootstrap's known user columns/index and runtime option are
preseeded, so its legacy compatibility hooks need no migration privilege.
Read rights are SELECT only on exactly five tables: `users`, `auth_sessions`,
`vynx_ai_conversations`, `tbl_invoices`, `vps_checkout`. `SHOW GRANTS` is checked
by the actual gateway wrapper; no mocked PDO or bypassed grants.

Fixtures: `p3_admin` (101), `p3_staff` (102), `p3_sp_admin` (103), `p3_member`
(104), `p3_other` (105, second admin for room-ownership denial). They use the
operator's synthetic login password. No email/customer details are populated.
There is no bot account and no support/memory/security-mail worker data.

Report for **2026-11** must be 3 verified-live-VPS transactions / 225,000 VND:
buy 150,000 + renew 50,000 + upgrade 25,000. Demo 75,000 / 1 and unverified
80,000 / 1 stay separate; `complete=false`. Boundary rows outside the month must
not count. Every row is synthetic even where `provider=live` is needed to exercise
the existing SQL classification; no VM/provider/payment is called or created.

After mounts/schema/permissions exist, run SELECT-only preflight in staging PHP:

```sh
php /p3-prep/verify_synthetic.php
```

It verifies marker, app grants, private factory/ticket-directory accessibility,
actual read grants, source report result and no model calls. Do not proceed when
it fails. This command has NOT been executed against MySQL by this task.

## 4. HTTPS and Routes

`nginx-locations.conf` is a snippet ONLY for the new TLS-only server at port
9443. Nginx is the sole listener; PHP/DB have no published ports. The bot owner
binds the external socket only to Tailscale `100.116.247.49:8086`, with the
operator's private CA/cert SANs for `p3.vynx.invalid`, `p3.api.invalid`, and the
Tailscale IP. Python/PHP DNS aliases resolve only to this isolated TLS server.

The proxy asserts literal `HTTPS on` on the private FPM Unix socket. Neither
router nor gateway trusts a caller's forwarded header. There must be NO HTTP
server or arbitrary FPM client able to reach this socket. Explicitly load the
CA in PHP; do not disable peer/hostname verification or use `curl -k` as evidence.
The bot owner separately configures Python's CA/HTTPS proxy routes.

Public staging routes are tightly bounded:

| Route | Handling |
| --- | --- |
| `/`, `/login`, `/p3/login` | Synthetic fixture login adapter, CSRF, password_verify, real auth-session creation |
| `/cpanel/meow-ai` | Original Vynx Console UI/layout, original RBAC |
| `/model/admin/meow-ai` | Original controller: GET state/list/messages/duty; POST create/send only |
| `/api/meow-read/consume`, `/api/meow-read/read` | Original gateway HTTP controller, original Bearer/TLS/state guards |
| `/assets/*` | Filtered source static assets only |
| anything else | 404 |

The login adapter is NOT proof that production CAPTCHA/Google/2FA/password-login
flows passed. It calls `vynx_establish_authenticated_session` unchanged and creates
real PHP session/auth-session rows in synthetic storage. Five-failure limit is
per browser session only; Tailscale-only ingress is mandatory, not public login.

The source header includes legacy CDN assets. A same-origin CSP blocks external
scripts/styles/fonts/requests rather than letting browser staging call CDNs or
payment/provider APIs. Local Dashmix, jQuery and chat assets are included; some
CDN icons or unrelated widgets may appear unavailable. Notifications, settings,
shift changes, archives, deletion and memory synchronization are deliberately
not exposed in this P3 MVP. UI navigation to other website screens returns 404.
**Do not present this as full-site UI acceptance.**

With legacy bridge unset, the original state UI displays its legacy
"not configured" notice, even though staging send uses its separate configured
transport. It does not disable the composer when enabled/storage-ready. This
known UI caveat is documented, not hidden by editing source or faking readiness.

## 5. Verification and Outstanding Gates

Run offline local preparation tests (no DB/network/model):

```powershell
python E:/Basjoo/deploy/trial/p3-vynx/test_preparation.py --php C:/xampp/php/php.exe --bundle E:/Basjoo/deploy/trial/p3-vynx/artifacts/NEW-candidate -v
```

Do not treat syntax/hash/guard/secret-generation tests as HTTPS/MySQL/browser
acceptance. Still pending: official image build/digest/actual footprint; SQL
import and real app/read grants; Unix socket ownership; ticket/session permissions;
TLS certificate/CA/SAN and Host handling; authenticated Console create/send/list;
CSRF/ownership/member denial; actual staging model selection and revoked-before-
delivery through HTTPS; cgroup peak and total disk usage; unchanged production
container health. The bot owner maintains the <=12-total-real-attempt ledger,
including errors, with no retry. This task used 0 real attempts.

Source estimate is 27.59 MiB plus metadata; image/DB volume footprint is NOT
measured here. Total approved NEW stack limits are API384 + DB256 + PHP128 +
Nginx32 = 800 MiB and <=1.5 GiB additional disk. Include image pull/build layers,
unpacked source, logs, DB files and temporary build caches in the disk budget.
Stop rather than prune, remove existing resources, bypass a gate or reuse a
production component if these caps cannot be met. No production rollout is
authorized by this local preparation.
