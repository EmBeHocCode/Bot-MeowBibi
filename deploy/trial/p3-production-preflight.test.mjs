import assert from 'node:assert/strict';
import test from 'node:test';
import {evaluateCapacity, stableCapacity, MIN_AZURE_FREE_KIB} from './p3-production-preflight.mjs';

const aws = {disk_available_bytes: 3 * 1024 ** 3, mem_available_kib: 1024 ** 2};
const azure = {disk_available_bytes: 3 * 1024 ** 3, free_physical_kib: MIN_AZURE_FREE_KIB};

test('valid boundary is capacity only, not rollout approval', () => {
  assert.deepEqual(evaluateCapacity(aws, azure), {passed: true, blockers: []});
  assert.equal(stableCapacity([{passed: true, monotonic_ms: 0}]), false);
});
test('low Azure memory stops without relying on low PHP working set', () => {
  assert.deepEqual(evaluateCapacity(aws, {...azure, free_physical_kib: 113132,
    processes: [{working_set_bytes: 1024}]}), {passed: false, blockers: ['AZURE_RAM_HEADROOM']});
});
test('missing or malformed memory metadata fails closed', () => {
  for (const value of [undefined, null, NaN, Infinity, '300000', -1, 0, 300000.5])
    assert.equal(evaluateCapacity(aws, {...azure, free_physical_kib: value}).passed, false);
});
test('both hosts need disk and memory headroom', () => {
  assert.equal(evaluateCapacity({...aws, disk_available_bytes: 1}, azure).passed, false);
  assert.equal(evaluateCapacity({...aws, mem_available_kib: 1}, azure).passed, false);
  assert.equal(evaluateCapacity(aws, {...azure, disk_available_bytes: 1}).passed, false);
});
test('five-minute samples must all pass at bounded intervals', () => {
  const samples = Array.from({length: 13}, (_, i) => ({passed: true, monotonic_ms: i * 25000}));
  assert.equal(stableCapacity(samples), true);
  assert.equal(stableCapacity(samples.slice(0, 12)), false);
  assert.equal(stableCapacity(samples.map((s, i) => i === 5 ? {...s, passed: false} : s)), false);
  assert.equal(stableCapacity(samples.map((s, i) => i === 5 ? {...s, monotonic_ms: 1} : s)), false);
  assert.equal(stableCapacity(samples.map((s, i) => i === 5 ? {...s, monotonic_ms: Infinity} : s)), false);
  assert.equal(stableCapacity(samples.map((s, i) => ({...s, monotonic_ms: i * 50000}))), false);
});
