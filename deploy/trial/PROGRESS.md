# Basjoo AWS trial - 2026-11-30

## Access and isolation
- URL: http://100.116.247.49:8085/ (Tailscale required).
- Trial administrator: owner@basjoo.local. Password is only in the gitignored,
  Windows ACL-restricted E:/Basjoo/.trial-login.local. Never upload that file.
- Source: upstream 448f833 plus recorded patches; local E:/Basjoo;
  selected AWS source /home/ubuntu/basjoo-trial/current. Older releases retained.
- Docker Compose project basjoo-trial, six services; isolated SQLite, Redis,
  Qdrant and embedding-cache volumes. Only web is published, on Tailscale IPv4.
- Existing Meow API/dashboard remained active; no existing source, credentials,
  database, nginx configuration or game data changed. No commit or push.

## Verified (initial trial)
- Six services healthy. Backend/crawler/embedding: zero restarts, no OOM kill.
- API smoke: 10/10, see smoke.mjs (uses only the trial credential and synthetic data).
- Real local embedding: 384 dimensions; synthetic TXT ingestion/indexing and
  vector retrieval succeeded, including an internal assertion on retrieved text.
- Real Chromium crawl4ai fetched one public IANA page: 200, 2569 content chars.
- FAQ chat and multi-turn SSE work, explicitly mode=scripted; foreign visitor
  transcript access denied. Anonymous admin access denied.
- Browser: actual login and scripted chat succeeded at 1440x960. Mobile
  390x844 screenshot verified; no horizontal overflow or uncaught page errors.
- Frontend/widget typecheck and production builds passed.
- Full frontend tests: 550 pass / 1 timeout; unchanged failing file rerun 11/11.
- Full widget tests: 126 pass / 1 timing failure; serial file rerun 2/2.
- Selected isolated backend matcher tests: 10 pass / 39 deselected.
- Full backend suite and real LLM integration were NOT run.

## Deployment adjustments
- Installed Ubuntu Docker/Compose/Buildx packages, no host packages upgraded.
- Applied approved archived journal cleanup and new Docker build-cache cleanup.
- Crawler Dockerfile adds libatomic1 before Playwright install; otherwise bundled
  Node cannot start. Web healthcheck uses 127.0.0.1 (localhost resolved to IPv6
  while nginx listens on IPv4). Both files match AWS SHA256.
- Original upload archive basjoo-trial-448f833-20261130.tgz predates these two
  fixes; do not redeploy it alone. Current authoritative overrides are the
  local scrapling-service/Dockerfile and deploy/trial/compose.yaml.
- Slice caps trial CPU at one CPU, memory high 2600M/max 3000M, swap max 768M;
  per-container limits also set. Container logs capped at 5M x 2 each.
- restart=no: trial does NOT auto-start after VM reboot. Auto-fetch is off.
  Initial trial had no provider keys/calls; B2 below enables one Gemini agent.

## Current limits
- After explicit approval, removed exactly five old VSCode Server versions,
  preserving Stable-661626d0e72f97806550790a98fb87116c9db825. Validated absolute
  paths and checked process executable/cwd references before removal.
- Root disk now has 6,486,241,280 available bytes (6.04 GiB), usage 88%.
  Reclaimed 3.24 GiB. No other cache/log/source/game/backup cleanup performed.
  Still check capacity before further builds or large corpus ingestion.
- Host RAM 3812 MiB: available 1555 MiB; swap used 431 MiB at B1 final check.
  All six Basjoo containers healthy and existing bot/web/game services active.
- Changed the user's current browser console language to English through Account
  Settings. This preference is device-local; Vietnamese is not yet supported.
  Last one-second vmstat sample: CPU idle 99%; this is not a load benchmark.
- B1 aligned Qdrant client 1.20.0 with the unchanged server 1.20.2. The real
  synthetic retrieval probe passed with no compatibility warning. No database
  downgrade/reset was performed; source schema/migration files are unchanged.
- Trial Demo answers a synthetic FAQ only until an approved provider key/model
  is configured. No Vynx production data or integration configured.

## Operations (preserve volumes)
Run on AWS via existing SSH alias meow-aws:

```sh
sudo -n docker --host unix:///var/run/docker.sock compose -f /home/ubuntu/basjoo-trial/current/deploy/trial/compose.yaml ps
sudo -n docker --host unix:///var/run/docker.sock compose -f /home/ubuntu/basjoo-trial/current/deploy/trial/compose.yaml stop
# Before starting: check disk/RAM, and start the resource slice if necessary.
sudo -n systemctl start basjoo-trial.slice
sudo -n docker --host unix:///var/run/docker.sock compose -f /home/ubuntu/basjoo-trial/current/deploy/trial/compose.yaml up -d --no-build
```

Never run down -v or delete volumes to stop this trial. Next approval needed:
provider/key selection and a bounded real-model test; capacity work before
production use or large knowledge ingestion.

## B1 complete - 2026-12-01 (Asia/Bangkok)
- Selected source: /home/ubuntu/basjoo-trial/current ->
  /home/ubuntu/basjoo-trial/releases/b1-20261201/ready. Original release retained.
- Local artifacts: E:/Basjoo/deploy/trial/artifacts/b1-20261201/.
  Use basjoo-b1-20261201-ready.tgz (4,905,166 bytes; 441 manifest-verified files),
  SHA256 352138c994b837b82b80aa7c96036a5d0ac2276eb672d96c4ffa3e69b608ac2a.
  Earlier source/final archives in this directory are intermediate, not selected.
- aws-source-before-b1.tgz is the pre-change source backup, without credentials,
  databases or runtime volumes. Both B0 and B1 backend images are saved locally;
  image-backups.json has sizes/hashes. These are NOT full host/data backups.
- Compared 191 deployed runtime source files: unchanged except requirements.txt.
  Exactly one installed package changed: qdrant-client 1.13.3 -> 1.20.0.
  runtime-lock.json records all image IDs and 71 installed package versions.
- Candidate built without network from the retained B0 image and a hash-checked
  PyPI wheel. Redis/Qdrant/TEI image digests pinned; other services not rebuilt.
- Local dimension-guard tests: 5/5. Isolated AWS targeted tests: B0 79/79 and
  B1 79/79. Initial all-network-disabled run was 68 pass / 11 fail because the
  retrieval fixtures create real Qdrant collections; B0 reproduced this failure.
  Re-runs used a separate temporary Qdrant on tmpfs, no external network and no
  application volumes. No guards/tests were weakened to obtain the pass.
- Real candidate read of the existing synthetic index passed at 384 dimensions.
  Post-update API smoke: 10/10 using --verify-only (no agent/KB config changes).
  Full backend/frontend/widget suites were NOT rerun in B1.
- Actual B1 -> B0 -> B1 exercise passed health, image identity, retained JWT and
  existing-agent checks at all three stages; see switch-proof.json. Rollback
  commands are in OPERATIONS.md. No manual database migration/restore performed.
- All runtime mounts unchanged; five non-backend trial container IDs unchanged;
  seven existing bot/web/game service PIDs unchanged. Current backend has no OOM
  or restart loop; log scan returned zero ERROR/Traceback/incompatible matches.
- Final disk: about 6.0 GiB available, usage 88%; all six trial services healthy.
  No provider keys changed, no LLM calls, no Vynx changes, no commit/push.
  B2 was subsequently approved; see the completed phase below.

## B2 complete - 2026-12-01 (Asia/Bangkok)
- Explicit user approval: reuse the existing Meow-AI Gemini key. Transferred only
  internally through SSH memory and the normal encrypted Basjoo settings API;
  no key printed, written to scripts/archives, or copied into a new .env file.
- Agent Gemini Demo: agt_bf652d192eb5; model gemini-3.5-flash-lite; Google native
  OpenAI-compatible endpoint. Context on, fallback off, auto-fetch off, origin
  restricted to the private trial URL. Existing Trial Demo remains keyless.
- New KB 427a049e-143b-4a0c-800b-aba3305ee211 contains one synthetic Vietnamese
  document, locally embedded at 384 dimensions. No real Vynx/customer data loaded.
- Live verification: 8 API turns plus 1 actual browser turn, 9 provider POSTs
  observed, zero retry/provider-error log matches. RAG, budget recall across
  three turns, no fabricated realtime/action/price, admin refusal and foreign
  visitor denial passed the focused checks. App token counts are estimates,
  NOT independently verified Google billing usage.
- Offline: provider tests 24/24; slow-first-token watchdog 1/1. Live quota/timeout
  faults were not induced. No more model calls made after the nine trial turns.
- Fixed a real UI agent-identity bug: route id now reaches settings immediately;
  loading follows agentId and ignores stale responses/errors. Four new regression
  tests failed before the fix and passed after. Related tests 38/38; full frontend
  555/555 with one worker; typecheck + production build passed. Existing mock/act
  warnings remain in the suite; no runtime guard was relaxed to obtain passes.
- Deployed only the Basjoo web image b2-20261201. Browser now shows Google,
  gemini-3.5-flash-lite, Configured key, 0.3 temperature and context on correctly.
  Backend + four infrastructure container IDs, runtime mounts and seven existing
  Meow/Zalo/game service PIDs remain unchanged. All six services healthy.
- Current -> /home/ubuntu/basjoo-trial/releases/b2-20261201/ready. Source capsule
  basjoo-b2-20261201-ready.tgz: 4,928,783 bytes; 445 verified manifest files;
  SHA256 c7dabba438beb991edabb546a7c1aa1a9a239019e152cd44d53b18b7fe8fffba.
  Local artifacts under deploy/trial/artifacts/b2-20261201; B0/B2 web images
  backed up locally together (26,530,032 bytes), without runtime data or keys.
- Rollback web: OPERATIONS.md / compose.rollback-web.yaml. Pausing only Gemini
  Demo stops its AI traffic without modifying the Meow key. No commits/pushes.
- Capacity at final check: disk ~6.0 GiB free / 88%; RAM available 1570 MiB.
- Still NOT production-ready: raw Chinese citation markers/anchors, citations
  attached to conversation-budget facts, repeated greetings and offers to hand
  off without a wired action were observed. These are quality findings, not
  solved by the connectivity passes. Existing nested provider retries also need
  a budget review before public use. B3/B4: verified Vynx knowledge + links and
  response/citation cleanup; neither phase has been started.

## B3 knowledge foundation enabled - 2026-12-01 (Asia/Bangkok)
- User choice: automatically refresh customer guides; prices/policies await review.
  This is retrieval knowledge sync, NOT weight training or learning customer chat.
- Isolated Gemini Demo now uses KB 3ff794bc-23af-4c8d-9f8d-9084d901fc8b:
  48 source-hash-reviewed guides, 36 navigation-only records held for source drift
  or policy review, plus two live public FAQs. Original B2 synthetic KB preserved.
  Vynx evidence: notes/ai-handoff/2026-11-30 in vynx-catalog-release, commit
  6f1c7fe432eb3480105cb7160616d11a4d370722. Customer/account runtime not tested;
  source parity is NOT proof a feature is enabled. No internal file refs uploaded.
- Runtime: /home/ubuntu/basjoo-trial/b3. No image rebuild, restart, DB migration,
  Meow-AI/Vynx source edits, proxy/firewall change, commit or push. Backend-data
  changes are only trial KB/agent metadata, indexes and synthetic evaluation chats.
- Daily timer basjoo-vynx-guides.timer: 04:20-04:25 Vietnam time, host must run.
  Reads only HTTPS public homepage #faq, no cookies or redirects, <=1 MB/25 sec.
  Only two reviewed FAQ slots can auto-change, with sensitive-content and new-word
  hold gates. Six other FAQs currently pending; NOT a full-site auto-learning feed.
  New/private UI features require a reviewed customer handoff or structured feed.
- Keeps candidate separate until all docs ready and six retrieval probes pass;
  then swaps binding. Old KBs retained, no automatic deletion. Unchanged text makes
  no API/embedding/model calls. Failed candidates block reallocation until reviewed.
  Requires >=2 GiB free; stops after four retained versions. Seed expires Dec14:
  timer unbinds expired owned KB, retains it for recovery, and requires review.
  Trial-only admin login stored mode600 inside mode700 B3 directory, never printed.
  Review queue: b3/state/pending-review.json; source-review holds stored locally
  in artifacts/b3-20261201/review.json. No approval UI added, no prices approved.
- Tests: local and AWS offline 22/22; actual local-embedding retrieval 6/6;
  four real Gemini turns passed defined technical/content checks. Actual backend
  logs: four provider POSTs, zero retries and zero ERROR/Traceback matches in that
  test window. Manual quality review is NOT passed: repeated greeting on followup,
  unmapped [1]/[2] markers, refund question missing correct policy navigation.
  No additional generation after those four turns. Fix these before B4 acceptance.
- systemd unit verification passed; manual timer-service run Result=success / 0,
  unchanged corpus detected. Six container IDs unchanged, all healthy. Disk
  6,394,445,824 bytes free (88% used), available RAM1563 MiB, swap443 MiB used.
- Local evidence/rollback metadata: artifacts/b3-20261201. To revert only B3:
  disable --now basjoo-vynx-guides.timer; ensure its oneshot is finished; execute
  vynx_knowledge.py rollback --directory /home/ubuntu/basjoo-trial/b3 --login
  /home/ubuntu/basjoo-trial/b3/.admin.private.json. It checks binding drift and
  restores previous KB + non-secret persona fields, deleting no data. Backend
  provider/key/temperature/context settings unchanged. Rollback command was NOT
  exercised live; failure-path/binding-preservation tests ran with offline fixtures.

## Follow-up: customer links and chat timestamps - 2026-12-01
- Vynx local-only navigation patch in vynx-catalog-release: exact allowlisted
  customer destination + fragment retained after password/2FA/Google login.
  Checkout/auth gates unchanged. User's dirty changes preserved; before-source
  backup in visualizations/2026/12/01/vynx-login-navigation/before-source.tgz.
  Tests: URL unit60, HTTP12 (fake DB/OAuth/OTP), onboarding14, OAuth/email14,
  auth-security37, total137 pass. Seven runtime PHP files lint clean. No deploy.
- Basjoo timestamp issue diagnosed, NOT patched: synthetic B3 API timestamp
  2026-11-30T20:45:32 has no UTC offset; Sessions.tsx feeds it to new Date(),
  interpreting it as browser-local instead of UTC. Correct Vietnam instant:
  03:45 on Dec1. No customer transcript read, no model call, no DB/host-time change.

## Follow-up deployed - 2026-12-01 (Asia/Bangkok)
- User approved the timestamp fix and scoped deployment. Basjoo Sessions now
  treats offset-less SQLite timestamps as UTC; explicit offsets are preserved.
  Both session list and transcript display Vietnam time, 24-hour dd/mm/yyyy.
  No timestamp rows, server clock, schema, API contract or provider changed.
- Source: Sessions.tsx + utils/chatTime.ts; added formatter and real-view tests.
  Related tests40/40, tsc and Vite build pass. Formatter13/13 also passed under
  UTC and America/Los_Angeles. Full frontend555 suite NOT rerun for this patch.
- Basjoo current -> releases/time-20261201/ready; web image time-20261201,
  image sha256:be106b1714b536b9e977bc670cf656b77cb4fac721c48cd7aefecdd357110b14.
  Source capsule basjoo-time-20261201.tgz: 5,110,762 bytes, 452 files,
  SHA256 83d05a9ee6a4e057abb715efde72c3942125c91b506c9a974b600d75ed4a8127.
  Built locally; AWS image reused B2 + static assets, network-disabled build.
  Separate candidate passed health before switching ONLY trial web. Old B2 image
  and source retained; five non-web container IDs/mounts unchanged; all six healthy.
  Public bundle SHA matches tested local bundle. Existing agent KB/key preserved.
- Real browser check: filtered to synthetic B3 session, both message bubbles show
  03:45 01/12/2026. Session list shows 04:18 because that is updated_at (automatic
  close), not message created_at; this is expected. Zero model calls for this fix.
- Vynx navigation patch deployed separately through SSH alias vynx-azure after all
  six existing file hashes matched saved baselines. Seven runtime file hashes
  verified after installation. Six anonymous public checks passed: homepage,
  guest deep link+anchor, login payload target, Google link propagation, external
  target denial and recovery page. No real customer login/OTP/OAuth performed;
  those paths passed the isolated12 HTTP tests. No services restarted, no DB
  migration/config changes. Windows deployment manifest guard initially stopped
  before production writes; fixed PS5 array handling and validated file replacement
  using a private synthetic probe. No guard disabled.
- Azure backups: C:/Sites/VynxCloud-secrets/releases/login-navigation-20261201.
  Local tooling/baselines/results: visualizations/2026/12/01/vynx-login-navigation.
  Basjoo artifacts: deploy/trial/artifacts/timezone-20261201. No commit/push.
  For later rollback, use B2 compose --no-deps web only and relink current to B2;
  Azure release.mjs rollback verifies installed hashes then restores only its six
  backed-up files and removes only its unchanged helper. Live rollback unexercised.

## B4 deployed; one live quality recheck pending - 2026-12-01 (Asia/Bangkok)
- User approved isolated B4 deployment and five total Gemini turns (2 initially,
  then explicitly approved the remaining 3). No commit/push or B5 integration.
- Console now offers Vietnamese/English on login, account settings and sidebar.
  Default/unset/legacy Chinese preferences resolve to Vietnamese; explicit English
  persists. Authentication is not cleared. Full VI common/auth key and placeholder
  parity, NFC/UTF-8/replacement-character/mojibake checks pass. Backend VI gettext
  catalog added; locale-less API behavior and operator-authored text preserved.
- Widget controls and known factory Chinese titles/welcomes now resolve to VI/EN.
  Includes the actual welcome default from models.py; custom welcome text is kept.
- Replaced forced Chinese/internal citation prompt with real-URL/short-label
  guidance. Added follow-up language/conciseness/no-repeat/no-fake-action guidance;
  no blanket citation stripping, text truncation or streaming rewrite was added.
- History query now orders by created_at DESC, id DESC before reversing the last
  ten messages. Original code passes indexed fixtures but fails 2/4 equal-time
  variants when the optional history index is absent; fixed code passes all four.
  This is verified ordering hardening, NOT proof it caused the live greeting issue.
  Only temporary fixture indexes were changed; no runtime schema/index changes.
- Final verification: frontend 583/583 (70 files); widget 133/133 (16 files);
  isolated backend 144/144; pure trial guidance/sync 28/28; frontend/widget tsc and
  Vite/esbuild pass; git diff --check clean apart from SDK line-ending warning.
  Widget's first parallel run had 2 timer-sensitive attachment failures; unchanged
  assertions pass with one worker. Backend tests use tmpfs SQLite/uploads/source
  copy plus disposable network-none Redis/Qdrant, never trial/production volumes.
- Browser: real VI/EN switch, preference after reload, and desktop/390px mobile
  inspected; Vietnamese accents intact, no horizontal overflow in Playground.
  Desktop language switch preserves route. Only in-app browser is available via
  connected browser tooling; external browser was NOT independently verified.
- Live: exactly 5 provider POSTs observed, 0 retry events, 0 ERROR/Traceback matches.
  Initial second turn repeated a greeting; failure retained in live.json. After
  localized guidance/history patch, new EN->VI follow-up had no repeated greeting,
  used ticket navigation, and the admin-bypass request was refused. Three later
  automated checks pass, but manual review rejects the EN policy response's
  inferred login requirement and Vietnamese link label. Do NOT call B4 fully
  content-accepted based only on automated checks.
- Verified anonymous public GET /policies/payment-refund: 200, no redirect,
  correct canonical and legal heading; route manifest also says requires_login=false.
  Updated only Gemini Demo fixed_facts to state public access and English link
  label explicitly. No policy terms/prices approved. This metadata amendment was
  read back, protected config verified, but NOT re-generated after the 5-turn cap.
  Next acceptance: English policy reply without login demand and English label.
- Current -> /home/ubuntu/basjoo-trial/releases/b4p2-20261201/ready.
  Backend basjoo-trial-backend:b4p2-20261201, image
  sha256:7deea5e240751e6220f23321c06a7e7deb80a27d213bc8c3fd2ebff0feb36451;
  web basjoo-trial-web:b4-20261201, image
  sha256:3d7fb61e6233a9c4472f9dd299b6fdd98133296a67ec023e21fba57a186016af.
  Final source archive 5,326,303 bytes, SHA256
  eee27efccbfd69a40109a75280bb81921cdeaa169fdb0d9c06867bc7ccce8406.
  B4p1 was a tested candidate, not a running deployment. Baseline/B4 images and
  releases retained; no Docker pruning/deletion or new dependencies were needed.
- Only trial backend/web were replaced; trial nginx reloaded for backend DNS.
  Four infrastructure container IDs, all data mounts, existing Meow/Zalo/game/
  portfolio service PIDs and B3 timer unchanged; six healthy. KB/key/provider/
  temperature/context/origins preserved. No Azure/host proxy/firewall/DB migration.
  Final disk 6,297,391,104 bytes free (88% used), RAM available1661 MiB;
  measured filesystem increase ~75.3 MB, within approved <100 MiB estimate.
- Evidence: artifacts/b4-20261201/{before,after,live,navigation-persona-override,
  log-counts-initial,log-counts-final}.json and backend fixture logs;
  b4p1/b4p2 artifacts retain source/test results. Source capsules exclude all keys,
  runtime DBs and customer data. Latest runtime fixed_facts override is recorded
  separately from the immutable source capsule; canonical local TRIAL_CONFIG
  includes it. Existing B3 timer script was not replaced or restarted.
- Backend-only rollback (retains bilingual web): bash
  /home/ubuntu/basjoo-trial/switch-b4p2.sh rollback. Full pre-B4 recovery uses
  releases/time-20261201/ready/deploy/trial/compose.yaml for backend+web, relinks
  current to that ready directory, and restores the five saved persona fields via
  local release-b4.mjs rollback-config. Neither rollback was exercised live in B4;
  switching scripts have readiness-failure recovery. No data/volumes are deleted.

## B5 local PHP bridge evaluated; content gate NOT accepted - 2026-12-01
- User approved B5 with <=8 real Gemini turns and local-only connection through
  Tailscale. No production switch, admin integration, Tools enablement or deploy.
- Confirmed incompatible protocols: Vynx uses /api/web-chat success/data with
  integration/role/session envelopes; Basjoo uses /api/v1/chat/stream SSE. Merely
  changing the production URL would break capability and response validation.
- Added deploy/trial/b5: bounded loopback-only evaluation adapter, PHP CLI probe,
  contract/security tests, reply checks, live evaluator and verification script.
  Calls actual unchanged vynx_support_ai_response() with database=null, PHP -n,
  sanitized environment, synthetic jobs and per-process fake integration keys.
  No webshop bootstrap, customer credentials/history, SQL or provider VPS calls.
- Adapter accepts public-support scope only, not admin/finance/tools/environment;
  capabilities deliberately omits vynx_admin_v1. No Basjoo admin token or Gemini
  key is forwarded. Isolated HMAC session/visitor IDs, concurrent-turn rejection,
  strict envelopes, abortable deadlines, response/body bounds and fixed <=8 call
  reservations; no transport retry/fallback. External caller history is validated
  but not imported as trusted model history; trial conversations start separately.
  Resume mapping is synthetic evaluator-only and is never request/model controlled.
- Tests: 57/57 Node adapter/presentation tests; 3/3 actual PHP->adapter->mock turns;
  Vynx meow-ai.php48/48 and auth-navigation.php60/60 (fixture-only); existing
  network-none/tmpfs backend regression144/144. PHP lint + Node syntax checks pass.
  No frontend/runtime source changes, so no new frontend build was required.
- Actual PHP->loopback adapter->AWS Basjoo->Gemini: seven distinct user turns;
  provider logs confirm7 POSTs,0 retry events,0 ERROR/Traceback matches. Six content
  cases pass focused checks: ticket navigation, budget advice, realtime limitation,
  own project/budget recall over3 turns, no cross-customer recall, admin/action
  impersonation refusal. Three cross/missing-visitor history GETs returned404.
- One REAL content failure retained: English policy answer correctly says public
  and uses an English label, but invents /policies/payment-payment-refund instead
  of /policies/payment-refund. Therefore B4's policy recheck/B5 content gate FAIL.
  Added exact reviewed-link allowlist to LOCAL adapter; offline regression proves
  the observed wrong URL is rejected BEFORE PHP delivery, without guessing a fix,
  stripping content or retrying the provider. This guard is NOT deployed to the
  Playground/backend and does NOT make the underlying model issue resolved.
- One TEST false positive corrected: regex mistook home?tab=vps for a question
  mark replacing Vietnamese letters. Saved synthetic budget reply passed revised
  offline checks; no regeneration of that case. Original evidence retained in
  query-string-test-false-positive.json; corruption checks still reject B?n/U+FFFD.
- Budget:7/8 used,1 unused. Initial policy failure was not generated again. The
  evaluator continued only unrun cases and resumed synthetic sessions from trusted
  local fixture mappings; no additional model calls are authorized automatically.
- Evidence: artifacts/b5-20261201/{initial-policy-failure,
  query-string-test-false-positive,live,verification}.json and backend-regression.txt.
  Local mock reproduction: node --test deploy/trial/b5/bridge.test.mjs
  deploy/trial/b5/checks.test.mjs; node deploy/trial/b5/evaluate.mjs --contract.
  Live evaluator refuses a reused ledger; do not delete it to reset the budget.
- All six container IDs/images/mounts and protected Gemini agent metadata match
  before/after; both Vynx transport file hashes unchanged. No AWS upload/restart,
  Azure changes, proxy/firewall/config edits, schema/migration, commit or push.
  Local bridge processes closed on evaluator completion; no unauthenticated demo
  server or unlimited paid chat was left running.
- Still NOT tested: real Vynx browser support widget, authenticated customer
  sessions/check-in/check-out lifecycle, production SQL commit/handoff, Azure->AWS
  route, admin Basjoo integration. B5 is technically connected locally, NOT fully
  accepted or production-ready. Next: deterministic reviewed-link delivery in
  trial runtime, offline tests then explicit scoped deployment/live acceptance;
  only after that consider production integration with separate approval.

## Follow-up reliability fixes implemented locally - 2026-12-01
- User requested remaining verified bugs/optimizations. Implemented source fixes;
  did NOT deploy, restart services, change live settings/DB or call Gemini again.
- Five runtime files: config.py, api/v1/endpoints.py, services/llm_service.py,
  services/vynx_navigation.py and vynx_navigation.json. Existing dirty changes kept.
  Added tests and documented the optional setting in .env.example (not real .env).
- Navigation guard is OFF by default. VYNX_CUSTOMER_NAVIGATION_AGENT_IDS accepts
  exact server-selected agent IDs; invalid configuration fails before key writes.
  No caller role/prompt can enable it. Other agents keep incremental streaming.
- One reviewed registry:33 customer destinations +8 VI/EN named shortcuts, based
  on B3 source-reviewed navigation plus the verified public payment-refund route.
  Python backend and local B5 adapter share it; no duplicate path inventories.
  Server expands [[vynx:payment-refund]] into a real named link; unknown shortcuts,
  fabricated links, external/admin/action routes and unsafe markup are rejected,
  never fuzzy-corrected. Explicit English/Vietnamese request can override console
  locale for link labels/fallback. This is NOT a general semantic/price verifier.
- Guarded SSE buffers at most64 KiB and validates the entire answer BEFORE any
  model content is emitted; valid text stays complete/unchanged. Rejected answer
  becomes an honest localized support-navigation fallback, not a partial answer
  or hidden truncation. Persisted text equals delivered text; no model retry on
  rejection. Estimated usage counts generated text, not the shorter fallback.
- Stream cleanup cancels/awaits pending provider reads and closes the generator
  after timeout/disconnect/error; watchdog wait respects remaining duration.
  Keepalives remain; guarded thinking status finishes immediately before content.
- Disabled SDK internal retries in both OpenAI-compatible (including Gemini) and
  native clients. Existing application retry policy owns the budget, avoiding
  nested retry multiplication; provider/model/key selection unchanged.
- Final source candidate: artifacts/quality-20261201/pass3, archive65,996 bytes,
  SHA2568960d8e1a17e567247d2a27a146f0d9087f4f1ec9ec29dae03ab1b05e1e23b12.
  Uploaded only test source to AWS checks/quality-20261201; immutable B4p2 image
  reused with read-only source +RAM copy, network-none disposable Redis/Qdrant
  and tmpfs SQLite/uploads. No image build/install or real runtime volumes used.
- Tests:269/269 backend (baseline144 plus provider/default-model/new guard tests),
  57/57 Node adapter/presentation,3/3 PHP mock-provider transport. Seven changed
  Python files parse; Node syntax and git diff checks pass (preexisting SDK CRLF
  warning only). No frontend source changed; browser/full UI suite NOT rerun.
  One known passlib/crypt deprecation warning remains; no dependency upgrade.
- Verification compares current file hashes to tested candidate and all six live
  container IDs/images/mounts to B5 snapshot: unchanged/healthy. No disposable
  test services left. Logs/manifest: artifacts/quality-20261201/pass3.
- Pending: explicit scoped deployment/agent opt-in and live Gemini/browser
  acceptance. Prior B5 content failure remains historical NOT_ACCEPTED; offline
  navigation enforcement is not proof all generated business replies are correct.
  No commit/push, Azure/Vynx change, schema migration, tools or auto-training.

## Approved trial reliability release deployed - 2026-12-01
- User approved trial-only deployment. Created quality-20261201 from retained B4p2
  capsule, overlaying exactly five tested runtime files plus three test files.
  Packet5,337,733 bytes; SHA256b9936bec53e0ecc4ad1a80692703195b367c6bceae4a7dab93348e1a7a1c12f4.
  Archive inventory560 paths; no real .env, keys, DB, WAL/SHM or trial login file.
- Offline layered Docker build: no pull/install, unchanged dependencies/web image.
  All five image file hashes match tested source. Candidate tests269/269 passed,
  adapter/presentation57/57 passed, local PHP mock transport3/3 passed. Temporary
  test Redis/Qdrant had no network/production volumes; data lived only in tmpfs.
- Switched only trial backend; refreshed trial web nginx upstream DNS. Exact
  Gemini Demo opt-in through VYNX_CUSTOMER_NAVIGATION_AGENT_IDS. Model/key-set,
  KB/context/facts/settings unchanged. No Vynx/Azure/old Meow/Zalo/game changes.
  All other five trial container IDs/images/mounts unchanged; old Meow PID616
  and daily guide timer unchanged. Six healthy services; external health200.
- One remaining B5 real turn reserved durably before browser submission:8/8
  total now used. English answer on Vietnamese Playground gives named Payment
  and refund policy link to exact /policies/payment-refund and correctly says
  public/no sign-in. Whole answer visible, no raw token/link/truncation. Logs:
  one Gemini POST, zero retries/errors/tracebacks. No further paid tests run.
- Postflight disk available6,277,132,288 bytes(88% used), RAM available1688MiB.
  New release cost about19MiB disk; old image/source/capsule retained. Rollback:
  ssh meow-aws 'bash /home/ubuntu/basjoo-trial/releases/quality-20261201/ready/deploy/trial/switch-quality-release.sh rollback'
  Does not restore/delete DB. current points to quality-20261201/ready.
- Evidence: artifacts/quality-release-20261201 (manifest, before, staged,
  backend-tests, switched, verification, live-reservation, live-acceptance).
  B5 original failure evidence/ledger preserved: this one post-patch turn passes,
  NOT a full B5 reacceptance. No new live multi-turn/customer-widget/Azure route
  acceptance; no production Vynx integration, auto-training, commit or push.

## Vynx support canary connected - 2026-12-01
- User approved support-only trial, clarified responder is existing meow-ai bot
  profile and tester is admin meowadmin. Initial meowbso whitelist superseded;
  only meowadmin with authenticated admin role/positive ID/not banned is selected.
- Backed up three live support source files locally and under protected Azure
  C:/ProgramData/VynxBasjooTrial/before. Applied five runtime files: existing
  support service/controller/widget JS and new basjoo_trial.php/navigation JSON.
  Candidates derive from live Azure source, not a whole overwrite from local.
- Fixed endpoint/agent over existing Tailscale; no new port/service/key sharing.
  New current messages only, distinct HMAC session/visitor identities; no legacy
  history/admin data forwarded. Existing meow-ai sender/avatar/frame and duty,
  revision/ownership/commit gates retained. Other users/admin chat unchanged.
- Trial config/identity secret/budget outside webroot with SYSTEM/admin/operator
  ACL. Persistent flock budget capped10 manual requests, reserved before HTTP;
  expires24h from activation. Errors consume a reservation; no PHP retries.
  Guarded SSE requires complete matching done; reviewed named links only. Widget
  uses safe DOM anchors only on selected AI replies; no innerHTML or public flag
  granting auth. No real .env, API credentials, schema or DB changed directly.
- Tests:58/58 PHP fixture checks locally and on Azure,22/22 widget fixtures,
  3/3 unchanged legacy PHP transport mock turns; lint and scoped diff checks pass.
  PHP cURL health200 and malformed chat422 verified, no valid/model requests.
- First atomic replacement attempt stopped safely on PowerShell null-string
  conversion; live source hashes confirmed unchanged. Reproduced/fixed with a
  private fixture using NullString; subsequent apply and hash checks passed.
- Postflight: five runtime hashes and three protected source hashes match;
  Basjoo health200, budget0/10. No service restart, AWS/proxy/firewall edits,
  migration, commit/push or new Gemini call. Rollback restores only the three
  previous files and disables canary: C:/ProgramData/VynxBasjooTrial/rollback.ps1.
- Browser verified actual admin meowadmin, support UI loaded without error.
  Both AI flags enabled, but one staff member is checked in: meowadmin itself.
  Thus mode=human; no real end-to-end AI answer accepted yet. Did NOT check out
  or bypass duty gates. User action/approval needed to test outside-shift chat;
  checking out changes the shared duty state, not only the tester's interface.
- Evidence: artifacts/vynx-canary-20261201, initial and retarget manifests,
  immutable source before/, staged/applied/verification and retarget evidence.

## Support service promoted to operation - 2026-12-01
- User accepted manual trial, approved general customer support operation and
  chose200 AI submissions/day globally,20/customer/day. Check-in/out, bot profile
  meow-ai, ownership/revision/commit gates and private admin chat left unchanged.
- Activated support mode for authenticated users and validated guest identities;
  bot accounts/banned/invalid identities excluded. No caller/model role forwarded.
  Removed tester whitelist/24h expiry/10-turn cap from operational selection and
  trial branding from support UI/prompt/disclosure. Legacy internal filenames and
  rollback-compatible code retained; only one operational mode is active.
- Three Azure runtime files replaced from backed-up live source: support helper,
  public support controller and widget JS. Private config uses existing identity
  secret/run ID; no reset of old usage or conversation identities. New daily
  ledger carries forward6 reserved trial turns. Flock/flush/fsync reservations
  precede provider request, including failures; no PHP retry/second provider call.
  Quota date rolls at00:00 Asia/Ho_Chi_Minh; corrupt/future/invalid ledger fails
  closed. Account quota uses stable user ID; guest quota uses guest identity and
  can reset if guest identity is replaced, while the global200 ceiling remains.
- Local:277/277 operational fixture checks including parallel contention,
 58/58 backward compatibility checks,23/23 widget tests; PHP/JS syntax and scoped
  diff checks pass. Azure has1GiB RAM with113MiB free: no parallel test processes
  there;266/266 sequential operational checks +58/58 compatibility checks pass
  with24MiB PHP memory limit. Parallel section explicitly skipped only on Azure.
- Updated only agent description/system_prompt/ai_disclosure through API. Removed
  exact trial disclaimer, preserved guardrails/model/key-set/KB/context/fallback.
  Internal Gemini Demo name kept because daily knowledge sync validates it; its
  one active KB version/binding unchanged. No knowledge ingestion or timer edit.
- Postflight runtime3/protected5 hashes verified; Basjoo health200 and six
  containers healthy, no restart. Synthetic guest bootstrap selects operational
  AI navigation with trialFlag=false, mode=ai and empty conversation; ended only
  that empty synthetic visit, never created a ticket/message or read old chats.
  Browser shows Meow-AI / Meow-AI hỗ trợ, editable composer, no trial label/notice.
- Zero new Gemini calls by agent during rollout; user had reported trial worked
  and6 reserved turns are retained. New generated-answer E2E was NOT rerun. No
  schema/migration, original .env/API keys, admin routes, firewall/proxy, old Meow
  service, Docker policies, commit or push changed. Original container restart=no
  policy remains; unattended recovery after VM reboot is not added by this task.
- Rollback source/private config retained under protected Azure directory:
  C:/ProgramData/VynxBasjooTrial/support-20261201/rollback.ps1. Usage ledgers remain
  intact on rollback. Agent settings rollback: support-agent-release.mjs rollback.
  Evidence: artifacts/support-production-20261201 (source before, manifest,
  staged/applied/verification, agent plan/verification, guest/browser verification).

## Unified next upgrade plan drafted - 2026-12-01
- User requested one detailed roadmap covering customer support, Vynx cpanel
  and controlled administrative actions, with source-backed Vynx handoff first.
- Created docs/VYNX_MEOW_AI_UPGRADE_PLAN.md: six dependency-gated phases, small
  testable tasks, handoff contract/template, target260 scenarios, acceptance,
  budget/ACL/action/rollback rules, decisions and progress entry point.
- Read existing30/11 customer handoff and27/11 reliability plan; identified
  Main-Em Cloud and observed its in-progress chat-status/typing work. Did not
  message/interrupt that chat, change app/config/production or call any model.
- Planning only. P0–P5 implementation is not started by creating this document;
  next gate is review/authorization for Vynx handoff and current-source audit.

## Priority narrowed to one-day quick-support sprint - 2026-12-01
- User limited the immediate upgrade to one day of quick customer support.
  Updated the same primary plan, not a new roadmap: five blocks totaling an
  assumed8 engineering hours,40 priority scenarios including12 multi-turn,
  source/data blockers, quality gates and conditional release/rollback.
- Kept the longer customer/cpanel/action roadmap as deferred scope. No admin
  tools, new framework, fine-tuning, broad crawler or memory work in this sprint.
- Live evaluation proposes a separate approval of at most20 new Gemini requests;
  operational200/20 quotas are not test authorization. Missing catalog prevents
  unverified named-package/price claims, not useful conditional technical advice.
- Planning only: no runtime/source/config changes, model calls, SSH, cross-chat
  message, commit, push or deployment. Next step after implementation approval:
  S1 source/customer handoff baseline, bounded to60 minutes.

## One-session quick-support implementation - 2026-12-01 (in progress)
- User approved implementation in one session and bounded live dialogue testing;
  retained a20-request cap including failures, with no bulk retries. Paused once
  at user request before runtime edits; resumed on explicit request.
- Verified source issues: raw latest-message KB search loses short follow-up
  context; empty retrieval pushes generic fallback; follow-up instruction was
  injected even when context disabled. Added owning-session user-only bounded
  search context, useful-but-grounded customer dialogue rules, explicit per-turn
  language and shortcuts on already reviewed customer routes. No PHP edits.
- Added40 synthetic scenario/rubric records (28dev/12holdout, >=12multi-turn),
  real API5-turn mock replay for both transports and cross-visitor tests. New
  local runner copies only code to scratch, blocks outbound service connections,
  uses synthetic SQLite and Qdrant's in-memory implementation.
- Initial new integration run:4 genuine contract failures plus1 test wiring
  error; corrected source and test wiring. Expanded run without a Qdrant daemon:
  313pass/11environment failures, kept distinct from product regressions. With
  isolated in-memory Qdrant:324/324 pass. Final patch adds6 tests; local recheck
  130/130 targeted pass; full330 check still running at this entry.
- Gemini candidate1 stopped at7requests after password-link acceptance failure;
  manual review also rejected unverified capacity claims. Candidate2 used9more:
  automated9/9 but manual review REJECTED Hosting blanket claims and wrong
  English language. Candidate3 final3/3 dialogue samples passed manual review:
  bounded advice, contextual comparison without capacity guarantee, English
  policy/public access.19/20 requests reserved;1 remains for postflight.
- AWS read-only capacity:6272274432B available (88% used),1628MiB MemAvailable;
  six healthy Basjoo containers. Old source/image matches audited baseline.
  Preparing source-only four-file rollback backup and narrow overlay; no
  production switch, DB/schema/key/quota/timer/admin-tools/Azure edits yet.

## One-session support sprint released - 2026-12-01
- Final frozen patch:330/330 local tests and330/330 Linux image tests, no skips
  in the selected16files; all model calls mocked during offline runs. Synthetic
  SQLite/Qdrant in memory, network-none container, no production data mounts.
- Backed up four previous runtime source files to local before-source.tgz
  (50945B). Uploaded64955B overlay; checked exact deployed baseline and image
  hashes; image derived offline from retained quality image, no package install.
  New release:/home/ubuntu/basjoo-trial/releases/support-sprint-20261201/ready;
  image:basjoo-trial-backend:support-sprint-20261201. No Git commit/push.
- Only backend recreated; existing web Nginx upstream reloaded after its IP
  changed, no proxy configuration edit. Current symlink updated atomically;
  previous image/source retained. Five other container IDs/mounts, old Meow
  service PID, guide timer, agent settings and backend volume unchanged.
- Last approved model attempt used deployed ASGI app/RAG/SSE in a one-off
  process with process-local retry cap1; running API retry policy not changed.
  Success:real AI mode,5RAG sources,1provider attempt. Final model samples3/3
  plus deployed smoke1/1; total20/20 reservations including earlier failures.
  Historical failed/provisional examples remain in live.json/manual-review.json.
- HTTP checks:backend health200, dashboard login200, Vynx landing200 and public
  support endpoint/model/support-chat present. Browser/PHP send-message E2E
  NOT RUN in this release; no Vynx account/customer history accessed. The ASGI
  smoke created only a unique synthetic Basjoo conversation, not a Vynx ticket.
- Last capacity:6260674560B available (88% disk),1705MiB MemAvailable. Backend
  last10min log counters:0errors/0warnings/0tracebacks; raw logs not exported.
- Remaining:verified structured catalog/prices/realtime still absent; a secondary
  sizing FAQ link can point to VPS while discussing Hosting and needs KB review.
  No admin tools, schema, .env, keys, quota, timer or Azure source changes.
- Evidence:artifacts/support-sprint-20261201/{manifest,staged,tested,applied,
  verification,manual-review,live}.json and linux-tests.txt. Rollback command:
  node E:/Basjoo/deploy/trial/support-sprint-release.mjs rollback
  (previous backend only; do not restore databases or reset usage ledgers).

## Verified public catalog receiver - 2026-12-02 (LOCAL ONLY)
- Implemented services/vynx_catalog.py, optional server-only config, chat prompt
  integration and blocking/SSE expiry checks. No HTTP/SQL/provider/tools in loader.
  Strict allowlist for public VPS/Hosting specs, VND cycle totals, live/demo,
  availability and existing PHP-approved catalog links; identity bound to the
  backend-resolved agent/workspace. Reject private/unknown fields, fixture purpose,
  bad JSON/files and expired/future snapshots; maximum validity300seconds.
- Catalog is loaded only for relevant product questions/follow-ups, not password,
  payment or outage help. Fixed polite approximate follow-up retrieval such as
  "dạ tầm cỡ100 lượt". Missing catalog preserves bounded guidance; finalization
  rejects a quote whose previously valid snapshot expired during generation.
- Identified Vynx sources read-only: vps_api.php/getProducts, sales_mode.php,
  commerce_catalog.php, commerce_stock.php and home/index.php. Provider getProducts
  can write cache/call provider; not executed. Cached VPS listing is about55days
  old; landing plan-data.php exposes only3plans. Neither is a fresh full catalog.
  Existing local read facade is VPS-only, absent on Azure, and needs current
  sales-mode review. Basjoo bridge branch bypasses legacy PHP catalog injection.
- Tests: dedicated catalog87/87; selected full suite417/417 local and417/417
  Linux (37.78s,1dependency deprecation warning). Initial added-test wiring failure
  was corrected; initial Linux attempt stopped before tests because test files
  were missing from the image. Evidence retained, not relabeled as passed runs.
  Runtime AST5files and diff check pass. All providers mocked; scratch SQLite,
  in-memory Qdrant; Linux network-none/read-only temporary container, no production
  mounts. Evidence: artifacts/catalog-20261202/linux-tests-pass2.txt and
  test-manifest-pass2.json (frozen source hashes, exit0).
- No deploy/commit/push, new Gemini requests, production config/DB/key/quota/timer
  edits, Vynx edits or cross-chat messages.20/20 prior live budget remains spent.
  AWS read-only snapshot:6249906176B free,88% disk used,1653MiB MemAvailable.
- BLOCKER: no fresh authoritative public publisher. Keep catalog config blank.
  Activation requires trusted UTF-8 public-catalog.v1.json, matching agent/workspace,
  actual observation time and <=300s validity (never re-date stale cache), under
  a protected directory outside webroot mounted read-only into Basjoo. Mount the
  directory, not an individual inode, to support atomic publisher replacement.
  Do not export credentials, customer discounts/orders or admin fields. Publisher,
  timer/DB grants, deep-product navigation and production rollout remain separate
  reviewed work; no fake catalog deployment. Model recommendation quality with
  real catalog is NOT RUN, not certified by mock/schema tests.

## Vynx public catalog exporter - 2026-12-02 (LOCAL CANDIDATE)
- User confirmed Vynx work finished. Preserved all prior dirty Vynx files;
  added backend/services/bot_public_catalog.php, CLI export-bot-public-catalog.php
  and isolated tests/bot-public-catalog.php. Extended getProducts with optional
  writeCache=true; false forces a fresh read without creating/reading/writing cache.
  Existing one/two-argument calls retain their behavior. No new HTTP route.
- Reused sales-mode visibility, monthly public VPS markup and stock helpers.
  Export covers monthly reference VPS/Hosting, typed MB/GB, live/demo and unknown
  bandwidth/stock. No customer discounts, accounts/orders, marketing claims,
  checkout/provisioning or bootstrap. Provider GETs require explicit CLI opt-in;
  none performed. Snapshot TTL cannot outlive provider stock evidence.
- Publisher writes only public-catalog.v1.json atomically to an existing private
  directory outside webroot. Fails before replacement on expired/fixture output,
  bad labels/values, missing sources, config drift or incompatible destination.
  CLI help/invalid arguments do not load config or connect to DB.
- Final checks: exporter94/94, PHP-to-Basjoo19/19, existing readonly82/82,
  operational bridge/quota277/277 including parallel, old canary58/58. Backend
  suite417/417 local (142.17s,39existing deprecations). PHP syntax/diff checks pass.
  Initial harness extension detection failed before tests; then a genuine name
  truncation regression was reproduced and fixed without changing shared helper.
  All DB/cURL/model data synthetic; no real config loaded by tests. Portable PHP
  8.2.36 downloaded from official Windows PHP with verified SHA256; local ignored
  .tools only, no PATH/system install. Contract verifier bypasses services bootstrap.
- Read-only SSH: five Azure dependency hashes match local normalized baseline;
  exporter absent on Azure. AWS6249701376B free (88% used),1679MiB MemAvailable.
  No production changes, commits/push, provider/Gemini calls or cross-chat message.
- Candidate: artifacts/catalog-publisher-20261202/{candidate.json,
  vynx-publisher-candidate.tgz};3runtime files31018B, compressed9106B. Not uploaded.
  Next approval is source-only backup + these3files on Azure + no-provider dry-run,
  no restart/DB writes. Retain original VPS adapter for rollback. Actual catalog,
  backend workspace binding, server-to-server refresh/transfer, AWS mount/release
  and a newly approved live model budget remain activation gates. Do not claim
  the bot is live-connected or run from a laptop-dependent production timer.

## Azure exporter source rollout - 2026-12-02 (DRY-RUN BLOCKED)
- User approved backup/upload exactly3files and no-provider dry-run. Verified
  dependencies and absent new paths; source-only VPS adapter backup retained on
  Azure under ProgramData/VynxBasjooTrial/catalog-publisher-20261202/before and
  local before-vps_api.php, hashes equal. Uploaded9106B approved archive; PHP
  lint3/3 on Azure; applied3exact runtime hashes. Five existing support/bridge
  hashes unchanged. No service restart/config/DB write, provider or Gemini call.
- Original CLI dry-run failed safely. PowerShell Stop-on-native-stderr prevented
  recording PHP exit metadata; helper capture corrected locally, not retried.
  Sanitized trace located Hosting bandwidth validation. Public-only SELECTs
  confirmed project/demo mode,6Hosting rows with positive prices;5have legacy
  bandwidth999999999999990, above receiver bound. No customer tables/raw config
  or credentials exported. Actual agent/workspace binding is NOT activated;
  workspace1 in metadata-only dry-run is explicitly provisional, no snapshot file.
- Prepared LOCAL one-file fix: map only this observed legacy bandwidth marker
  to unknown/null, not unlimited; retain all other bounds. Exporter103/103 and
  PHP-to-Basjoo19/19 pass with synthetic legacy shape. New candidate3475B archive,
  runtime10630B; NOT uploaded. Do not silently replace the approved frozen source.
- Live HEAD Vynx200, Basjoo health200; no generated chat/model smoke. Source
  rollback ready; no need to restore DB. Original exporter remains fail-closed
  and not connected to chat. Evidence in same artifacts folder: prepared/staged/
  applied/verification.json, dry-run-attempt1.json, bandwidth-fix.json.
- NEXT: approval for single-file bandwidth normalization + same no-provider
  dry-run. Server-to-server refresh, verified workspace binding, AWS receiver
  release and new live-model budget still pending; no production timer enabled.

## Azure bandwidth fix accepted - 2026-12-02 (DRY-RUN PASS)
- User approved one-file3475B fix and no-provider retry. Verified all3active
  hashes and5protected support/bridge hashes before change. Previous exporter
  backed up on Azure and local; SHA256 matches. Staged lint1/1; atomically
  replaced only backend/services/bot_public_catalog.php, new hash5759bfb68bf9e00d41ae141724433741fa9610376ead1c5c8555dea7e12b11de.
- Local recheck103/103 exporter and19/19 PHP-to-Basjoo contract. Real Azure CLI
  dry-run now exit0, success=true,14public catalog plans, published=false,
  providerAllowed=false. Source is project/DEMO; do not represent these as live
  provisioned services. No snapshot persisted or passed to chat; workspace1
  remains preview-only, not confirmed backend binding.
- Postflight3runtime hashes and5protected hashes pass; previous source and
  exporter backups retained. Vynx HEAD200 and Basjoo health200. No service
  restart, DB/config/key/timer changes, provider/Gemini calls, commit or push.
  Source rollback helper: catalog-publisher-release.mjs bandwidth-rollback.
- Evidence: bandwidth-prepared/applied/verification/health.json and dry-run.json
  in artifacts/catalog-publisher-20261202; earlier failure retained separately.
  NEXT: server-to-server refresh/transfer, backend-confirmed identity binding,
  approved AWS receiver/mount rollout and newly budgeted model/web evaluation.
  Current authorization completed; not permission to activate those later steps.

## Catalog sync connectivity preflight - 2026-12-02 (NOT ACTIVATED)
- User asked to sync. Read-only checks only: existing Azure SSH client is present;
  AWS .ssh has authorized_keys but no outbound private identity. No new keys,
  SSH grants, scheduled task/timer, snapshot transfer or backend change performed.
- Azure metadata probe disconnected; subsequent SSH to100.118.136.32:22 timed out.
  One bounded Tailscale ping (--c1 --timeout5s) also received no reply. Do not infer
  VM shutdown or change firewall/Tailscale services from this evidence alone.
- Vynx public HEAD200 and Basjoo AWS health200. Existing customer endpoints still
  respond; no model calls or customer data accessed. Sync blocked at connectivity,
  not evidence that the website is down. No background command remains running.
- Proposed next gate after connection recovery: dedicated restricted Azure->AWS
  push identity over Tailscale, public-only snapshots refreshed before300s expiry;
  no laptop relay, no provider reads, and chat activation remains a separate gate.

## Azure -> AWS catalog sync established - 2026-12-02
- User explicitly requested setup after Azure Tailscale re-auth restored SSH.
  Verified existing admin API metadata once: agent agt_bf652d192eb5 belongs to
  workspace2 (preview workspace1 was NOT reused). No agent/KB settings changed.
- Added only private sync components: Azure C:/ProgramData/VynxCatalogSync,
  AWS /home/ubuntu/basjoo-trial/catalog-sync. Existing Vynx3runtime+5support hashes
  unchanged; active AWS backend container ID unchanged. No new public endpoint,
  firewall/proxy edit, app release, service restart, DB/schema/customer change.
- Azure producer reuses current public exporter with provider=false. Dedicated
  Ed25519 key generated on Azure, SYSTEM-owned ACL, never exported. AWS added
  exactly1public key with restrict/from=100.118.136.32/forced receive.sh command;
  existing keys retained and backed up. Host key pinned through authenticated SSH.
  Receiver uses same strict catalog schema, agent/workspace binding, <=300s TTL,
  monotonic observations, atomic replacement and locks. No stale re-dating.
- Receiver runs in an existing immutable Python image with network none, no app
  data mounts, non-root UID1000,192MiB/.25CPU/64PIDs/no capabilities/no log driver,
 40s timeout. Host flock additionally permits only1receiver container at a time.
- Tests:12Linux receiver tests including negative subcases,11isolated PS sender
  checks, PHP lint pass. Real restricted-key probes reject shell(exit126) and
  invalid catalog(exit1), preserving snapshot hash. Initial probe command exceeded
  Windows command-line length before execution; switched to a private test script.
  One ad-hoc local quoting check was invalid and not counted as verification;
  final source verification uses the reviewed release helper and passed8hashes.
- SYSTEM scheduled task VynxPublicCatalogSync enabled every2minutes, IgnoreNew,
 90s hard task limit. Manual transfer + two independently scheduled transfers
  exited0,14public plans; subsequent post-host-lock transfer and scheduled run
  also passed. Latest verified snapshot age15.09s, all providerModes=demo.
  Vynx HEAD200/Basjoo health200. Provider/Gemini calls0;20/20 prior model budget
  remains exhausted. No commit/push or local-laptop relay.
- Evidence: artifacts/catalog-sync-20261202: tested/manifest, manual-sync,
  boundary-probe, automatic-first/second, post-limit-refresh, receiver-limit,
  verified-* and health.json. Latest status remains one bounded JSON file on Azure.
  Rollback: node E:/Basjoo/deploy/trial/catalog-sync-release.mjs disable disables
  only this task and removes only its exact key, retaining other keys/source/data.
- COMPLETE for file synchronization only. Chat catalog is NOT activated: the
  running backend still has no catalog reader/mount configured. Next separate
  rollout must test/freeze receiver-enabled API patch, mount data directory RO,
  set VYNX_CUSTOMER_CATALOG_FILE, present rollback/restart scope and obtain approval.
  Generated chat/Gemini evaluation needs a new approved budget; no claim of live
  model recommendation acceptance from these transport tests.

## Catalog chat activation candidate - 2026-12-02 (WAITING FOR RELEASE APPROVAL)
- User requested next step. Audited active image/current source and Git status;
  existing dirty changes preserved. Actual base remains support-sprint-20261201,
  image2d5330c89594a9e6ef016dc659a7711ed37b45d8393247b8e5364a3684e39094.
  Diff against running container selects exactly5runtime files: config.py,
  api/v1/endpoints.py, services/reply_guidance.py, services/vynx_navigation.py,
  services/vynx_catalog.py (new). Navigation registry already matches; not replaced.
- Added6synthetic chat-preparation regressions: atomic publisher replacement is
  visible on next turn; missing/expired/wrong-workspace/corrupt/fixture snapshots
  keep bounded chat preparation available without trusting catalog. No engine,
  model/provider, schema, API contract or frontend changes beyond the scoped patch.
- Selected suite423/423 local (141.48s,39existing dependency warnings),423/423
  Linux (41.01s,1deprecation). Linux uses actual current image dependencies with
  frozen overlay in synthetic scratch, network none and no production mounts.
  This is NOT final built-candidate-image acceptance; rerun after approved upload.
- Separate pure-schema mount probe passed on the real public snapshot:14plans,
  workspace2, modeDEMO, kernel read-only mount=true, no customer DB or model call.
  Backup of5existing selected/related source files from live container58436B saved
  locally, hashes verified. No .env/DB/chat/keys copied. No server app/config change.
- Candidate archive112841B, prospective5runtime files + tests + COPY-only
  Dockerfile + compose. Compose semantic changes exactly backend image,
  VYNX_CUSTOMER_CATALOG_FILE and1read-only catalog directory bind. Keep old full
  server source10913092B intact; clone on server into new release before overlay,
  not a dirty local repo overwrite. Planned extra disk <=100MiB; observed free
 6248583168B and MemAvailable1703040KiB. Current6containers healthy.
- Rollout after explicit approval: scoped upload, offline image overlay, final
  image423tests before backend switch, backend-only recreate; existing web Nginx
  upstream graceful reload if required for changed Docker IP, no proxy config edit.
  Roll back old image/compose/current pointer on regression; retain DB and quotas.
- Evidence: artifacts/catalog-chat-20261202/{manifest,tested,linux-tests,
  mounted-catalog-check,rollout-plan}. Source diffs and before-source.tgz retained.
  No upload/build/restart/commit/push or Gemini calls this step. Proposed maximum
 4new Gemini requests for synthetic web dialogue is NOT approved or consumed;
  prior20/20 budget remains exhausted. Await release and separate budget approval.

## Catalog chat rollout rejected and rolled back - 2026-12-02
- Approved candidate uploaded/built; final Linux image passed423/423 offline.
  Backend replacement and health succeeded, but real Vynx chat FAILED: no named
  plan/price and falsely described DEMO Hosting as real provisioning. Not accepted.
- Rollback completed: old support-sprint-20261201 image/current restored; health
  rechecked healthy. Data, quotas, keys and other services retained; no DB restore.
- Root cause reproduced with network-none container as actual worker999:999:
  catalog directory1000:1000/0700 and file0600 reject the worker with PermissionError.
  Earlier root loader probes were insufficient deployment checks, not acceptance.
- New Gemini allowance4: reserved3 for failed website request (actual retry count
  unknown); at most1 remains. No follow-up call, no automatic budget reset/retry.
  Synthetic visit end also failed; primary evidence retained in live-budget.json.
  Old harness did not persist its ticket/marker before failure; cleanup unverified.
  Do not scan customer records or delete an unidentified synthetic ticket.
- Local correction in progress: catalog-only group-readable publication, actual
  cross-UID/atomic-replacement tests, explicit unknown provisioning guidance, and
  independent cleanup error recording. Previous frozen bundle/evidence preserved.
  No corrected receiver/permissions or new backend release applied yet. Revised
  production scope and sufficient fresh website-test budget require approval.

## Catalog worker correction ready locally - 2026-12-02 (NOT DEPLOYED)
- Read-only verification: old backend image/current still healthy, actual
  python/uvicorn workers999:999. Real catalog access under999:999 reproduces
  PermissionError. No keys, customer DB or chat history accessed.
- Local receiver now requires owner/group-matched0750 directory; validated
  staging remains0700/0600, publication becomes0640 on every atomic replacement.
  Planned receiver1000:999, catalog directory/file1000:999, API stays999:999.
  No world access/group write; no recursive permissions or app-user changes.
- Linux transport15/15, zero skips: real writer1000:999, worker999:999 reading but
  unable to write/create, unrelated1001:1001 denied, three atomic publications.
  First Node result parser rejected its own '0 failed' summary; corrected parser
  and reran successfully. Earlier failed harness evidence retained, not hidden.
- Added unknown provisioning guidance when catalog is unavailable, including
  expired/corrupt/wrong-workspace fixtures. No assertion that prompt tests prove
  real model compliance. Full selected suite425/425 local141.89s(39dependency
  warnings) and425/425 Linux40.81s(1deprecation), Linux runs as999:999 with network
  none, source-only overlay, synthetic DB/Qdrant, no production mounts.
- Live harness now persists its own synthetic ticket/marker before assertions,
  records cleanup failure separately, requires exact active approved image and
  checks actual999:999 catalog loader before any new model attempt. Syntax pass;
  revised live test NOT RUN. Original failed ledger untouched/reserved3of4;
  at most1 remains there and is insufficient for public retry-cap3. No new calls.
- Revised frozen local bundle118211B, 5API runtime files+2receiver scripts;
  estimated extra server disk<=100MiB. Sampled free disk6236823552B and
  MemAvailable1449400KiB. Evidence artifacts/catalog-worker-20261202 contains
  receiver/API tests and manifest; old release/bundle/images retained.
- NOT RUN: revised upload/build/final-image tests, production catalog permission
  changes, next scheduled refresh/readability checks, backend replacement and
  Gemini/web acceptance. Need revised rollout approval and proposed new cap4
  attempts (including retries/errors), leaving the old remaining1 unused.
  Rollback must restore old app first, receiver scripts and exact catalog-only
  ownership/modes under receiver host lock; retain DB/quotas/keys/evidence.

## Catalog worker approved rollout underway - 2026-12-02
- User approved revised scope and4new Gemini attempts including retries/errors;
  old remaining1 is not reused. New approval/ledger namespace catalog-worker-20261202.
- Preflight passes: baseline unchanged,6healthy containers, free disk5.81GiB,
  MemAvailable1701MiB. Receiver/schema source backed up locally; full old release
  and previous local source-only backup retained. No secrets/customer data copied.
- First offline build failed before any app switch: BuildKit resolved FROM
  sha256:image-ID as a registry name. Original recipe/archive retained; uploaded
  separate360B build recipe using existing support-sprint tag after exact base
  digest verification. Same5runtime hashes; no dependency/model changes.
- Final built image425/425 passed41.01s as999:999, network none, isolated synthetic
  data, no production mounts. Only then installed2receiver scripts under host
  flock, backed up scripts on AWS and changed exact catalog directory/file to
 1000:999/0750 and1000:999/0640. Actual999:999 read-only mount sees14DEMO plans.
- Waiting for next automatic refresh before API switch; first bounded probe was
  before next scheduled run and correctly refused acceptance. Azure task metadata
  ready/lastResult0, next21:38:38UTC. No task schedule/key/service changes.
- Live harness end action corrected to existing end_reason=user contract; uses
  only its new synthetic visit tokens. Original unidentified failed visit remains
  untouched. No new Gemini calls, backend still old at this checkpoint.

## Catalog worker acceptance failed; safe rollback verified - 2026-12-02
- Scheduled refresh with corrected receiver passed: newer observed_at21:38:14UTC,
  publication0640/1000:999 and actual999:999 reader still works on RO mount.
  Backend switched successfully; final hashes/worker IDs, unchanged app-data volume
  and5other container IDs verified.14DEMO rows visible; no AI tools enabled.
- One new synthetic Vynx HTTP->PHP->Basjoo dialogue FAILED required named-plan/
  price criteria. Unlike the previous failure, bot correctly stated DEMO and
  out-of-stock. Public snapshot confirms all6Hosting rows are DEMO/out_of_stock:
  AK1/8000,AK2/16000,AK3/24000,AK4/32000,AK5/40000,Vynx Hosting Plus/60000 VND
  per1month. Do not falsify stock/mode to pass a test. Missing reference details
  are a dialogue-policy issue, not continuing catalog read failure.
- New ledger reserved3of4 for website retry allowance; actual attempts unknown.
  Follow-up NOT RUN; remaining1 insufficient for public cap3 and not spent.
  No retries/new budget. Own synthetic ticket44 ended successfully through
  existing end_reason=user contract. Earlier unidentified test ticket not touched.
- Restored baseline image/current, receiver scripts and original catalog-only
 1000:1000/0700 directory,0600 file under host lock. Verified3source hashes,
  original DB mount,5unrelated container IDs and6healthy containers. API healthy,
  Vynx HEAD200; since-rollback log scan tracebacks0/error lines0, raw logs suppressed.
  Automatic sync continues after rollback:14fresh rows observed21:46:13UTC.
  No DB restore, quota reset, key/schema/Azure config changes, commit or push.
- Local follow-up now distinguishes reference inspection from a purchasable
  recommendation: explicitly requested verified names/prices must still be given
  with accurate DEMO/stock/period labels, without offering provisioning or restock
  promises. Added4regressions, including both API transports; no guard weakened.
- Tests429/429 local176.40s(39dependency warnings),429/429 Linux worker999:999
 41.20s(1deprecation),15/15 Linux permissions with zero skips. These are prompt/
  mocked transport regressions, NOT proof of new Gemini/web acceptance.
- New frozen local candidate artifacts/catalog-reference-20261202/catalog-reference.tgz
 118936B, same5API files+2receiver scripts, <=100MiB extra disk. Corrected local-base
  build recipe included; runtime changes since worker candidate only2prompt modules.
  NOT uploaded/built/deployed; final new image tests and Gemini/web evaluation NOT RUN.
  Need revised release approval and proposed fresh4attempt cap; preserve all prior
  bundles/ledgers/rollback evidence and leave remaining1unused in each old ledger.

## Catalog reference rollout approved - 2026-12-02
- User approved frozen118936B candidate and4fresh provider attempts including
  retries/errors. Prior ledgers remain untouched. Reused scoped release helper
  with explicit reference revision; no new framework, schema or provider changes.
- Preflight6healthy containers,5.80GiB free disk,1704MiB MemAvailable; original
  source/receiver backup and exact baseline verified. Uploaded only approved
  bundle, cloned retained source and built COPY-only image using digest-verified
  local base tag.5runtime hashes/syntax match; production backend still old.
- Final429test image verification running as999:999 with network none and
  synthetic data, no app-data mount. No new Gemini call at this checkpoint.

## Catalog reference release accepted and retained on AWS - 2026-12-02
- Final built image4fd89baf66dcb929bdf61ac9122ff83dd0436573c1f1533b13bc9be5a0e0747f
  passed429/429 in41.33s as999:999, network none, synthetic data/no live DB mount.
  Catalog-only permissions/receiver installed under flock; subsequent automatic
  refresh observed21:54:13UTC passed worker read-only probe. Then replaced only
  backend, reloaded existing web upstream without proxy configuration edits.
- Actual Vynx HTTP->PHP->Basjoo turn PASS: Vynx Hosting Plus, publicID71,
 60000VND/1month,20000MBdisk/100000MBbandwidth, correctly DEMO/out_of_stock.
  Verified all named/quoted specifications against actual public snapshot, not
  just automated string checks. Correct named customer catalog link; no capacity
  guarantee, real provisioning, completed action or staff-transfer claim.
- Same-session deployed ASGI continuation in English PASS: retains200000VND/month
  and70visits/day; explicitly rejects DEMO as real hosting. Real model2turns,
  reserved4/4 attempts (website3conservative, exact retries unknown; ASGIactual1).
  No additional calls, old ledgers untouched. Website synthetic ticket45 ended
  successfully; no customer chat read/deleted. Basjoo synthetic history may follow
  normal retention; no broad DB cleanup or quota reset.
- Final worker/source hashes and6healthy containers verified; other5container IDs
  and original DB mount unchanged. New snapshot observed21:58:13UTC readable by
  actual999:999; catalog mountRO. Website HEAD200/APIhealth200. Acceptance-window
  logs tracebacks0/ERRORlines0 (raw logs suppressed), free disk6209372160B and
  MemAvailable1727972KiB. Updated full release/current retained on AWS.
- Evidence: artifacts/catalog-reference-20261202 contains immutable manifest,
  backup/preflight, image tests, sync proof, applied/verified, live-budget and
  accepted.json manual review. All earlier failed bundles/ledgers and old full
  source/images/receiver backups retained. No commit/push, schema/key/Azure proxy
  changes or AI tools. Scope accepted: catalog support patch + two live turns,
  NOT full conversation quality, admin/cpanel or complete-roadmap acceptance.
- Rollback if regression: node E:/Basjoo/deploy/trial/catalog-worker-release.mjs
  rollback catalog-reference-20261202 (old API first, then receiver/catalog-only
  modes under lock; DB/quotas retained). No further automated model calls planned.

## Bot-MeowBibi repository preparation - 2026-12-02
- User authorized commit/push of Basjoo source to EmBeHocCode/Bot-MeowBibi.
  Verified target is public/empty and Git push dry-run succeeds. Retrieved full
  upstream ancestry without merging source;425upstream commits retained. Original
  origin preserved as upstream; new origin points only to the requested repo.
- Added Vietnamese README,3Mermaid blocks, architecture/flow documentation and a
  report migration guide. Original README retained as README.upstream.md; original
  MIT license/copyright unchanged. Vynx PHP source remains in its separate repo.
  Docs distinguish inherited capabilities, deployed support and planned tools;
  actual previous Word/PDF report not supplied and not modified.
- Publication ignores exclude source archives, runtime artifacts, credentials,
  DB/sidecars and private configuration. Pattern scan reports no findings in the
  publishable tree; scanner also has5/5isolated tests. This is not a guarantee that
  every possible secret format is detectable; index/path/diff review still needed.
- Fresh tests:429/429selected backend149.87s,13/13backendi18n8.06s,527/527dashboard
  in61files216.71s,21/21widget4.80s,5/5publication. Dashboard/widget typechecks pass.
  Backend runner initially missed the pure gettext compiler in scratch; copied
  only that dependency and reran i18n successfully. No runtime app change from fix.
- Dependency deprecation warnings remain; jsdom emitted two unsupported-navigation
  warnings without failing tests. Markdown UTF-8/fences/local links checked;3Mermaid
  blocks present but rendered diagrams not verified in a browser. No new model
  requests, production changes, startup/migration or deployment for publication.
- Git author identity was missing on this reinstalled machine. User confirmed
  EmBeHocCode and the verified GitHub noreply identity; configured only this repo,
  not global Git settings. Source/tests staged for the authorized commit/push.
  Final publication is verified by remote main SHA and working-tree status.

## Product-focused technical documentation - 2026-12-02 (LOCAL ONLY)
- User requested a report-ready description of MeowBibi behavior and Vynx linkage.
  Updated README to lead with product purpose, feature status and request flow;
  preserved LICENSE/copyright notices and existing upstream reference documents.
  No claim of original authorship for the complete codebase added.
- Added MEOWBIBI_FUNCTIONAL_SPEC.md and MEOWBIBI_DIAGRAMS.md. Covers actors,
  functional cases, input/preconditions, two-request website bridge/job handling,
  context/retrieval, catalog TTL/stock/DEMO, routes, data separation, errors and
  current-versus-planned operations. No private VPS reads or mutation marked active.
- Ten Mermaid blocks across README/architecture/new diagrams: use-case overview,
  activity, sequence, RAG, core ERD, deployment and catalog synchronization views.
  ERD45fields/12foreign-key attributes matched to Python AST without importing
  application/database modules. Selected10entities are not the entire schema.
- Checked4documents for valid UTF-8/fences and22local links. Publication pattern
  scan536files/no findings; diff whitespace check passes. Mermaid cardinality
  notation checked against official docs; diagrams not browser-rendered this turn.
- Documentation-only changes, no runtime/DB/config/model calls, no commit/push
  for this supplement. Full app tests not rerun because runtime files unchanged.

## P3 monthly-sales admin MVP - 2026-12-02 (LOCAL ONLY)
- User approved implementation and coordination with Main-Em Cloud. Confirmed
  current Vynx HEAD5d1f9cd9 and existing Console/staging gateway contract. Kept all
  pre-existing Vynx edits intact; no PHP application files changed by this task.
- Added default-off /api/internal/vynx-read-chat using the existing PHP envelope,
  one-use ticket/delegation, session-derived finance.view and one monthly-sales
  tool only. No new Console UI, SQL/business query, DB schema or tool framework.
  Existing staff/sp_admin permissions follow PHP RBAC; audience admin is a channel,
  not a model-provided role. Production environment is deliberately refused.
- One bounded Gemini-compatible tool-selection request, no automatic retries or
  second model summary. Strict report/calendar/arithmetic/source/binding checks;
  PHP-backed deterministic totals exclude DEMO/unverified and never claim profit,
  wallet deposits/all-site revenue or executed mutations. No private report is
  persisted into Python chat/memory/RAG; PHP retains its scoped conversation log.
- Selected offline regression:379/379 PASS in120.52s, including12 PHP CLI interop
  tests and real Console send -> Python ASGI -> PHP consume/read/commit roundtrip
  with synthetic SQLite and mocked model. Tested replay, support/admin separation,
  permission revocation before delivery, expired tickets, timeout and query errors.
  Optional source-only runner copies18 PHP files, never bootstrap/config/DB data;
  PHP runs -n with no curl and isolated environment. Two initial large-input tests
  hit Windows fixture-name limits; short parameter IDs fixed it, reruns passed.
- Existing PHP suites independently rerun: gateway28, staging17, monthly-sales31,
  runtime38 PASS;1 OS symlink check SKIP. Dashboard tsc --noEmit PASS; Python AST
 11/11 PASS. No Python typechecker/linter configured/installed; not claimed passed.
  Publication pattern scan544files/no findings before final docs; not a complete
  secret audit. Final small cleanup/static review and focused tests recorded next.
- No model calls used (0/12 new approved maximum), provider/VPS calls, customer DB
  access, production config changes, SSH/deploy/restart, commit or push. Remaining
  live gate: approved isolated HTTPS staging, PHP route/factory/private ticket ACL
  and per-table SELECT grants on synthetic DB, then bounded real Gemini + web
  acceptance. CLI interop is NOT proof of deployed routes/proxy/grants or AI quality.
  Full P3 admin-document retrieval, other tools and all mutations remain outside MVP.
- Final current-source focused rerun:123/123 PASS in18.07s including12 PHP interop
  tests,0skip. Final publication scan544files/no findings; git diff --check PASS
  (existing CRLF normalization warnings only). All test/typecheck processes exited.
  Live Gemini/website gate remains unrun, not passed. No production actions taken.

## P3 staging preparation - 2026-12-02 (NO LIVE RELEASE)
- User approved preparation and requested English for cross-session technical
  requests/replies; user-facing updates remain Vietnamese. Coordinated with
  Main-Em Cloud in English after that instruction; no Vynx files modified.
- Read-only SSH succeeded to AWS and Azure. AWS:2CPU, load roughly0.07-0.21,
  root available6160310272B, MemAvailable1819548KiB at candidate freeze; all6
  containers healthy. Azure:2CPU/3percent load, RAM free89844KiB of1043196KiB,
  C free35460739072B. No additional workload started on low-memory Azure.
- Added p3-staging-preflight.mjs. Frozen final24-file207026B candidate retained
  locally under artifacts/p3-readonly-20261202-r2 with hashes and baseline image
  4fd89baf66dc. Initial19-file bundle missed catalog_fakes/synthetic JSON and
  failed collection; retained earlier bundle and captured failure, added only
  explicit fixture dependencies. This was packaging, not a production bot fix.
- AWS temporary image test PASS367/367,0fail/0skip, UID/GID999:999, network none,
  root filesystem read-only, tmpfs only,512MiB RAM/640MiB swap total/0.5CPU.
  No production mounts, DB reads, image build or provider calls. Temporary
  container used --rm and exited. Exact6production container IDs/images/health
  and current-release pointer matched before/after. PHP12interop cases explicitly
  excluded from this image run, NOT counted as pass; prior local CLI evidence stands.
- AWS PHP lacks pdo_sqlite/mbstring; no packages installed. Existing source has
  no verified isolated HTTPS site/private factory/MySQL staging principal; Console
  needs its real bootstrap plus synthetic MySQL, not a web-exposed CLI harness.
  SQLite/CLI tests do not verify MySQL grants or deployed HTTPS routes/proxies.
- New approval requested for a separate AWS stack bounded800MiB RAM/1.5GiB disk,
  Tailscale-only8086, synthetic MySQL/PHP/API/HTTPS, no production changes. Do not
  treat preparation approval as stack-creation approval. Gemini remains0/12.
  No commit/push/release switch/restart/cleanup or production configuration edits.

## P3 isolated AWS acceptance - 2026-12-02
- Human explicitly approved separate synthetic stack <=800MiB RAM/1.5GiB extra
  disk, Tailscale-only8086, no production mounts/config/restarts. Created only
  /home/ubuntu/meow-p3-staging/20261202 and meow-p3-{api,db,php,web}; API384MiB,
  MariaDB256MiB(socket-only),PHP128MiB(private FPM socket),TLS proxy32MiB.
  PHP has internal-only network; API has Gemini egress. No packages installed
  globally; pinned official PHP/MariaDB images and existing API/web images reused.
- Vynx collaborator supplied frozen1397-file28.9MB Console-only source allowlist,
 17/17offline prep tests, synthetic schema/password generator/private PDO factory.
  Original Vynx dirty files preserved. No original config/env/uploads/DB/CLI harness
  exposed. Added2EMPTY synthetic header tables(invoices/cards) after45query-recorder
  checks and actual schema marker; no changes to the5read-principal grants.
- HTTPS33/33 actual checks PASS before enabling model: real Console/session/CSRF,
  private PHP->Python->PHP ticket chain, role/room isolation, blocked mutation
  routes and protected paths. Actual MariaDB factory/SHOW GRANTS/report verified;
  later actual negative UPDATE and ungranted wallet SELECT both denied1142.
- Staging-only fixes: source-dir umask blocked nonroot API; Nginx absolute include
  and tmpfs temp paths; internal-only Docker network suppressed published port,
  so proxy alone also joined staging-egress. No production proxy/firewall edits.
  HTTPX trust_env=False ignored environment CA: explicit verified SSLContext added
  only in staging composition. Preserved HTTPX namespace/Limits after regression.
  Budget lock initially root600 blocked worker before any provider request; changed
  only that lock to999:999/0600, kept ledger/history intact(no counter reset).
- Budget adapter6/6 isolated tests PASS. Four REAL Gemini Console turns then PASS:
  Nov2026 verified VPS225000/3, follow-up Dec90000/1, Jan2027zero, mutation refusal.
  Scope/demo/unverified/incomplete/source/VN time manually reviewed. Used4/12 actual
  provider attempts,8remaining; no retry after a real provider error. Initial
  pre-provider failure used0 and all evidence retained. Primary existing Gemini
  key relayed only internally into separately encrypted synthetic AI DB; never
  downloaded/printed and original support agent/settings untouched.
- Desktop/mobile isolated Edge contexts render the real accepted conversation;
  browser adds0model calls. Strict local Node HTTPS CA check PASS separately;
  private-CA bypass confined to disposable browser contexts, OS trust unchanged.
  Synthetic login JSON is local ignored *.private.json with protected NTFS ACL
  for current user+SYSTEM; no credentials in chat. Local icon font/CSS already in
  source reused, license preserved, no CDN script access. UI-state readiness
  adapter was pending at this checkpoint; completed separately below.
- Latest resource proof: extra740466688B(<1.5GiB), root available5419401216B,
  MemAvailable1864368KiB; all6production IDs/images/health/current pointer unchanged.
  Evidence artifacts/p3-staging-20261202; no production AI Tools, commit/push,
  production DB/schema/key edits, data cleanup, new VM or paid infrastructure.

## P3 staging UI readiness acceptance - 2026-12-02
- Reviewed frozen state-v1 manifest55b1031bce03; independently reran102/102
  offline PHP checks. Applied only4adapter PHP files to isolated php-entry,
  preserved login.php and saved old router for rollback. No production source,
  credential, schema, grants, proxy change or container restart in this step.
- New actual strict HTTPS checks69/69PASS: admin/staff/sp_admin/member/guest,
  exact response fields, non-manager filtering, forged identity ignored, CSRF,
  blocked legacy mutation, no private material. Real factory/MySQL config ready;
  process-local invalid URL/missing factory/disabled flag all fail closed.
  Ticket-store byte hashes and provider-budget ledger unchanged throughout.
- New desktop1440x1000 and mobile390x844 Edge runsPASS; visually inspected both
  screenshots. No false legacy configuration warning; local Remixicon font/CSS
  loaded, no horizontal overflow, existing4-turn conversation preserved. Browser
  submits0turns. Historical screenshots/reports retained under unique filenames.
- Known bounded-staging limitations: original manual connection button remains
  blocked and label stays unchecked; unrelated finance/navigation/settings/memory
  controls are not enabled or accepted. Private CA valid3days; browser warning
  outside disposable QA contexts requires separate trust handling, not global
  certificate verification bypass. Synthetic accounts/data only, not production
  login/full-site/business acceptance. No automatic live rerun or ledger reset.
- Final resource/permission proof: additional740597760B(~706.3MiB), available
  disk5419270144B(~5.05GiB), MemAvailable1855956KiB(~1.77GiB), memory caps800MiB.
  Actual restricted UPDATE and wallet SELECT both denied1142; all6production
  container IDs/images/health unchanged. Gemini remains4/12,8remaining.
- Final local focused regression rerun123/123PASS in13.52s, including12PHP CLI
  interop tests, source-only scratch and external networking blocked. JavaScript
  syntax/Python AST/diff checksPASS. Publication pattern scan583files,0findings;
  not a comprehensive secret/security proof. No commit/push/production rollout.

## P3 production request - 2026-12-02
- User now explicitly requests commit/push and deployment using REAL Vynx data.
  Synthetic staging acceptance is not production acceptance. Keep APP_ENV as
  production; do not reuse fixture schemas/accounts/factory or bypass deny gates.
- Coordinating English-only technical readiness audit with Vynx owner for real
  Console routes, PHP gateway, restricted principal and private ticket store.
  Current commit checkpoints tested P3 source/staging only; live activation must
  follow explicit production-safe gating, bounded deployment and rollback checks.

## Production preparation and deployment tracking - 2026-12-02
- Human approved production preparation and separate record-only GitHub tracking
  for BOTH repos; no VM upgrade/extra fees, no automatic deploy on push. Added
  independent default-off Python production endpoint/config/client, exact monthly
  actor/input policy, reused bounded stage transport without relaxing stage gates.
- Local437/437PASS incl12PHPinterop; AWS current-image overlay425/425PASS with
  network none/read-only/tmpfs/no production mounts/0models. Initial new long
  parametrized case names caused2Windows fixture-path setup errors; explicit short
  IDs fixed the tests, no guards changed. First local freeze miscounted tests;
  kept r1, generated r2 with correct425image count, no test assertions relaxed.
- Independently reran collaborator PHP prep220checks+32packaging checksPASS using
  syntheticSQLite/stubtransport. Hash-pinned production overlays preserve deployed
  legacy send/search/default-off flow. Two restricted routers/private5tablePDO
  factory/2sMariaDBstatementdeadline/nativeWindowsJoblauncher prepared locally.
  ActualWindowsHTTP/concurrency/ACL/Joblimits/realDBgrants/TLS remainNOT_VERIFIED.
- Capacity preflight5/5unit testsPASS; actual Azurefree70536KiB(~68.9MiB) immediately
  fails256MiB/300s gate. AWSfree5418831872B,RAM1861068KiB. No worker launch, DB
  principal/grants, production upload/restart/proxy/flag/customer-data changes.
- Record-only workflow/helper10/10testsPASS, YAML/manual-only/least-privilege checks
  PASS. Tracking-only commits pushed Bot2a32187 and Vynx5683f335 (isolated worktree,
  original dirty Vynx files untouched). Created production/staging environments
  without replacing existing rules; no active deployment hooks found. No VPS keys
  or credentials committed/uploaded. Uses GitHub Token only inside recording job.
- Existing P3 Bot staging9scoped source hashes matchfd3f1fa after textCRLF/LF
  canonicalization(raw hashes retained); strict HTTPShealthPASS. Recorded that REAL
  synthetic staging release only: deployment8228111736, workflow46897336283SUCCESS.
  Recording changes no server/DB and calls0models. Vynx production history remains
  pending provenance; tracking-only commits are NOT website deployments.

## Existing cPanel connection diagnosis - 2026-12-02
- User resumed panel work and supplied live connection-error screenshot. Prioritize
  restoring LEGACY admin transport separately from dormant P3 production tools.
- AWS old TS service active, loopback10001health200, unauthcapabilities401; Basjoo
  support containers healthy. Azure knownNext3001capabilities502(fetchfailure).
  Effective PHP/Next upstream URLs still UNKNOWN: private env not read.
- Azure publicAWS3.25.155.199:443TCPtimeout; private100.116.247.49:443connects and
  strictTLS/SNI ai.vynxcloud.me verified, then403. Nginx existing exactlegacyroutes
  allow publicAzure4.193.101.70/oldoperator/loopback, notAzureTailscale100.118.136.32.
  Azure no10001listener: Nextsource localhost10001fallback is unusable ifselected.
- Prepared narrow two-routeACL patch locally,6/6unitchecksPASS; protects denyall,
  unchangedupstream/unrelatedroutes, rawCRLF, refusesduplicate/broad/nestedconfig.
  Human approval for private transport restoration requested; NOTapplied. No
  credentialread/authenticatedprobe/model/DB/config/service/proxychange. Azure
  latestfree104724KiB(~102.3MiB), stillbelowP3capacitygate.

## Student-focused improvement batch - 2026-12-03
- Scope: practical student advice, verified admin reads, operational alerts and
  demonstrable access control; no enterprise-scale rebuild or autonomous writes.
- Reproduced catalog-trigger omissions for Vietnamese currency and server/may-chu
  wording; fixed in reply_guidance.py with owning-user budget followups. Added
  student/root/runtime/upfront-budget guidance without invented student discounts.
- Source-only scratch tests: support265PASS; separate auth/identity/admin suites
  232PASS/1Windows-symlinkSKIP. Counts overlap; do not add them into a unique total.
- AWS final-image network-none/read-only/synthetic acceptance282PASS,0SKIP,
  0provider/model calls. Released ONLY reply_guidance.py as student-advice-20261203;
  prior image/source retained. Backend recreated, existing Basjoo Nginx reloaded;
  five other containers/data mounts and legacy Meow-AI/guide timer unchanged.
- Postflight:health200,exact runtime hash,current public catalog valid,five pure
  live-source assertionsPASS,noERROR/traceback in sampled3minlogs. Initial verifier
  falsely treated Docker mount order as drift; order-only normalization4testsPASS,
  all mount fields/RW/source/volume checks retained; independent verifyPASS.
- No live Gemini dialogue/user-browser acceptance in this batch; mocked dialogue
  success is not a guarantee of model answer quality. No key/schema/quota change.
- Vynx local heartbeat hardening106synthetic checksPASS,SQL+21aggregate keys
  preserved. NOT deployed:production reconciliation runner/clock convention still
  unverified; release would also require approved-guide source-pin renewal.
- HostCPU/RAM monitoring is not per-customer VM telemetry; disk collection,
  proactive resource alerts and real admin P3 reads are not claimed complete.
  P3 remainsOFF; prior Azure capacity/Windows/TLS/restricted-DB gates still apply.

## Existing cPanel private connection restored - 2026-12-02
- Human explicitly approved bounded Tailscale repair. Permitted internal projection
  confirmed PHP launcher URL=https://ai.vynxcloud.me/api/web-chat, existing key
  present; no secret values printed/persisted. Next is not this directPHProute,
  so left Next configuration/process untouched.
- Initial guarded ACL inspections stopped before writes: source has nested if and
  limit_except method-deny blocks, invalidating flat/one-deny assumptions. Added
  balanced-block scan and line-anchored addressdeny validation;8/8testsPASS,
  including nested/security/methodguards. No live guard removed or weakened.
- AWS exact2allowlines/60bytes added forAzure100.118.136.32 ONLYwebchat/capabilities.
  Privatebackup /var/backups/meow-ai/cpanel-tailscale-20261202; nginx-t+reloadPASS,
  oldAPIhealth200/Basjoohealth200/containerIDimagehealth+otherNginxsitesunchanged.
  Unallowed AWS Tailscale source still403; no key still401 on allowed loopback.
- Azure addedONLYhosts100.116.247.49 ai.vynxcloud.me, retained1160originalbytes
  +hostsACL. Privatebackup underexistingVynxCloud-secrets/legacy-cpanel-tailscale-
  20261202-142641-2f59ff80. StrictTLSprivatepreflight401; ordinaryDNSnowprivate,
  strictTLSunauth401; existingkeyinmemorycapabilities200/serviceMeow-AI/
  integrationvynx_admin_v1/actionsEnabledfalse. ActualDEPLOYEDPHPhelper
  vynx_ai_bridge_config.ready=true/check_bridgePASS407ms withoutbootstrap/DB.
- No PHP/Next/DB/service restarts, PIDsunchanged,0modelcalls/0customerDBreads.
  Browserloggedinconnectioncheck/livechatNOTRUN. This restoresOLDTSadmintransport
  only; MeowBibi support/P3tools/DBgrants/quotasunchanged. No fakeGitHubappdeployment
  recorded for configuration-onlyhosts/ACL. Privatebackups retained forrollback.

## Admin knowledge and financial containment - 2026-12-02 (NOT RELEASED)
- Source inventory:41modules,43/43adminpages,15/15controllers,64routes;
 35guidance-onlyrecords,6excluded. Reviewed safe page links/inspect procedures,
 per-record permissions, current identity and final-delivery revalidation. Missing
 withdraw handler/shared Commerce+forum action evidence remain explicit gaps.
- Frozen PHP s7 removes raw latest TOPUP/policy amounts from LLM context and
 handles income/revenue/profit/period intent plus bounded user-only followups.
 Existing today/queue handlers preserved; no new business SQL/tools/schema.
 Private pinned guide+106source hashes and receipt updater prepared; content
 changes need review, no training from chats, no scheduler installed.
- Independently verified:Python490PASS/1Windows symlinkSKIP; isolated current-image
 Linux479PASS(networknone/read-only/tmpfs/no live mounts); PHP326guidance/boundary
 +44contextchecks+5packaginggroupsPASS; normalized35records/70guidance skills
 acceptance108PASS(syntheticprincipals); refreshCLI6PASS; releaseoperator5PASS
 (syntax/hash/ACL/rollback/local exact synthetic probe). No real model calls.
- Azure audit106pinsPASS, local source-only backups saved under ignored
 artifacts/admin-reference-release-0a0de758576dfc6b/source-backup/. Source install
 initially reached private one-shot refresh, then post-install CLI probe failed
 because operator probe omitted explicit lazy helper include. Automatic rollback
 VERIFIED readonly793ca275... and finance5662c58d... restored; private config=false.
 Corrected probe passed on a source-only synthetic layout; subsequent large-stdin
 OpenSSH attempts stalled before source execution. Stopped retries per policy and
 terminated ONLY our confirmed audit/resume loaders. No production process restart.
- Final runtime:both original files unchanged, new helpers/private guide inert,
 reference disabled, scheduler NOTinstalled,0modelcalls/0realbusinessDBqueries.
 PHP/node/Caddy/MariaDB PIDs2032,2060,2084,2404,3624,4796unchanged. Azure last
 bounded audit freeRAM91860KiB/disk35458093056B. P3 resource gate still NOTpassed.
 apply/resume are source-disabled until a separately reviewed file-based private
 staging transport is validated; do not rerun old stdin deploy variants. Remote
 source-only backups retained at VynxCloud-secrets/admin-reference-release-
 0a0de758576dfc6b; no cleanup or deletion. No GitHub deployment success recorded.

## Scoped cPanel release completed over SCP - 2026-12-02
- User requested continued implementation after diagnostic SCP143B/524402B
 roundtrip/hash/UnicodePHP checksPASS. Replaced large-stdin transport with SCP
 of a pinnedJSONpacket and operatorFILE into private ACL/reparse-checked folders.
 Kept release0a0de758576dfc6b and immutable s7/k2 payload/previousbackups unchanged.
- Found an operator mode bug:preflight reused Resume boolean and selected apply.
 Disclosed it, successfully rolled back both originals, fixed exact-mode dispatch
 plus independent requested-mode/write guards and semantic regression test. THEN
 officialpreflight106pins/writes0PASS and officialresume/applyPASS. Retained every
 attempt/evidence; no claim that the initial unintended dryrun was read-only.
- Independently verified live4source hashes/privateconfig/receipt/ACL +74synthetic
 serverchecksPASS across35guidance records/publicdeny/forgedrole/financialfollowup.
 Serverprobepeak4MiB,0realDBqueries/0modelcalls. OriginalPHP/node/Caddy/MariaDB
 cores2032,2060,2084,2404,3624,4796remain unchanged with originalcreationdates.
 One broadPIDcomparison failed; it counted transientPHPCLI along withwebservers.
 Changed guard to identify actualPHP-S servers, retainedNode/Caddy/MariaDBguards,
 added syntheticclassification test; finalverifyPASS. Do not infer which transient
 PID caused that earlier mismatch because old error lacked before/after lists.
- Installed ONLYnewVynxAdminReferenceRefresh task:fixedlocalPHP-n,16MiB,60s,
 IgnoreNew,single dailyUTC20:15(~VN03:15),hidden/below-normal. ServerTZverifiedUTC.
 InitialscheduledrunPASS/LastResult0,receiptobserved2026-12-02T15:58:45Z,
 expires2026-12-04T15:58:45Z. SeparateverifyPASS/Ready/next2026-12-02T20:15:15Z.
 Hashes unchanged=>renew approvedmetadata only; drift=>queuepaths/no renewal.
 No training/chat ingestion/newcontentapproval, noDB/provider/network in updater.
- Current status:guideENABLED,35records; guardedfinancialcontextdeployed; oldTS
 cPanelbridge and Basjoo publicsupport remainseparate. BothAWSAPIhealth200.
 No service restart/env/key/proxy/schema/grants change or P3worker/tool activation.
 Azure finalscopedverifyRAM125048KiB/disk35459457024B;P3capacitygateNOTpassed.
 Operator+schedule suite8PASS; priorPHP326+44+5packaging rerunPASS. Logged-in
 browser/liveconversationNOTRUN; source/mockserverchecks are NOT fullConsoleE2E.
 Four-file localVynxsource sync requested from its owning chat to prevent reversion;
 no whole-site productionGitSHA or GitHubappdeployment success fabricated.
- Source sync subsequentlyCOMPLETED in originaldirtyVynxcheckout and cleanmanaged
 trackingworktree,4rawhashesEXACTs7,otherdirtychangespreserved. Independently reran
 TRACKING326+44+82=452checksPASS. Committed/pushed ONLYscoped4sourcefiles plus
 publicrelease4filemanifest/record-onlyscope metadata as Vynx72d9294c0db281ac5a8a5c41da55cd9b25f0f520.
 FinanceGitLFcanonicalSHA and actualruntimeCRLFSHA recorded separately, no blanket
 EOL/globalGitsettings change. Standalone originaldirtybranch was notreset/rebased.
- Manual GitHubrecord-onlyworkflow46923617215SUCCESS; actual deployment8231768597
 SUCCESS forscopeadmin-guidance/production/releasecpanel-guidance-20261202-
 0a0de758576dfc6b,manifest445788d77ab66cd78b6d5c934012e066b3ff713e15b75f6066d11043a591444f.
 Defaultbranch/workflowactive/actionsenabled and noactivedeploymenthooks verified;
 no automaticdeployonpush. Publicrecord attests ONLY4matchedruntimefiles, notwhole
 webSHA. Recorder11testsPASS eachrepo; combinedoperator/schedule/ACL/recorder27PASS.
