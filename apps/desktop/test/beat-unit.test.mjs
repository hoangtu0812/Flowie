// Which movements the shared beat takes (src/ai-ui/beat.ts), and when it rests, on a page and a clock of our own. That the real app moves so
// is in motion.test.mjs.
// VI: Nhịp chung nhận những chuyển động nào (src/ai-ui/beat.ts), và khi nào nó nghỉ, trên một trang và đồng hồ giả. Việc app thật chuyển động
// VI: như vậy nằm trong motion.test.mjs.
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, beforeEach, mock, test } from 'node:test';
import { pathToFileURL } from 'node:url';
import { build } from 'esbuild';

let folder, onBeat, on, timers;
let page = [];
const told = [];
const state = { shown: true };
const show = (shown) => {
   const was = { ...state };
   state.shown = shown;
   for (const one of told) one(state, was);
};

class CSSAnimation {
   playState = 'running';
   currentTime = 40;
   pauses = 0;
   constructor(iterations, { ask, still, beat, hidden } = {}) {
      this.effect = {
         getTiming: () => ({ iterations }),
         target: { matches: () => !!ask, closest: (what) => (what === '[data-still]' ? still && {} : beat && { dataset: { beat } }) ?? null, checkVisibility: () => !hidden },
      };
   }
   pause() {
      this.pauses += 1;
      this.playState = 'paused';
   }
}
const begin = (...all) => (page.push(...all), on.animationstart());
const beats = (count) => mock.timers.tick(count * 125);
// Whether the beat still looks at the page. VI: Nhịp có còn xem trang hay không.
const looks = () => {
   const was = timers;
   beats(4);
   return timers - was;
};

before(async () => {
   folder = await mkdtemp(join(tmpdir(), 'flowie-beat-'));
   const outfile = join(folder, 'beat.mjs');
   const store = { name: 'store', setup: (one) => (one.onResolve({ filter: /^\.\/store$/ }, () => ({ path: 'store', namespace: 'own' })), one.onLoad({ filter: /.*/, namespace: 'own' }, () => ({ contents: 'export const useApp = globalThis.useApp' }))) };
   await build({ entryPoints: ['src/ai-ui/beat.ts'], bundle: true, format: 'esm', outfile, plugins: [store], logLevel: 'silent' });
   on = {};
   timers = 0;
   Object.assign(globalThis, {
      CSSAnimation,
      useApp: { getState: () => state, subscribe: (one) => told.push(one) },
      document: { getAnimations: () => ((timers += 1), page) },
      addEventListener: (name, run) => (on[name] = run),
   });
   mock.timers.enable({ apis: ['setInterval'] });
   const beat = await import(pathToFileURL(outfile).href);
   onBeat = beat.onBeat;
   beat.listenToMovement();
});
beforeEach(() => {
   show(true);
   page = [];
   beats(2);
});
after(async () => {
   mock.reset();
   await rm(folder, { recursive: true, force: true });
});

test('an endless movement is held and moved on; one with an end, and the light of a question, go on by themselves', () => {
   const [ring, once, light] = [new CSSAnimation(Infinity), new CSSAnimation(1), new CSSAnimation(Infinity, { ask: true })];
   begin(ring, once, light);
   beats(3);
   assert.equal(ring.pauses, 1);
   assert.equal(ring.currentTime, 40 + 3 * 125, 'it goes on from where it was');
   assert.deepEqual([once, light].map(({ playState, currentTime }) => [playState, currentTime]), [['running', 40], ['running', 40]]);
});

test('a beat that comes late is one step all the same, so no dot of a running mark is passed over', () => {
   const ring = new CSSAnimation(Infinity);
   begin(ring);
   for (const at of [165, 290, 415]) {
      beats(1);
      assert.equal(ring.currentTime, at);
   }
});

test('one that comes later is taken too, one that has gone is left alone', () => {
   const [first, later] = [new CSSAnimation(Infinity), new CSSAnimation(Infinity)];
   begin(first);
   beats(1);
   page = [];
   begin(later);
   first.currentTime = 'gone';
   beats(2);
   assert.equal(first.currentTime, 'gone');
   assert.equal(later.playState, 'paused');
});

test('what is out of sight stands still, and a part of the page can ask for fewer steps', () => {
   const steps = (options) => {
      const one = new CSSAnimation(Infinity, options);
      let count = 0;
      Object.defineProperty(one, 'currentTime', { get: () => 0, set: () => (count += 1) });
      page.push(one);
      return () => count;
   };
   const [every, third, still, hidden] = [{}, { beat: '3' }, { still: true }, { hidden: true }].map(steps);
   on.animationstart();
   beats(12);
   assert.deepEqual([every(), third(), still(), hidden()], [12, 4, 0, 0]);
});

test('fewer steps are no longer ones, so a dashed line is not seen to run backwards', () => {
   const line = new CSSAnimation(Infinity, { beat: '3' });
   begin(line);
   beats(3);
   const was = line.currentTime;
   beats(3);
   assert.equal(line.currentTime - was, 125);
});

test('the beat rests when nothing moves and while the window is put away, and goes on after that', () => {
   assert.equal(looks(), 0, 'nothing on the page');
   begin(new CSSAnimation(1));
   beats(1);
   assert.equal(looks(), 0, 'only something with an end');
   let steps = 0;
   const stop = onBeat(() => (steps += 1));
   assert.equal(looks(), 4);
   show(false);
   beats(1);
   assert.equal(looks(), 0, 'hidden');
   const [meanwhile, seen] = [new CSSAnimation(Infinity), steps];
   begin(meanwhile);
   beats(1);
   assert.equal(meanwhile.playState, 'paused', 'one that begins meanwhile is held');
   assert.equal(looks(), 0);
   assert.equal(steps, seen);
   show(true);
   assert.equal(looks(), 4);
   assert.equal(steps, seen + 4);
   page = [];
   stop();
   beats(1);
   assert.equal(looks(), 0, 'all have gone');
});

test('once a second is every eighth beat', () => {
   let steps = 0;
   const stop = onBeat(() => (steps += 1), 8);
   beats(24);
   assert.equal(steps, 3);
   stop();
});
