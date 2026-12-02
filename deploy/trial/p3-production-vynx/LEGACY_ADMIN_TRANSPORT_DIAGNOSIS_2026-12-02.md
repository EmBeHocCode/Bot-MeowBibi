# Legacy Admin Connection Diagnosis

Read-only Azure checks, 2026-12-02, starting14:09:24UTC/21:09:24Asia/Bangkok.
No restart/config/endpoint/key/DB/customer/session changes or authenticated model
requests. This concerns the CURRENT legacy admin connection, not P3 activation.

## Verified Findings

1. Current deployed PHP admin service/controller hashes remain
   `6ed701369028c9d0b25fc3a159219bc2eeb7c8fd023e0f2cf0df8f3cc0006af6` /
   `86f07ac17b585e58914d76232d4bf5852d47c59651bdb1d945e4cde061ece6bc`.
   Connection action calls GET configured `/api/web-chat/capabilities`. The PHP
   transport maps ANY non200 to the generic connect/timeout message before
   validating the service/integrations/actionsEnabled envelope. Screenshot alone
   cannot distinguish timeout,403,502 or invalid upstream routing.
2. Azure NodePID2404/Next is listening127.0.0.1:3001. GET its
   `/api/web-chat/capabilities` returned502 in606ms. GET `/health` returned307,
   a redirect, NOT a health pass. Caddy's HTTP:8081 proxy targets this Next server.
   This is old TypeScript Meow web, NOT the separate Basjoo support integration.
3. Actual source `C:/Sites/Meow-AI/apps/web/src/app/api/[...path]/route.ts`
   SHA256`3eec88cf3ce3100702c5899b0674e5bd36fc627e014f70df59678a189de3b486`:
   line7 uses BOT_API_URL or default`http://localhost:10001/api`; line18 builds
   upstream path; line53 fetches; catch79-83 returns502 on failure. BOT_API_KEY
   is injected if configured. Only source control-flow/names and public literal
   URL were read, no environment/key values. No Azure10001listener was found;
   direct TCP127.0.0.1:10001 failed in2017ms. The default target is not usable.
4. Azure DNS resolves ai.vynxcloud.me to3.25.155.199. TCP to that IP:443 failed
   after5042ms. Strict curl HTTPS with hostname/SNI retained via
   `--resolve ai.vynxcloud.me:443:3.25.155.199` failed exit28/status000 in5.002535s,
   before TCP connected. Private100.116.247.49:443 connected in96ms. Same strict
   HTTPS probe via private IP returned403, certificate verification result0,
   TCP94.8ms/TLS293.9ms/total388.7ms. No `-k`, Bearer or model request was used.
5. Effective PHP VYNX_MEOW_API_URL and Next BOT_API_URL are **UNKNOWN**:
   machine/SSH-user PHP URL variable absent; actual PHP launcher references a
   private env file that was NOT read. Next process environment was NOT read.
   Therefore observed public reachability failure and Next502 cannot be falsely
   represented as proof of which upstream the failing authenticated PHP request
   used. Either actualpublictarget or absentdefault could fail; resolve the
   effective nonsecret URL through a separately permitted operator diagnostic.

## Cross-Chat Evidence (Bot Owner, Not Independently Rechecked Here)

AWS old TypeScript/Bun servicePID616 is active127.0.0.1:10001; unauthenticated
capabilities returns401 as expected. Nginx ai.vynxcloud.me443 routes legacy
webchat/memory/capabilities there. Its ACL allows publicAzure4.193.101.70,
1.52.181.89 and loopback, but not AzureTailscale100.118.136.32. This is consistent
with the private403; no key/capability schema mismatch has been proven.
Basjoo support's separate8085health200 does not establish legacyadmin health or
admin capability compatibility. Do not switch legacyadmin to that support URL.

## Bounded Recovery Proposal, Not Applied

First identify effective PHPbridge and Next upstream URL through an operator
nonsecret-only check. If the approved legacyhostname is the public upstream,
retain hostname/path/SNI/certificate/Bearer/oldTSservice and use a narrowly scoped
private name-resolution route to100.116.247.49 from the actualbridge host. Add
ONLY AzureTailscale100.118.136.32 to the appropriate existing Nginx location ACL;
do not open all Tailscale/public networks or disable authentication/TLS. If Next
is using the missinglocalhostdefault instead, it needs an explicitly approved
correct legacyupstream configuration, not an assumption that DNS alone fixes it.

Recheck strictTLS unauthenticated GET gives expected401 rather than403/502 or
timeout, then an approved credential-protected capabilities check verifies
`service=Meow-AI`, integration`vynx_admin_v1`, actionsEnabled=false. That GET does
not require a model call. A real chat/model acceptance is separate, authorized
and budgeted. Preserve existing config as rollback; no restart should be assumed
unnecessary or performed until the exact configuration carrier is established.

No recovery was applied by this diagnosis. P3production resource gate and code
preparation remain separate; existing legacyconnection should be restored on its
own contract rather than enabling unaccepted new read tools.

## Approved Narrow Projection, Later Check

After explicit approval to project ONLY the existing bridge URL and key-presence
booleans, the launcher-relative path was resolved without executing it:
`C:/Sites/VynxCloud-secrets/meow-env.cmd`. Parsed SET statements specify PHP URL
`https://ai.vynxcloud.me/api/web-chat` and key-present=true, with no unresolved
variable substitutions. No key bytes were emitted/stored. This is launcher
configuration evidence, not a claim to have executed config.php or inspected
live process memory. It establishes that the intended legacy PHP route is direct
AWS, so repairing unrelated Next settings is not needed for this narrow path.

Next service metadata: NSSM `MeowAIWeb`, LocalSystem, parentPID1792 and Node2404,
application `C:/Program Files/nodejs/node.exe`, app directory
`C:/Sites/Meow-AI/apps/web`. NSSM environment has no BOT_API_URL/BOT_API_KEY;
only NODE_ENV/PORT/BOT_PORT/BUN_PATH names were observed. Next dotenv files remain
unread, so its effective upstream is still not established. LocalAzure
`MeowAIBot` service is stopped; do not start it to mask a missing default route.
Next public-path middleware exempts `/api/web-chat` and descendants from dashboard
cookie login. Its catchall builds its own Authorization from BOT_API_KEY rather
than forwarding the caller's Authorization. Leave these behaviors untouched.

Proposed Azure repair: after AWS owner confirms exact NginxACL ready and strict
privateTLS capabilities changes403->401, add ONLY
`100.116.247.49 ai.vynxcloud.me` to the Windows hosts file, with private exact-byte
backup, hash/collision guard, no PHP/Next/service restart and no key/config
rewrite. Initial hosts baseline is1160bytes/SHA256
`220f5e5c7e2c04fd4022b1c9dca966c2f3cea48c6ba5bf498fb916fc8d45dfb2`,
not a reparse file and no existing ai.vynxcloud.me entry. Backup parent ACL is
restricted to SYSTEM, Administrators and operating user. This proposal has been
sent to the bot owner; Azure mutation is pending AWS readiness. A no-worker
hosts repair does not claim to satisfy or bypass the separate P3memory gate.

## Approved Repair Completed

AWS owner confirmed narrow two-location ACL applied with backup/test/reload.
Azure private strictTLS preflight then returned401/certificateverify0 in338.7ms,
meeting the repair precondition. The approved Azure repair appended ONLY the
single hosts entry, preserved all original1160bytes and the original DACL,
and backed up exact bytes to:
`C:/Sites/VynxCloud-secrets/legacy-cpanel-tailscale-20261202-142641-2f59ff80/hosts.before`.
Sanitized `result.json` is stored in that same restricted directory.

After hosts SHA256:
`ae6d30b5ca4009f5845b5f45ca59df9ce1663ab82e05fd1436df50ee7a13f873`.
Normal resolution now returns only100.116.247.49; ordinary strictTLS
unauthenticated capabilities401; existing-key in-memory GET capabilities200,
serviceMeow-AI/integrationvynx_admin_v1/actionsEnabledfalse. No key/rawresponse
was printed or persisted. PHP/Node/Caddy/MariaDB process IDs stayed unchanged;
zero Azure service restarts, DB access or model calls.

Finally executed the actual DEPLOYED `vynx_ai_bridge_config()` and
`vynx_ai_check_bridge()` from PHP8.2CLI using only the approved privateenv
two-variable projection. No full env/config/bootstrap execution and no DB/model
request. Both passed; capability helper completed in407ms. This verifies the
actual PHP cURL/CA/envelope/capabilities contract, not merely a .NET probe.

Execution logistics: the first full EncodedCommand was rejected for Windows
command-line length BEFORE execution; switched to SSHstdin with no server script
file. One final verification command had a local nested-heredoc parse error and
was corrected; the successful helper output above is the evidence. Neither
transport error triggered a service restart or a second hosts mutation.

This is restoration of LEGACY admin connectivity only. No user-login/session
browser action or real chat/model message was sent in this repair. P3 real-data
features remain disabled and their resource/acceptance gates are unchanged.
