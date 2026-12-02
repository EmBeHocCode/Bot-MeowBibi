# Additive Synthetic Console Header Compatibility Patch

Prepared 2026-12-02. Frozen candidate C and all original Vynx/Basjoo files remain
unchanged. This is NOT a production migration, a financial reconciliation or an
extension of bot permissions.

## Confirmed Cause

The bot operator reported a missing `p3_synthetic.invoices` table after successful
synthetic login over HTTPS. Static inspection of the frozen candidate confirms
the complete read chain:

| Frozen source | Operation | Dependency |
| --- | --- | --- |
| `frontend/pages/admin/meow-ai.php:10` | Loads actual admin header before chat markup/DOM CSRF | Admin header/bootstrap |
| `frontend/layouts/admin/header.php:653` | `usersTotal()` | `users.id`, already in synthetic schema |
| `backend/services/classdb.php:44` | `SELECT COUNT(id) AS total FROM users` | No additional table |
| `frontend/layouts/admin/header.php:658` | `revenueDayTotal()` for **wallet money in today** | Two extra tables below |
| `backend/services/classdb.php:79-82` | SUM bank deposit amount by DATE(FROM_UNIXTIME(create_time)) plus SUM completed card price by DATE(update_date) | `invoices.amount/create_time`, `cards.price/status/update_date` |

MariaDB reported the first missing table, but the SAME SQL also requires
`cards`. Adding only `invoices` would leave the second dependency unresolved.

## Complete Render Dependency Review

Header/sidebar/footer, Console page, their four included components and
`admin_feedback.php` were inspected in the frozen candidate. Sidebar uses
existing `options` and pure RBAC helpers; it does not query service/history
tables merely because their menu links exist. Sound/theme/title/logo options
also use the existing `options` table. Avatar helpers use safe filesystem paths,
not additional DB queries. Feedback uses the current PHP session.

`notification-bell.php` emits HTML/data attributes/CSRF only. Its later JS calls
`/model/notifications`, which the bounded P3 router deliberately does not expose.
Consequently `forum_notifications` is NOT required for server-side Console
rendering and is NOT added. No support/ticket/memory worker tables are added.
Bootstrap user/session/options queries were already covered by the initial
synthetic schema. Guarded SHOW TABLES checks for optional features may report
unavailable without creating them.

## Patch And Application Preconditions

File: `20261202-console-header-v1.sql` in this directory. It creates exactly two
EMPTY tables, fully qualified to `p3_synthetic`: `invoices` and `cards`.
The minimal columns are precisely those queried by the existing header, plus
an auto-increment primary key on each. No secondary index is required for this
empty fixture; the current DATE()/FROM_UNIXTIME() aggregate predicates do not
need an invented uniqueness constraint or index. These minimal shapes are NOT
full legacy payment schemas and must never be used to open payment workflows.

The bot operator, not this local preparation task, owns isolated root execution:

1. Assert connection is to the NEW socket-only synthetic MariaDB instance and
   marker row `p3_synthetic.p3_fixture_marker` has id 1 and purpose
   `P3_SYNTHETIC_ONLY_NOT_CUSTOMER_DATA`.
2. Assert both `invoices` and `cards` are absent in `p3_synthetic`; otherwise stop
   and inspect rather than altering/overwriting an existing structure.
3. Apply this SQL only. It has no IF NOT EXISTS, seed rows, destructive commands,
   changes to old tables, grants or changes to the frozen init SQL.
4. Verify both new tables contain 0 rows. Existing schema-scoped app DML rights
   already cover them; retain `p3_read` SELECT on the SAME five original tables.
5. Retry the REAL Console GET after login; require complete HTML/chat root/CSRF,
   then re-run actual synthetic monthly report and existing HTTPS acceptance.

The header's empty-fixture bank/card money-in aggregate should be 0. The
independent `tbl_invoices` + `vps_checkout` monthly VPS report must remain
3 verified-live transactions / 225,000 VND for 2026-11, with demo/unverified
separate and `complete=false`. Do not move/copy rows between these sources.

## Local Verification

```powershell
C:/xampp/php/php.exe -n E:/Basjoo/deploy/trial/p3-vynx/compat/test-header-queries.php E:/Basjoo/deploy/trial/p3-vynx/artifacts/candidate-20261202-c/site
```

This executes the ORIGINAL `usersTotal`/`revenueDayTotal` helpers against a
query recorder, verifies their SQL references, inspects the additive patch and
token-parses the render dependencies. It does not pretend to execute SQL or
render the page. Actual MySQL import/HTML/CSRF/HTTPS success must be reported by
the bot operator after applying the patch; test expectations are not relaxed.

No SSH, deployment, database connection, money operation or model call was made
by this patch preparation. No cleanup/reset/drop is part of the handoff. Retain
the isolated instance and patch evidence if inspection fails.
