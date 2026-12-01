import { test } from 'node:test';
import assert from 'node:assert/strict';
import { checkReplyPresentation } from './checks.mjs';

test('a reviewed query-string navigation is not a Vietnamese spelling failure', () => {
  assert.doesNotThrow(() => checkReplyPresentation('Bạn xem [Gói VPS](https://vynxcloud.me/home?tab=vps) để chọn cấu hình nhé.'));
});
test('question marks replacing letters in prose still fail', () => {
  assert.throws(() => checkReplyPresentation('B?n xem gói VPS cho dự án của mình nhé.'));
});
test('the observed fabricated policy slug is still rejected', () => {
  assert.throws(() => checkReplyPresentation('Read [Policy](https://vynxcloud.me/policies/payment-payment-refund).'));
});
test('followup greeting and broken Unicode still fail', () => {
  assert.throws(() => checkReplyPresentation('Chào bạn, mình hướng dẫn tiếp nhé.', true));
  assert.throws(() => checkReplyPresentation('Bạn mở mục Bảo m\uFFFDt nhé.'));
});
