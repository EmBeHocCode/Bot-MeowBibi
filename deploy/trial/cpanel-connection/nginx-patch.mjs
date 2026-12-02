// Exact admin bridge routes only; no public exposure or changes to other sites.
import assert from 'node:assert/strict';

const PEER = '100.118.136.32';
const PATHS = ['/api/web-chat', '/api/web-chat/capabilities'];

function closingBrace(text, start) {
  let depth = 1, quote = null, comment = false, escaped = false;
  for (let i = start; i < text.length; i++) {
    const char = text[i];
    if (comment) { if (char === '\n') comment = false; continue; }
    if (escaped) { escaped = false; continue; }
    if (char === '\\') { escaped = true; continue; }
    if (quote) { if (char === quote) quote = null; continue; }
    if (char === '"' || char === "'") { quote = char; continue; }
    if (char === '#') { comment = true; continue; }
    if (char === '{') depth++;
    if (char === '}' && --depth === 0) return i;
  }
  throw Error('Unclosed Nginx block');
}

export function allowAzureAdminBridge(source) {
  assert.equal(typeof source, 'string');
  assert.ok(source.includes('server_name ai.vynxcloud.me;'), 'Wrong Nginx site');
  const newline = source.includes('\r\n') ? '\r\n' : '\n';
  const replacements = [];
  for (const match of source.matchAll(/^[\t ]*location\s*=\s*(\/api\/web-chat(?:\/capabilities)?)\s*\{/gm)) {
      const route = match[1], start = match.index, bodyStart = start + match[0].length;
      const end = closingBrace(source, bodyStart);
      const block = source.slice(start, end + 1), body = source.slice(bodyStart, end);
      assert.ok(PATHS.includes(route));
      assert.ok(!body.includes('allow ' + PEER + ';'), 'Already allowed; review current state');
      assert.equal((body.match(/^[\t ]*deny\s+all\s*;/gm) || []).length, 1, 'Missing deny-all boundary');
      assert.ok(body.includes('proxy_pass http://127.0.0.1:10001' + route + ';'), 'Unexpected upstream');
      assert.ok(!/\ballow\s+(?:all|0\.0\.0\.0\/0|100\.64\.0\.0\/10)\s*;/.test(body), 'Overbroad ACL');
      const anchor = /^([\t ]*)allow 127\.0\.0\.1;/m;
      assert.equal((body.match(/allow 127\.0\.0\.1;/g) || []).length, 1, 'Ambiguous ACL anchor');
      const anchorPosition = body.search(anchor);
      assert.ok(anchorPosition >= 0 && anchorPosition < body.indexOf('deny all;'), 'Allow must precede deny');
      replacements.push({start,end: end + 1,route,text: block.replace(anchor,
        (_line, indent) => indent + 'allow ' + PEER + ';' + newline + indent + 'allow 127.0.0.1;')});
  }
  assert.equal(replacements.length, 2, 'Expected exactly two protected admin routes');
  assert.equal(new Set(replacements.map(r => r.route)).size, 2, 'Duplicate location');
  let result = source;
  for (const replacement of replacements.reverse())
    result = result.slice(0, replacement.start) + replacement.text + result.slice(replacement.end);
  assert.equal(result.split('allow ' + PEER + ';').length - source.split('allow ' + PEER + ';').length, 2);
  assert.equal(result.replaceAll(new RegExp('^[\\t ]*allow 100\\.118\\.136\\.32;\\r?\\n', 'gm'), ''), source,
    'Patch changes more than two allow directives');
  return result;
}
