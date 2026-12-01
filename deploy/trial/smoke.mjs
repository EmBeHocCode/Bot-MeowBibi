import fs from 'node:fs';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';

// Only this isolated trial account and synthetic fixture are used.
const credentials = JSON.parse(fs.readFileSync(new URL('../../.trial-login.local', import.meta.url), 'utf8'));
const base = credentials.url;
const verifyOnly = process.argv.includes('--verify-only');
let token;
const results = [];
async function request(path, { method = 'GET', body, auth = true, status = 200 } = {}) {
  const headers = { Origin: base };
  if (auth && token) headers.Authorization = `Bearer ${token}`;
  if (body && !(body instanceof FormData)) headers['Content-Type'] = 'application/json';
  const response = await fetch(base + path, {
    method, headers, body: body instanceof FormData ? body : body && JSON.stringify(body),
    signal: AbortSignal.timeout(45000),
  });
  assert.equal(response.status, status, `${method} ${path}: HTTP ${response.status}`);
  return response.json();
}
function passed(name) { results.push(name); console.log(`PASS ${name}`); }

try {
  const login = await request('/api/admin/login', {
    method: 'POST', auth: false,
    body: { email: credentials.email, password: credentials.password },
  });
  assert.ok(login.access_token);
  token = login.access_token;
  passed('trial administrator login');
  await request('/api/v1/agents', { auth: false, status: 401 });
  passed('anonymous admin route denied');

  const kbs = await request('/api/v1/knowledge-bases');
  let kb = kbs.knowledge_bases.find(x => x.name === 'Synthetic trial');
  if (verifyOnly) assert.ok(kb, 'Existing synthetic KB required in verify-only mode');
  if (!kb) kb = await request('/api/v1/knowledge-bases', {
    method: 'POST', status: 201,
    body: { name: 'Synthetic trial', embedding_provider: 'local', embedding_model: 'ibm-granite/granite-embedding-97m-multilingual-r2' },
  });
  assert.equal(kb.embedding_dimension, 384);
  passed('local embedding configuration: 384 dimensions');

  const agents = await request('/api/v1/agents');
  let agent = agents.agents.find(x => x.name === 'Trial Demo');
  if (verifyOnly) assert.ok(agent, 'Existing synthetic agent required in verify-only mode');
  if (!agent) agent = await request('/api/v1/agents', {
    method: 'POST', status: 201,
    body: { name: 'Trial Demo', description: 'Synthetic smoke test only; no real model or production data.' },
  });
  assert.notEqual(agent.api_key_set, true, 'Trial agent has model credentials; refusing a potentially paid smoke test');
  if (verifyOnly) {
    assert.equal(agent.kb_id, kb.id);
    assert.equal(agent.fallback_mode, 'keyword');
  } else {
    await request(`/api/v1/agents/${agent.id}/knowledge-base`, { method: 'PUT', body: { kb_id: kb.id } });
    await request(`/api/v1/agent?agent_id=${agent.id}`, { method: 'PUT', body: {
    fallback_mode: 'keyword', enable_auto_fetch: false,
    allowed_widget_origins: [base],
    widget_title: 'Basjoo Trial', welcome_message: 'Hello! This is a synthetic FAQ trial. No AI model is connected yet.',
    restricted_reply: 'This trial has no model API key yet. Please ask about the synthetic trial code.',
    system_prompt: 'Be concise and polite. This is a synthetic test, not Vynx production. Never invent a price, payment or server status.',
    ai_disclosure: 'Trial mode: scripted FAQ replies. No live model API configured.',
    } });
  }
  passed(verifyOnly ? 'existing agent binding and keyword-only mode preserved' : 'isolated agent binding and explicit keyword-only test mode');

  const qaPath = `/api/v1/knowledge-bases/${kb.id}/qa-items`;
  const qa = await request(qaPath);
  if (!(qa.items || []).some(x => x.question === 'What is the synthetic trial code?')) {
    assert.ok(!verifyOnly, 'Existing synthetic FAQ required in verify-only mode');
    await request(qaPath, { method: 'POST', status: 201, body: {
      question: 'What is the synthetic trial code?',
      answer: 'The synthetic trial code is BASJOO-DEMO-7319. This is test data, not a Vynx product.',
      keywords: ['synthetic trial code'],
    } });
  }
  const filesPath = `/api/v1/knowledge-bases/${kb.id}/files:list`;
  let files = await request(filesPath);
  if (!files.files.some(x => x.filename === 'synthetic-trial.txt')) {
    assert.ok(!verifyOnly, 'Existing synthetic file required in verify-only mode');
    const form = new FormData();
    form.append('files', new Blob(['Synthetic Basjoo acceptance document. The trial reference is BASJOO-DEMO-7319. This document contains only test data. No product prices, customer accounts, or production systems are described.'], { type: 'text/plain' }), 'synthetic-trial.txt');
    const upload = await request(`/api/v1/knowledge-bases/${kb.id}/files:upload`, { method: 'POST', body: form });
    assert.equal(upload.uploaded, 1);
    assert.equal(upload.failed, 0);
  }
  for (let attempt = 0; attempt < 24; attempt++) {
    files = await request(filesPath);
    const doc = files.files.find(x => x.filename === 'synthetic-trial.txt');
    if (doc?.status === 'success' || doc?.status === 'indexed' || doc?.processing_stage === 'done') break;
    assert.notEqual(doc?.status, 'failed', 'synthetic document processing failed');
    await new Promise(resolve => setTimeout(resolve, 5000));
  }
  const doc = files.files.find(x => x.filename === 'synthetic-trial.txt');
  assert.ok(doc?.status === 'success' || doc?.status === 'indexed' || doc?.processing_stage === 'done', 'synthetic document not indexed in 120s');
  passed(verifyOnly ? 'existing synthetic TXT index preserved' : 'synthetic TXT upload and local embedding/index pipeline');

  const context = await request('/api/v1/contexts', { method: 'POST', body: {
    agent_id: agent.id, query: 'What is the trial reference?', top_k: 3,
  } });
  assert.ok(context.contexts.some(x => x.filename === 'synthetic-trial.txt' && x.score > 0), 'synthetic file missing from vector retrieval');
  passed('Qdrant semantic retrieval returns the uploaded synthetic file');

  const visitor = `trial-${randomUUID()}`;
  const chat = await request('/api/v1/chat', { auth: false, method: 'POST', body: { agent_id: agent.id, visitor_id: visitor, message: 'What is the synthetic trial code?' } });
  assert.equal(chat.mode, 'scripted');
  assert.ok(chat.reply.includes('BASJOO-DEMO-7319'));
  passed('public FAQ chat returns truthful scripted marker');
  await request(`/api/v1/chat/messages?session_id=${encodeURIComponent(chat.session_id)}&visitor_id=foreign-visitor`, { auth: false, status: 404 });
  passed('foreign visitor cannot read synthetic transcript');
  const history = await request(`/api/v1/chat/messages?session_id=${encodeURIComponent(chat.session_id)}&visitor_id=${visitor}`, { auth: false });
  assert.ok(history.length >= 2);
  passed('owner can restore synthetic transcript');

  const sse = await fetch(base + '/api/v1/chat/stream', { method: 'POST', headers: { 'Content-Type': 'application/json', Origin: base }, body: JSON.stringify({ agent_id: agent.id, visitor_id: visitor, session_id: chat.session_id, message: 'What is the synthetic trial code?' }), signal: AbortSignal.timeout(45000) });
  assert.equal(sse.status, 200);
  const stream = await sse.text();
  assert.ok(stream.includes('BASJOO-DEMO-7319'));
  assert.ok(stream.includes('scripted'));
  passed('multi-turn SSE scripted reply');
  const report = { at: new Date().toISOString(), url: base, agentId: agent.id, kbId: kb.id, checks: results, realModelCalls: 0 };
  fs.writeFileSync(new URL('./smoke-result.json', import.meta.url), JSON.stringify(report, null, 2));
  console.log(`Completed ${results.length} checks; no paid model calls.`);
} catch (error) {
  console.error(`FAIL after ${results.length} checks: ${error.message}`);
  process.exitCode = 1;
}
