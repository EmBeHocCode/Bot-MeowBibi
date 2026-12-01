import { createHmac, timingSafeEqual } from 'node:crypto';
import { readFileSync } from 'node:fs';

export const TRIAL_BASE = 'http://100.116.247.49:8085';
export const TRIAL_AGENT = 'agt_bf652d192eb5';
const supportFields = ['integration', 'sessionId', 'actor', 'role', 'responseMode', 'message', 'fast', 'context'];
const contextFields = ['site', 'surface', 'permissions', 'live_data_available', 'conversation'];
const byteLimit = 49152;
const navigation = JSON.parse(readFileSync(new URL('../../../backend/services/vynx_navigation.json', import.meta.url), 'utf8'));
if (navigation.origin !== 'https://vynxcloud.me') throw Error('Unexpected reviewed navigation origin');
const reviewedPaths = new Set(navigation.paths);

class TrialError extends Error {
  constructor(status) { super('Trial bridge unavailable'); this.status = status; }
}
const object = value => value !== null && typeof value === 'object' && !Array.isArray(value);
const exactFields = (value, fields) => object(value) && Object.keys(value).length === fields.length
  && fields.every(field => Object.hasOwn(value, field));
const validText = (value, max) => typeof value === 'string' && value.isWellFormed()
  && value.trim() !== '' && [...value].length <= max && !/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/u.test(value);

export function validateSupportRequest(value) {
  if (!exactFields(value, supportFields)) throw new TrialError(400);
  if (value.integration !== 'vynx_support_v1' || value.actor !== 'customer' || value.role !== 'staff'
    || value.responseMode !== 'chat') throw new TrialError(403);
  if (typeof value.sessionId !== 'string' || !/^vynx-support-[a-f0-9]{64}$/.test(value.sessionId) || !validText(value.message, 4000)
    || typeof value.fast !== 'boolean') throw new TrialError(400);
  const context = value.context;
  if (!exactFields(context, contextFields) || context.site !== 'VynxCloud' || context.surface !== 'public-support'
    || context.live_data_available !== false || !Array.isArray(context.permissions)
    || context.permissions.length !== 1 || context.permissions[0] !== 'public_support_only') throw new TrialError(403);
  if (!Array.isArray(context.conversation) || context.conversation.length > 12
    || context.conversation.some(turn => !exactFields(turn, ['speaker', 'message'])
      || !['customer', 'support'].includes(turn.speaker) || !validText(turn.message, 500))) throw new TrialError(400);
  return value;
}

export function trialIdentity(sessionId, secret) {
  const digest = domain => createHmac('sha256', secret).update(domain + '\0' + sessionId).digest('hex');
  return { sessionId: 'b5_' + digest('session'), visitorId: 'b5_' + digest('visitor') };
}

export function validateCustomerLinks(reply) {
  if (/<\/?[A-Za-z]|\uFFFD|\p{Script=Han}|#source-\d|\[Source \d+\]|\[来源|\b(?:javascript|vbscript|data):/iu.test(reply)
    || /^\s*\[[^\]]+\]:/m.test(reply)) throw new TrialError(502);
  const linkRanges = [];
  for (const match of reply.matchAll(/(!?)\[([^\]]*)\]\s*\(([^)]*)\)/g)) {
    const target = match[3];
    if (match[1] || !match[2].trim() || !target.startsWith('https://vynxcloud.me/')) throw new TrialError(502);
    let url;
    try { url = new URL(target); } catch { throw new TrialError(502); }
    if (url.origin !== 'https://vynxcloud.me' || url.username || url.password
      || !reviewedPaths.has(url.pathname + url.search + url.hash)
      || url.href !== target) throw new TrialError(502);
    linkRanges.push([match.index, match.index + match[0].length]);
  }
  for (const match of reply.matchAll(/(?:https?:\/\/|www\.)[^\s)\]>]+/gi)) {
    if (!linkRanges.some(([start, end]) => match.index >= start && match.index + match[0].length <= end)) throw new TrialError(502);
  }
  return reply;
}

async function boundedText(response, max) {
  if (!response.body) throw new TrialError(502);
  const reader = response.body.getReader();
  const decoder = new TextDecoder('utf-8', { fatal: true });
  let text = '', bytes = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      bytes += value.byteLength;
      if (bytes > max) throw new TrialError(502);
      text += decoder.decode(value, { stream: true });
    }
    return text + decoder.decode();
  } finally { await reader.cancel().catch(() => {}); }
}

export function parseTrialStream(text, expectedSession) {
  const events = [];
  for (const block of text.split(/\r?\n\r?\n/)) {
    const lines = block.split(/\r?\n/);
    const name = lines.find(line => line.startsWith('event:'))?.slice(6).trim();
    const raw = lines.filter(line => line.startsWith('data:')).map(line => line.slice(5).trimStart()).join('\n');
    if (!raw) continue;
    const data = JSON.parse(raw);
    if (!object(data) || name === 'error') throw new TrialError(502);
    events.push({ name, data });
  }
  const completions = events.filter(event => event.name === 'done');
  if (completions.length !== 1 || events.at(-1)?.name !== 'done'
    || events.some(event => !['sources', 'content', 'thinking', 'thinking_done', 'done'].includes(event.name))) throw new TrialError(502);
  const done = completions[0].data;
  if (done.session_id !== expectedSession || done.mode !== 'ai' || done.taken_over === true
    || !Number.isSafeInteger(done.message_id) || done.message_id <= 0) throw new TrialError(502);
  const chunks = events.filter(event => event.name === 'content');
  if (chunks.some(event => typeof event.data.content !== 'string')) throw new TrialError(502);
  const reply = chunks.map(event => event.data.content).join('');
  if (!validText(reply, 12000)) throw new TrialError(502);
  return reply;
}

export function createTrialBridge({ integrationKey, identitySecret, fetchUpstream = fetch,
  maxUpstreamRequests = 0, timeoutMs = 45000, onReserve = () => {}, onOutcome = () => {},
  syntheticResumeIdentities = new Map() }) {
  if (typeof integrationKey !== 'string' || !/^[a-f0-9]{64}$/.test(integrationKey)
    || typeof identitySecret !== 'string' || !/^[a-f0-9]{64}$/.test(identitySecret)) throw new Error('Synthetic trial credentials required');
  if (!Number.isSafeInteger(maxUpstreamRequests) || maxUpstreamRequests < 0 || maxUpstreamRequests > 8) throw new Error('Trial budget must be 0..8');
  const key = Buffer.from('Bearer ' + integrationKey);
  const busy = new Set();
  const stats = { reserved: 0, succeeded: 0, failed: 0 };
  const send = (res, status, body) => {
    if (res.destroyed || res.writableEnded) return;
    res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store',
      'X-Content-Type-Options': 'nosniff' });
    res.end(JSON.stringify(body));
  };
  const handler = async (req, res) => {
    let locked, reservation;
    let upstreamAbort;
    const disconnect = () => { if (!res.writableEnded) upstreamAbort?.abort(); };
    res.on('close', disconnect);
    try {
      const authorization = Buffer.from(req.headers.authorization || '');
      if (authorization.length !== key.length || !timingSafeEqual(authorization, key)) throw new TrialError(401);
      if (req.url === '/api/web-chat/capabilities' && req.method === 'GET') {
        send(res, 200, { success: true, data: { service: 'Meow-AI', implementation: 'basjoo-local-b5-trial',
          integrations: ['vynx_support_v1'], actionsEnabled: false, vynxPrivateMemory: false } });
        return;
      }
      if (req.url !== '/api/web-chat') throw new TrialError(404);
      if (req.method !== 'POST') throw new TrialError(405);
      if (!/^application\/json(?:\s*;|$)/i.test(req.headers['content-type'] || '')) throw new TrialError(415);
      if (Number(req.headers['content-length'] || 0) > byteLimit) throw new TrialError(413);
      const decoder = new TextDecoder('utf-8', { fatal: true });
      let body = '', bytes = 0;
      try {
        for await (const chunk of req) {
          bytes += chunk.length;
          if (bytes > byteLimit) throw new TrialError(413);
          body += decoder.decode(chunk, { stream: true });
        }
        body += decoder.decode();
      } catch (error) { throw error instanceof TrialError ? error : new TrialError(400); }
      let value;
      try { value = validateSupportRequest(JSON.parse(body)); }
      catch (error) { throw error instanceof TrialError ? error : new TrialError(400); }
      // Optional fixture-only resume mapping is supplied by the local evaluator,
      // never by the HTTP caller or model. No production identities are accepted.
      const identity = syntheticResumeIdentities.get(value.sessionId) || trialIdentity(value.sessionId, identitySecret);
      if (!/^b5_[a-f0-9]{64}$/.test(identity.sessionId) || !/^b5_[a-f0-9]{64}$/.test(identity.visitorId)) throw new TrialError(503);
      if (busy.has(identity.sessionId)) throw new TrialError(409);
      if (stats.reserved >= maxUpstreamRequests) throw new TrialError(429);
      busy.add(identity.sessionId);
      locked = identity.sessionId;
      stats.reserved += 1;
      reservation = stats.reserved;
      onReserve({ sequence: reservation, sessionHash: identity.sessionId });
      upstreamAbort = new AbortController();
      const timeout = setTimeout(() => upstreamAbort.abort(), timeoutMs);
      let reply;
      try {
        // Only the new trial conversation is retained upstream. Legacy caller
        // history is validated but never imported as trusted roles/instructions.
        const response = await fetchUpstream(TRIAL_BASE + '/api/v1/chat/stream', {
          method: 'POST', redirect: 'error', headers: { 'Content-Type': 'application/json', Origin: TRIAL_BASE },
          body: JSON.stringify({ agent_id: TRIAL_AGENT, visitor_id: identity.visitorId,
            session_id: identity.sessionId, message: value.message, locale: 'vi-VN',
            params: { max_tokens: 768, temperature: .3 } }), signal: upstreamAbort.signal,
        });
        if (!response.ok || !response.headers.get('content-type')?.includes('text/event-stream')) throw new TrialError(502);
        reply = validateCustomerLinks(parseTrialStream(await boundedText(response, 65536), identity.sessionId));
      } catch (error) { throw new TrialError(upstreamAbort.signal.aborted ? 504 : error.status || 502); }
      finally { clearTimeout(timeout); }
      onOutcome({ sequence: reservation, status: 'success' });
      stats.succeeded += 1;
      send(res, 200, { success: true, data: { sessionId: value.sessionId, role: 'staff', reply } });
    } catch (error) {
      upstreamAbort?.abort();
      if (reservation) {
        stats.failed += 1;
        onOutcome({ sequence: reservation, status: 'failed' });
      }
      send(res, error instanceof TrialError ? error.status : 503, { success: false, error: 'Trial bridge unavailable' });
    } finally {
      if (locked) busy.delete(locked);
      res.off('close', disconnect);
    }
  };
  return { handler, stats };
}
