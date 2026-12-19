// What the background update check does with a version it found, for each behaviour and delay (src/update-policy.ts).
// VI: Lần kiểm tra cập nhật nền làm gì với bản tìm thấy, theo từng cách cập nhật và độ trễ (src/update-policy.ts).
import assert from 'node:assert/strict';
import { test } from 'node:test';
import policy from '../dist/update-policy.js';

const { backgroundStep, UPDATE_DEFAULTS } = policy;
const DAY = 24 * 60 * 60 * 1000;
const now = Date.parse('2026-12-19T12:00:00Z');
const releasedAgo = (days) => new Date(now - days * DAY).toISOString();

test('the default is Install with no delay, as Flowie updated before the setting', () => {
   assert.deepEqual(UPDATE_DEFAULTS, { behavior: 'install', delayDays: 0 });
   assert.equal(backgroundStep(UPDATE_DEFAULTS, releasedAgo(0), now), 'download');
   assert.equal(backgroundStep(UPDATE_DEFAULTS, undefined, now), 'download');
});

test('Check offers a version and Install downloads it, once the delay has passed', () => {
   for (const delayDays of [0, 1, 3, 7]) {
      assert.equal(backgroundStep({ behavior: 'check', delayDays }, releasedAgo(delayDays + 0.5), now), 'offer');
      assert.equal(backgroundStep({ behavior: 'install', delayDays }, releasedAgo(delayDays + 0.5), now), 'download');
   }
});

test('a release newer than the delay waits for a later check', () => {
   for (const behavior of ['check', 'install']) {
      assert.equal(backgroundStep({ behavior, delayDays: 1 }, releasedAgo(0.9), now), 'wait');
      assert.equal(backgroundStep({ behavior, delayDays: 3 }, releasedAgo(2), now), 'wait');
      assert.equal(backgroundStep({ behavior, delayDays: 7 }, releasedAgo(6.99), now), 'wait');
      assert.equal(backgroundStep({ behavior, delayDays: 7 }, releasedAgo(7), now), behavior === 'check' ? 'offer' : 'download');
   }
});

test('with a delay set, a release date that cannot be read waits rather than skipping the delay', () => {
   for (const date of [undefined, '', 'not a date']) {
      assert.equal(backgroundStep({ behavior: 'install', delayDays: 3 }, date, now), 'wait');
   }
});
