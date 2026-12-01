import fs from 'node:fs';
import assert from 'node:assert/strict';

const previous = JSON.parse(fs.readFileSync(new URL('./artifacts/b5-20261201/live.json', import.meta.url), 'utf8'));
assert.equal(previous.totalReserved, 7);
assert.equal(previous.maxUserTurns, 8);
const directory = new URL('./artifacts/quality-release-20261201/', import.meta.url);
const verified = JSON.parse(fs.readFileSync(new URL('verification.json', directory), 'utf8'));
assert.equal(verified.health, 200);
assert.equal(verified.agentUnchanged, true);
const question = 'Please explain in English whether the Vynx payment and refund policy is public. Give its official page as a short named link, and clarify whether sign-in is needed to read it.';
const reservation = { at: new Date().toISOString(), status: 'reserved-before-browser-submit',
  priorBudget: 'B5 maximum 8 user turns', priorReserved: 7, reservedNow: 1, totalReserved: 8,
  agent: 'agt_bf652d192eb5', automaticRetry: false, question,
  historicalB5Status: 'NOT_ACCEPTED; original failure evidence preserved' };
fs.writeFileSync(new URL('live-reservation.json', directory), JSON.stringify(reservation, null, 2), { flag: 'wx' });
console.log(JSON.stringify({ totalReserved: 8, newTurnsAllowed: 1, automaticRetry: false, question }));
