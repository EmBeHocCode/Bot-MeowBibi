import assert from 'node:assert/strict';
import test from 'node:test';
import {allowAzureAdminBridge} from './nginx-patch.mjs';

const location = path => `    location = ${path} {
        allow 4.193.101.70;
        allow 127.0.0.1;
        deny all;
        proxy_pass http://127.0.0.1:10001${path};
    }`;
const source = 'server {\n    server_name ai.vynxcloud.me;\n'
  + ['/api/web-chat', '/api/web-chat/capabilities', '/api/vynx-memory'].map(location).join('\n') + '\n}\n';

test('adds exactly two host permissions and preserves memory route', () => {
  const result = allowAzureAdminBridge(source);
  assert.equal((result.match(/allow 100\.118\.136\.32;/g) || []).length, 2);
  assert.ok(result.includes(location('/api/vynx-memory')));
  assert.equal(result.replaceAll('        allow 100.118.136.32;\n', ''), source);
});
test('preserves CRLF bytes except added lines', () => {
  const windows = source.replaceAll('\n', '\r\n');
  const result = allowAzureAdminBridge(windows);
  assert.equal(result.replaceAll('        allow 100.118.136.32;\r\n', ''), windows);
});
test('refuses repeat application', () => {
  assert.throws(() => allowAzureAdminBridge(allowAzureAdminBridge(source)));
});
test('refuses wrong site, missing route or changed upstream', () => {
  for (const text of [source.replace('ai.vynxcloud.me', 'another.example'),
    source.replace(location('/api/web-chat/capabilities'), ''), source.replace('10001/api/web-chat;', '8085/api/web-chat;')])
    assert.throws(() => allowAzureAdminBridge(text));
});
test('refuses missing, duplicate or misordered ACL boundary', () => {
  for (const text of [source.replace('deny all;', ''), source.replace('deny all;', 'deny all;\n        deny all;'),
    source.replace('allow 127.0.0.1;', 'deny all; allow 127.0.0.1;'),
    source.replace('allow 127.0.0.1;', 'allow all; allow 127.0.0.1;')])
    assert.throws(() => allowAzureAdminBridge(text));
});
test('preserves nested security blocks and quoted/commented braces', () => {
  const nested = source.replace('deny all;', 'if ($x = "}") { return 403; } # ignored }\n        deny all;');
  assert.equal(allowAzureAdminBridge(nested).replaceAll('        allow 100.118.136.32;\n', ''), nested);
});
test('preserves inline method deny independently of main address deny', () => {
  const methods = source.replaceAll('deny all;', 'deny all;\n        limit_except GET POST { deny all; }');
  assert.equal(allowAzureAdminBridge(methods).replaceAll('        allow 100.118.136.32;\n', ''), methods);
});
test('refuses malformed or duplicate matching locations', () => {
  assert.throws(() => allowAzureAdminBridge(source.replace('proxy_pass', 'if ($x) { proxy_pass')));
  assert.throws(() => allowAzureAdminBridge(source + location('/api/web-chat')));
});
