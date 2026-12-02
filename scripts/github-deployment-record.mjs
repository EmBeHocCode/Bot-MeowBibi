// Records operator-verified VPS releases; never connects to a VPS or deploys code.
import fs from 'node:fs';
import path from 'node:path';
import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';

const REPOSITORIES = new Set(['EmBeHocCode/vynx', 'EmBeHocCode/Bot-MeowBibi']);
const TASK = 'vps-release-record';
const STATES = new Set(['in_progress', 'success', 'failure', 'error', 'inactive']);
const SCOPES = new Set(['full-site', 'support-chat', 'admin-monthly-sales', 'admin-guidance']);

function requireValue(condition, code) {
  if (!condition) throw Error(code);
}

export function validateRecord(input) {
  requireValue(REPOSITORIES.has(input.repository), 'REPOSITORY_NOT_ALLOWED');
  requireValue(['production', 'staging'].includes(input.environment), 'ENVIRONMENT_NOT_ALLOWED');
  requireValue(/^[a-f0-9]{40}$/.test(input.sha || ''), 'EXACT_COMMIT_SHA_REQUIRED');
  requireValue(/^[a-zA-Z0-9][a-zA-Z0-9._-]{0,79}$/.test(input.releaseId || ''), 'INVALID_RELEASE_ID');
  requireValue(SCOPES.has(input.scope), 'SCOPE_NOT_ALLOWED');
  requireValue(STATES.has(input.state), 'STATE_NOT_ALLOWED');
  requireValue(input.verification === (input.state === 'success' ? 'SERVER_VERIFIED' : 'OBSERVED'),
    'OPERATOR_ATTESTATION_REQUIRED');
  requireValue(/^[a-f0-9]{64}$/.test(input.manifestSha256 || ''), 'MANIFEST_SHA256_REQUIRED');
  const evidence = new URL(input.evidenceUrl);
  requireValue(evidence.origin === 'https://github.com' && !evidence.username && !evidence.password
    && !evidence.search && !evidence.hash
    && new RegExp('^/' + input.repository + '/actions/runs/[0-9]+(?:/attempts/[0-9]+)?$').test(evidence.pathname),
    'REPOSITORY_ACTIONS_EVIDENCE_REQUIRED');
  if (input.environmentUrl) {
    const url = new URL(input.environmentUrl);
    const origins = input.repository.endsWith('/vynx') ? ['https://vynxcloud.me'] : ['https://ai.vynxcloud.me'];
    requireValue(origins.includes(url.origin) && !url.username && !url.password && !url.search && !url.hash,
      'PUBLIC_ENVIRONMENT_URL_REQUIRED');
  }
  return {...input, evidenceUrl: evidence.href};
}

export function githubClient(token, request = fetch) {
  requireValue(typeof token === 'string' && token.length > 0, 'GITHUB_AUTH_REQUIRED');
  return async (method, endpoint, body) => {
    requireValue(endpoint.startsWith('/repos/') && !endpoint.includes('..') && !endpoint.includes('://'), 'API_PATH_REJECTED');
    const response = await request('https://api.github.com' + endpoint, {
      method, headers: {'Authorization': 'Bearer ' + token, 'Accept': 'application/vnd.github+json',
        'X-GitHub-Api-Version': '2026-03-10', 'Content-Type': 'application/json', 'User-Agent': 'Vynx-Deployment-Recorder'},
      redirect: 'error', signal: AbortSignal.timeout(20000),
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    // Never echo GitHub error bodies, credential-helper output or request headers.
    if (!response.ok) {
      const error = Error('GITHUB_HTTP_' + response.status);
      error.status = response.status;
      throw error;
    }
    return response.status === 204 ? null : response.json();
  };
}

export async function initializeEnvironments(api, repository) {
  requireValue(REPOSITORIES.has(repository), 'REPOSITORY_NOT_ALLOWED');
  const result = [];
  for (const name of ['production', 'staging']) {
    try {
      await api('GET', '/repos/' + repository + '/environments/' + name);
      result.push({environment: name, existing: true, protectionRulesPreserved: true});
    } catch (error) {
      if (error.status !== 404) throw error;
      await api('PUT', '/repos/' + repository + '/environments/' + name, {});
      result.push({environment: name, created: true});
    }
  }
  return {repository, environments: result, serverChanges: false};
}

export async function inspectRepository(api, repository) {
  requireValue(REPOSITORIES.has(repository), 'REPOSITORY_NOT_ALLOWED');
  const repo = await api('GET', '/repos/' + repository);
  const environments = await api('GET', '/repos/' + repository + '/environments');
  let deploymentHookAudit = 'UNVERIFIED';
  try {
    const hooks = await api('GET', '/repos/' + repository + '/hooks?per_page=100');
    deploymentHookAudit = hooks.some(h => h.active && h.events.some(e => ['*', 'deployment', 'deployment_status'].includes(e)))
      ? 'ACTIVE_LISTENERS_REQUIRE_REVIEW' : hooks.length === 100 ? 'PAGINATION_REQUIRES_REVIEW' : 'NO_ACTIVE_DEPLOYMENT_HOOKS';
  } catch (error) { if (![403, 404].includes(error.status)) throw error; }
  return {repository, defaultBranch: repo.default_branch,
    permissions: {push: repo.permissions?.push === true, admin: repo.permissions?.admin === true},
    environments: environments.environments.map(e => e.name), deploymentHookAudit};
}

export async function recordDeployment(api, raw) {
  const input = validateRecord(raw);
  const prefix = '/repos/' + input.repository;
  const commit = await api('GET', prefix + '/commits/' + input.sha);
  requireValue(commit.sha === input.sha, 'COMMIT_NOT_CONFIRMED');
  let deployment;
  for (let page = 1; page <= 10; page++) {
    const query = new URLSearchParams({environment: input.environment, task: TASK, per_page: '100', page: String(page)});
    const rows = await api('GET', prefix + '/deployments?' + query);
    const matches = rows.filter(d => d.payload?.release_id === input.releaseId && d.payload?.scope === input.scope);
    requireValue(matches.length <= 1 && !(deployment && matches.length), 'DUPLICATE_RELEASE_RECORDS');
    if (matches.length) deployment = matches[0];
    if (rows.length < 100) break;
    requireValue(page < 10, 'DEPLOYMENT_HISTORY_LIMIT');
  }
  if (deployment) {
    requireValue(deployment.sha === input.sha && deployment.environment === input.environment
      && deployment.payload.manifest_sha256 === input.manifestSha256 && deployment.task === TASK, 'RELEASE_RECORD_MISMATCH');
  } else {
    requireValue(input.state !== 'inactive', 'INACTIVE_REQUIRES_EXISTING_DEPLOYMENT');
    deployment = await api('POST', prefix + '/deployments', {
      ref: input.sha, task: TASK, environment: input.environment, auto_merge: false, required_contexts: [],
      transient_environment: input.environment === 'staging', production_environment: input.environment === 'production',
      description: 'Recorded VPS release: ' + input.releaseId + ' (' + input.scope + ')',
      payload: {schema_version: 1, record_only: true, release_id: input.releaseId, scope: input.scope,
        manifest_sha256: input.manifestSha256, verification: 'operator-attested'},
    });
  }
  requireValue(Number.isSafeInteger(deployment.id) && deployment.id > 0, 'DEPLOYMENT_ID_UNAVAILABLE');
  const statuses = await api('GET', prefix + '/deployments/' + deployment.id + '/statuses?per_page=1');
  const description = input.state === 'success' ? 'Operator confirmed server hashes and health checks; recorder does not deploy.'
    : 'Operator observed ' + input.state + '; recorder does not change the server.';
  const status = {state: input.state, log_url: input.evidenceUrl, description, auto_inactive: false};
  if (input.environmentUrl) status.environment_url = input.environmentUrl;
  if (!statuses.length || statuses[0].state !== input.state || statuses[0].log_url !== input.evidenceUrl
      || (statuses[0].environment_url || '') !== (input.environmentUrl || ''))
    await api('POST', prefix + '/deployments/' + deployment.id + '/statuses', status);
  return {repository: input.repository, deploymentId: deployment.id, sha: input.sha,
    environment: input.environment, scope: input.scope, state: input.state, recordOnly: true,
    url: 'https://github.com/' + input.repository + '/deployments', serverChanges: false};
}

function credential(repository) {
  if (process.env.GITHUB_ACTIONS === 'true') return process.env.GITHUB_TOKEN || '';
  const result = spawnSync('git', ['credential', 'fill'], {
    input: 'protocol=https\nhost=github.com\npath=' + repository + '.git\n\n',
    encoding: 'utf8', timeout: 20000, windowsHide: true,
    env: {...process.env, GIT_TERMINAL_PROMPT: '0', GCM_INTERACTIVE: 'Never'},
  });
  requireValue(result.status === 0, 'GITHUB_CREDENTIAL_UNAVAILABLE');
  return result.stdout.split(/\r?\n/).find(line => line.startsWith('password='))?.slice(9) || '';
}

async function main() {
  try {
    const mode = process.argv[2];
    const repository = process.argv[3] || process.env.GITHUB_REPOSITORY;
    requireValue(REPOSITORIES.has(repository), 'REPOSITORY_NOT_ALLOWED');
    requireValue(['inspect', 'init', 'record'].includes(mode), 'MODE_NOT_ALLOWED');
    const input = mode === 'record' ? validateRecord({repository, sha: process.env.RELEASE_SHA,
      environment: process.env.RELEASE_ENVIRONMENT, releaseId: process.env.RELEASE_ID, scope: process.env.RELEASE_SCOPE,
      state: process.env.RELEASE_STATE, evidenceUrl: process.env.EVIDENCE_URL,
      environmentUrl: process.env.ENVIRONMENT_URL || '', manifestSha256: process.env.MANIFEST_SHA256,
      verification: process.env.RELEASE_VERIFICATION}) : null;
    const api = githubClient(credential(repository));
    const result = mode === 'inspect' ? await inspectRepository(api, repository)
      : mode === 'init' ? await initializeEnvironments(api, repository) : await recordDeployment(api, input);
    console.log(JSON.stringify(result));
    if (process.env.GITHUB_STEP_SUMMARY && mode === 'record')
      fs.appendFileSync(process.env.GITHUB_STEP_SUMMARY, '## Deployment record\n\n'
        + '- Environment: ' + result.environment + '\n- Scope: ' + result.scope + '\n- Commit: `' + result.sha
        + '`\n- State: ' + result.state + '\n- Deployment ID: ' + result.deploymentId
        + '\n\nRecord only. Server checks were attested by the operator; this job did not deploy or probe a server.\n');
  } catch (error) {
    const code = /^[A-Z][A-Z0-9_]+$/.test(error.message) ? error.message : 'DEPLOYMENT_RECORD_FAILED';
    console.error(JSON.stringify({ok: false, code, serverChanges: false}));
    process.exitCode = 1;
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) await main();
