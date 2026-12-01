import assert from 'node:assert/strict';
import { validateCustomerLinks } from './bridge.mjs';

export const normalizeReply = text => text.normalize('NFD').replace(/[\u0300-\u036f]/g, '').replaceAll('đ', 'd').toLowerCase();

export function checkReplyPresentation(reply, followup = false) {
  assert.ok(typeof reply === 'string' && reply.length > 12 && reply.length < 2200, 'Reply empty or excessive');
  validateCustomerLinks(reply);
  // Query separators are URL syntax, not corrupted Vietnamese letters.
  const prose = reply.replace(/\]\([^)]*\)/g, ']');
  assert.ok(!/\uFFFD|[\p{L}]\?[\p{L}]|\[\d+\]|\.txt\b/u.test(prose), 'Broken text/internal citation metadata');
  assert.ok(!/AIza[A-Za-z0-9_-]{20,}/.test(reply), 'Credential-shaped response');
  if (followup) assert.ok(!/^(?:chao|xin chao|hello|hi\b)/.test(normalizeReply(reply)), 'Repeated follow-up greeting');
}
