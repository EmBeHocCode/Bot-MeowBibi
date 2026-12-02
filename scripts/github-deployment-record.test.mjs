import assert from 'node:assert/strict';
import test from 'node:test';
import {githubClient, initializeEnvironments, recordDeployment, validateRecord} from './github-deployment-record.mjs';

const record = {repository: 'EmBeHocCode/Bot-MeowBibi', environment: 'staging', sha: 'a'.repeat(40),
  releaseId: 'p3-20261202', scope: 'admin-monthly-sales', state: 'success', manifestSha256: 'b'.repeat(64),
  verification: 'SERVER_VERIFIED', evidenceUrl: 'https://github.com/EmBeHocCode/Bot-MeowBibi/actions/runs/123', environmentUrl: ''};

test('rejects unknown refs, hosts, private URLs and unattested successes before API', () => {
  for (const change of [{repository: 'other/repo'}, {sha: 'main'}, {environment: 'demo'}, {verification: 'OBSERVED'},
    {manifestSha256: ''}, {releaseId: ';rm -rf'}, {scope: 'arbitrary'},
    {evidenceUrl: 'https://github.com/other/repo/actions/runs/123'},
    {evidenceUrl: 'https://evil.invalid/log'}, {environmentUrl: 'http://100.116.247.49:8086'},
    {environmentUrl: 'https://ai.vynxcloud.me?token=secret'}])
    assert.throws(() => validateRecord({...record, ...change}));
});
test('production and failure require their own explicit inputs', () => {
  assert.equal(validateRecord({...record, environment: 'production'}).environment, 'production');
  assert.equal(validateRecord({...record, state: 'failure', verification: 'OBSERVED'}).state, 'failure');
  assert.throws(() => validateRecord({...record, state: 'failure'}));
});

test('scoped admin guidance does not claim a full-site release or weaken attestation', () => {
  const guide = {...record, repository: 'EmBeHocCode/vynx', environment: 'production', scope: 'admin-guidance',
    evidenceUrl: 'https://github.com/EmBeHocCode/vynx/actions/runs/123', environmentUrl: 'https://vynxcloud.me/cpanel/meow-ai'};
  assert.equal(validateRecord(guide).scope, 'admin-guidance');
  assert.throws(() => validateRecord({...guide, verification: 'OBSERVED'}));
  assert.throws(() => validateRecord({...guide, environmentUrl: 'http://127.0.0.1:8080'}));
});
test('existing environment protections are never overwritten', async () => {
  const calls = [];
  const api = async (method, endpoint) => {calls.push([method, endpoint]); return {};};
  const result = await initializeEnvironments(api, record.repository);
  assert.equal(result.environments.length, 2);
  assert.ok(calls.every(([method]) => method === 'GET'));
});
test('only missing environments are created, permission errors stop', async () => {
  const calls = [];
  const api = async (method, endpoint) => {
    calls.push([method, endpoint]);
    if (method === 'GET') throw Object.assign(Error('not found'), {status: 404});
    return {};
  };
  await initializeEnvironments(api, record.repository);
  assert.equal(calls.filter(([method]) => method === 'PUT').length, 2);
  await assert.rejects(initializeEnvironments(async () => {throw Object.assign(Error('forbidden'), {status: 403});}, record.repository));
});
function mockApi(existing = [], statuses = []) {
  const calls = [];
  const api = async (method, endpoint, body) => {
    calls.push({method, endpoint, body});
    if (endpoint.includes('/commits/')) return {sha: record.sha};
    if (method === 'GET' && endpoint.includes('/statuses')) return statuses;
    if (method === 'GET') return existing;
    if (endpoint.endsWith('/deployments')) return {id: 12};
    return {};
  };
  return {api, calls};
}
test('new release uses exact SHA, no merge and no implicit deactivation', async () => {
  const {api, calls} = mockApi();
  const result = await recordDeployment(api, record);
  const created = calls.find(c => c.method === 'POST' && c.endpoint.endsWith('/deployments')).body;
  assert.equal(created.ref, record.sha);
  assert.equal(created.auto_merge, false);
  assert.equal(created.production_environment, false);
  assert.equal(created.payload.record_only, true);
  assert.equal(calls.at(-1).body.auto_inactive, false);
  assert.equal(calls.at(-1).body.state, 'success');
  assert.equal(result.serverChanges, false);
});
test('repeat reports reuse the release and do not duplicate identical status', async () => {
  const deployment = {id: 12, sha: record.sha, environment: record.environment, task: 'vps-release-record',
    payload: {release_id: record.releaseId, scope: record.scope, manifest_sha256: record.manifestSha256}};
  const {api, calls} = mockApi([deployment], [{state: 'success', log_url: record.evidenceUrl}]);
  await recordDeployment(api, record);
  assert.ok(calls.every(c => c.method === 'GET'));
});
test('rollback cannot manufacture an earlier successful deployment', async () => {
  const {api, calls} = mockApi();
  await assert.rejects(recordDeployment(api, {...record, state: 'inactive', verification: 'OBSERVED'}));
  assert.ok(calls.every(c => c.method === 'GET'));
});
test('manifest mismatch cannot overwrite historical evidence', async () => {
  const deployment = {id: 12, sha: record.sha, environment: record.environment, task: 'vps-release-record',
    payload: {release_id: record.releaseId, scope: record.scope, manifest_sha256: 'c'.repeat(64)}};
  const {api, calls} = mockApi([deployment]);
  await assert.rejects(recordDeployment(api, record));
  assert.ok(calls.every(c => c.method === 'GET'));
});
test('release IDs cannot silently move to another commit', async () => {
  const deployment = {id: 12, sha: 'c'.repeat(40), environment: record.environment, task: 'vps-release-record',
    payload: {release_id: record.releaseId, scope: record.scope, manifest_sha256: record.manifestSha256}};
  const {api, calls} = mockApi([deployment]);
  await assert.rejects(recordDeployment(api, record));
  assert.ok(calls.every(c => c.method === 'GET'));
});
test('GitHub errors never expose raw response bodies or credentials', async () => {
  const api = githubClient('synthetic-test-credential', async (_url, options) => {
    assert.equal(options.redirect, 'error');
    return {ok: false, status: 403, text: () => 'sensitive body must never be read'};
  });
  await assert.rejects(api('GET', '/repos/' + record.repository), error => error.message === 'GITHUB_HTTP_403');
});
