// Runs `Landscape` of src/effects.tsx with a clock of its own: after standing still, the line drifts on from where it was.
// VI: Chạy `Landscape` của src/effects.tsx với đồng hồ riêng: sau lúc đứng yên, đường chấm trôi tiếp từ chỗ đang dừng.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import ts from 'typescript';

// Time passes only here; what waits on setInterval is called as it does. VI: Thời gian chỉ trôi ở đây; hàm chờ trong setInterval được gọi theo.
let now = 5000;
const timers = new Set();
const clock = {
   performance: { now: () => now },
   setInterval: (call, every) => {
      const timer = { call, every, at: now + every };
      timers.add(timer);
      return timer;
   },
   clearInterval: (timer) => timers.delete(timer),
};
const pass = (ms) => {
   for (const end = now + ms; now < end; now++) for (const timer of timers) if (timer.at === now) (timer.at += timer.every), timer.call();
};

// As much of React as one component needs: state, and effects that run again when what they watch changes.
// VI: Vừa đủ React cho một component: state, và effect chạy lại khi thứ nó theo dõi đổi.
const slots = [];
let slot = 0;
const hooks = {
   useState(first) {
      const own = (slots[slot++] ??= { value: typeof first === 'function' ? first() : first });
      return [own.value, (next) => (own.value = typeof next === 'function' ? next(own.value) : next)];
   },
   useEffect(run, watched) {
      const own = (slots[slot++] ??= {});
      if (own.watched && watched.every((one, at) => one === own.watched[at])) return;
      own.stop?.();
      own.watched = watched;
      own.stop = run();
   },
};
let moves = true;
const given = {
   react: { memo: (one) => one, ...hooks },
   'react-native': { StyleSheet: {}, Image: 'Image', View: 'View', Animated: {} },
   './motion': { mayMove: () => moves, useMayMove: () => moves },
   './theme-format.generated': {},
};
const real = createRequire(import.meta.url);
const { outputText } = ts.transpileModule(readFileSync(new URL('../src/effects.tsx', import.meta.url), 'utf8'), {
   compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX },
});
const { Landscape } = (() => {
   const module = { exports: {} };
   const names = { module, exports: module.exports, require: (name) => given[name] ?? (name.endsWith('.png') ? name : real(name)), ...clock };
   new Function(...Object.keys(names), outputText)(...Object.values(names));
   return module.exports;
})();

const draw = (live) => {
   slot = 0;
   return Landscape({ live, color: '#000000', ground: '#ffffff' });
};
draw(false).props.onLayout({ nativeEvent: { layout: { width: 360 } } });
const line = (live) => draw(live).props.children[0].map(({ props }) => props.top);
const furthest = (from, to) => Math.max(...from.map((top, at) => Math.abs(top - to[at])));

// One step moves a dot by one row at most, whether it drifted all along or stood still first, for the first time or again.
// VI: Một bước chỉ dời chấm nhiều nhất một hàng, dù trước đó vẫn trôi hay đã đứng yên, lần đầu cũng như các lần sau.
for (const [still, drifts] of [[60_000, 7000], [5000, 7000], [60_000, 140]]) {
   const rest = line(false);
   assert.equal(rest.length, 52);
   pass(still);
   assert.deepEqual(line(false), rest, 'it moved while nothing worked');
   assert.equal(timers.size, 0, 'a timer runs while nothing worked');
   line(true);
   pass(141);
   const first = line(true);
   assert.ok(furthest(rest, first) <= 1, `after ${still / 1000} s of rest the first step moved a dot by ${furthest(rest, first)} rows`);
   pass(drifts);
}
// It does drift, 0.14 s of its line in each step. VI: Nó có trôi thật, mỗi bước là 0,14 giây của đường.
const before = line(true);
pass(7000);
assert.notDeepEqual(line(true), before);
// Asked for less motion, it goes back to where it began. VI: Khi hệ thống yêu cầu giảm chuyển động, nó về chỗ ban đầu.
moves = false;
line(true);
const calm = line(true);
slots.length = 0;
draw(false).props.onLayout({ nativeEvent: { layout: { width: 360 } } });
assert.deepEqual(line(false), calm);
console.log('ok: landscape');
