// When a plan's window will be used up, by the pace so far (DTD-2270). VI: Khi nào một cửa sổ của gói sẽ hết, theo đà từ đầu tới nay (DTD-2270).
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { test } from 'node:test';

const require = createRequire(import.meta.url);
const { runsOutAt } = require('../dist/ai/usage-pace.js');
const { antigravityWindows, claudeWindows, codexWindows } = require('../dist/ai/usage.js');

const START = Date.UTC(2026, 11, 29, 8);
const at = (minutes) => START + minutes * 60_000;
// A 5-hour window that began at START. VI: Một cửa sổ 5 giờ bắt đầu lúc START.
const window = (usedPercent, change) => ({ key: 'session', label: '5 hours', usedPercent, minutes: 300, resetsAt: at(300), ...change });

test('it is told only when the window runs out before it resets', () => {
   assert.equal(runsOutAt(window(75), at(150)), at(200), 'half the time, three quarters used');
   assert.equal(runsOutAt(window(50), at(150)), undefined, 'just enough');
   assert.equal(runsOutAt(window(20), at(150)), undefined, 'plenty left');
});

test('nothing is said early in a window, once it is used up, or when something is not known', () => {
   assert.equal(runsOutAt(window(20), at(29)), undefined, 'under a tenth of it has gone');
   assert.equal(runsOutAt(window(20), at(30)), at(150));
   assert.equal(runsOutAt(window(100), at(150)), undefined, 'used up already');
   assert.equal(runsOutAt(window(0), at(150)), undefined);
   assert.equal(runsOutAt(window(90, { resetsAt: undefined }), at(150)), undefined, 'no reset time');
   assert.equal(runsOutAt(window(90, { minutes: undefined }), at(150)), undefined, 'no length');
   assert.equal(runsOutAt(window(90), at(301)), undefined, 'it has reset since');
   assert.equal(runsOutAt(window(90), at(-10)), undefined, 'a clock that is off');
});

test('every agent says how long its windows are', () => {
   const lengths = (windows) => windows.map(({ minutes }) => minutes);
   const claude = { utilization: 1, resets_at: null };
   assert.deepEqual(lengths(claudeWindows({ five_hour: claude, seven_day: claude, limits: [{ kind: 'weekly_scoped', percent: 1, scope: { model: { display_name: 'Opus' } } }] })), [300, 10080, 10080]);
   assert.deepEqual(lengths(codexWindows({ primary: { usedPercent: 1, windowDurationMins: 180 }, secondary: { usedPercent: 1 } })), [180, undefined]);
   assert.deepEqual(lengths(antigravityWindows({ groups: [{ name: 'G', buckets: [{ window: 'weekly', remaining_fraction: 1 }, { window: '5h', remaining_fraction: 1 }, { id: 'x', remaining_fraction: 1 }] }] })), [300, undefined, 10080]);
});
