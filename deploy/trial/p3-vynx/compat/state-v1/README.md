# P3 Staging-Only GET State Adapter v1

Prepared 2026-12-02. NEW additive files only; original Vynx source, frozen
candidate C and the original preparation manifest are immutable and unchanged.
The bot owner applies/rolls back runtime mounts. This task has no SSH/deploy
or production scope and performs no model calls.

## Why This Adapter Exists

The original `backend/controllers/admin/meow_ai.php:56` reports `configured`
from `vynx_ai_bridge_config()['ready']` even when the active send path selects
`MEOW_STAGING_CHAT_ENABLED`. Creating a dummy legacy key or returning true
unconditionally would misrepresent readiness. Changing the shared controller/UI
would unnecessarily expand the staging change into application source.

This adapter replaces ONLY isolated GET `/model/admin/meow-ai?action=state`
(including its default omitted action). It changes only the source of the
`configured` boolean. The original app bootstrap and original helper functions
remain responsible for sessions, actors, RBAC, settings and participants.

## Files And Runtime Mounts

| New file | Mount read-only |
| --- | --- |
| `router.php` | `/p3-php-entry/router.php`, instead of frozen entry router |
| `staging-state.php` | `/p3-php-entry/staging-state.php` |
| `staging-state-payload.php` | `/p3-php-entry/staging-state-payload.php` |
| `staging-readiness.php` | `/p3-php-entry/staging-readiness.php` |

Keep the frozen `entry/login.php` at `/p3-php-entry/login.php`. Do not mount this
whole directory over the entry directory without preserving that file. Original
site files at `/vynx` remain unchanged/read-only. No new Nginx route, browser
endpoint, database column, grant, source config, credential or feature flag is
required. The adapter files stay outside `/vynx` and cannot be served as assets.

The new router differs from the frozen router by exactly ONE inserted branch,
after its unchanged action allowlist:

```php
if ($method === 'GET' && $action === 'state') { require __DIR__ . '/staging-state.php'; exit; }
```

Other state-independent actions and all route/method allowlists are identical.
POST settings/connection/shift/memory mutations remain blocked. In particular,
this does not implement the manual legacy "check connection" button. That UI
control is outside the bounded staging scope; do not claim it has passed.

## Authentication, Authorization And Response

The router and adapter require FPM, `APP_ENV=staging`,
`P3_VYNX_ISOLATED=1`, actual `HTTPS` set by the isolated TLS-only proxy, exact
path, GET and state action. Production/direct-CLI/non-TLS/wrong action fail
before bootstrap. The adapter uses the same 64 KiB request-size ceiling.

After original bootstrap, it calls unchanged:

```php
vynx_ai_access('GET', $data_user ?? [], $_POST, (string)($_SESSION['csrf_token'] ?? ''));
vynx_ai_action_access($data_user, 'state', 'GET');
```

The actor comes exclusively from bootstrap's validated session. No browser/model
role, user ID, permission or configuration is accepted. Guest/member/banned/AI
account denial remains governed by the two original helpers. Staff/SP-admin
retain their existing matrix, not a new admin-only interpretation.

Response keys and value sources match original state:

| Key | Existing helper/behavior |
| --- | --- |
| `status` | `success` |
| `can_manage` | `vynx_ai_can(actor,'system.write')` |
| `settings` | `vynx_ai_settings(db)`; non-managers get ONLY enabled/max_message |
| `configured` | New selected-staging readiness check below |
| `storage_ready` | `vynx_ai_storage_ready(db)` |
| `participants` | `vynx_ai_participants(db,actor)` |
| `duty` | ONLY managers: `vynx_support_duty(db,actor.id)` |

Privacy headers are the same `Content-Type: application/json; charset=UTF-8`,
`Cache-Control: no-store, private`, `X-Content-Type-Options: nosniff`. As in the
original GET handler, the PHP session lock is released before state computation
and charset is set to utf8mb4. Internal exceptions become a generic 502; factory
failure is safely represented by `configured=false`. No secrets, factory paths,
SQL errors, provider errors or raw configuration are returned. Error wording
is generic English for this isolated adapter, not a production translation edit.

## Honest Readiness Semantics

`configured=true` requires ALL of the following, evaluated server-side:

1. The real `vynx_meow_staging_selected()` is true, both read/chat flags equal 1,
   and the isolated staging environment/marker are valid.
2. Both S2S keys satisfy the frozen transport's printable ASCII 32-256-byte
   contract; they differ from each other and any nonempty API/admin/legacy key.
3. The URL satisfies the frozen transport's HTTPS host/exact
   `/api/internal/vynx-read-chat` path contract, without credentials/query/fragment.
4. The original `vynx_meow_read_factory()` successfully loads its server-owned
   private factory and validates the actual gateway/facade types. The unchanged
   trusted staging factory constructs PDO with the restricted read principal,
   executes the original SHOW GRANTS validation and verifies private store setup.

Failure at any point yields false, not an invented key or unconditional true.
The adapter mirrors only the frozen prepare function's pure config checks because
calling the prepare function would ISSUE A TICKET. Keep these checks pinned to
candidate C; review them if the transport validation changes in a later source.

This is **configuration readiness**, not Gemini/provider/network health or a
successful tool execution. The factory checks its connection/grants; the adapter
does not probe TLS upstream, count business rows, read a sales report, call a
provider, issue/consume a ticket, change a grant or write the ticket store.
Normal original-bootstrap session activity remains unchanged; this is not a
claim that original bootstrap performs zero synthetic session writes.

## Local Evidence And Runtime Acceptance

```powershell
C:/xampp/php/php.exe -n -d extension_dir=C:/xampp/php/ext -d extension=pdo_sqlite -d extension=mbstring E:/Basjoo/deploy/trial/p3-vynx/compat/state-v1/test-state.php E:/Basjoo/deploy/trial/p3-vynx/artifacts/candidate-20261202-c/site
```

**102 offline checks passed**. Tests execute original RBAC/settings/participants
helpers and original factory loader with an outside-webroot SQLite-memory fixture
(not real MySQL grants). They cover invalid flags/env/keys/URL, missing/internal/
throwing/bad-type factories, valid typed factory, no ticket files created,
manager/non-manager filtering, same field set, no secret/error/path leaks,
unchanged router bytes apart from the single branch, PHP parse checks and no
ticket/provider calls in the adapter. They do not fake an HTTPS pass or replace
the bot owner's real existing MySQL/grants tests.

The bot owner should re-run actual strict HTTPS checks after mount application:
authenticated admin configured=true with valid staging factory; staff/SP-admin
settings restricted and no duty; guest/member/banned/foreign-room policies
unchanged; selected configuration/factory failures yield false or denied access
without leakage; original create/send/list/messages paths unchanged. Compare
ticket store before/after GET state to ensure GET creates no ticket. No extra
Gemini attempt is needed just to test state; retain the 4/12 attempt ledger.
Browser verification should show the false legacy readiness warning removed
without hiding genuine failures. Keep the intentional non-P3 UI limitations
and static-icons handling separate.

Rollback: the bot owner restores the frozen `entry/router.php` mount for ONLY
the isolated stack. Original source/database/grants/keys remain untouched, and
there is no schema/data rollback, deletion or production restart in this patch.
