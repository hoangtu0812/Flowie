// Where the steps of a flow stand and how its lines run (DTD-2281), for the flows Flowie brings and for one of another shape.
// VI: Chỗ đứng của các bước và đường đi của dây (DTD-2281), cho các quy trình có sẵn và cho một quy trình có hình khác.
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { after, before, test } from 'node:test';
import { build } from 'esbuild';

let folder, layOut, sampleFlows;
before(async () => {
   folder = await mkdtemp(join(tmpdir(), 'flowie-flow-layout-'));
   const load = async (path, name) => {
      const file = join(folder, `${name}.mjs`);
      await build({ entryPoints: [path], bundle: true, format: 'esm', outfile: file, logLevel: 'silent' });
      return import(pathToFileURL(file).href);
   };
   ({ layOut } = await load('src/ai-ui/flow-layout.ts', 'layout'));
   ({ sampleFlows } = await load('src/ai/flow.ts', 'flow'));
});
after(() => rm(folder, { recursive: true, force: true }));

const shape = ({ steps, links }, states = {}, marks = {}) => ({ steps: steps.map((step) => ({ ...step, state: states[step.id] ?? 'idle' })), links: links.map((link) => ({ ...link, ...marks[link.id] })) });
const apart = (box, width) => {
   const all = Object.values(box);
   for (const one of all) assert.ok(one.x >= 0 && one.x + one.w <= width + 0.01);
   all.forEach((one, index) => all.slice(index + 1).forEach((other) => assert.ok(one.x + one.w <= other.x + 0.01 || other.x + other.w <= one.x + 0.01 || one.y + one.h <= other.y + 0.01 || other.y + other.h <= one.y + 0.01, 'two steps lie over each other')));
};

test('steps stand side by side from 860 px on and one under the other below it, and never overlap', () => {
   for (const flow of sampleFlows('en', ['claude'])) {
      for (const width of [320, 600, 859, 860, 1100, 1500]) {
         const { box, flat, width: room, height } = layOut(shape(flow), width);
         assert.equal(flat, width >= 860);
         apart(box, room);
         for (const { y, h } of Object.values(box)) assert.ok(y >= 0 && y + h <= height);
      }
   }
});

test('a line moves into the step at work, is dashed past one left out, and the line back shows its round', () => {
   const [full] = sampleFlows('en', ['claude']);
   const look = (states, marks) => Object.fromEntries(layOut(shape(full, states, marks), 1200).lines.map((one) => [one.id, one.look]));
   const coding = look({ in: 'done', ba: 'done', g1: 'done', c1: 'run', c2: 'skip' });
   assert.deepEqual([coding['ba-g1'], coding['g1-c1'], coding['g1-c2'], coding['c1-rc'], coding['c2-rc']], ['done', 'live', 'off', '', 'off']);
   const back = { 'rs-c2': { active: true, to: 'c1', round: 2, rounds: 3 } };
   assert.equal(look({ g1: 'done', c1: 'run', c2: 'skip' }, back)['g1-c1'], 'done');
   const [only, ...more] = layOut(shape(full, {}, back), 1200).backs;
   assert.deepEqual([only.id, only.active, only.round, more.length], ['rs-c2', true, 2, 0]);
   assert.equal(layOut(shape(full), 1200).backs[0].id, 'rc-c1');
});

test('in a flow of another shape a line over several steps goes round them, and two lines back stand apart', () => {
   const line = (a, b, kind = 'ok') => ({ id: `${a}-${b}`, a, b, kind, ...(kind === 'fail' && { rounds: 2 }) });
   const flow = { steps: ['a', 'b', 'c', 'd', 'e'].map((id) => ({ id, kind: 'own' })), links: [line('a', 'b'), line('b', 'c'), line('c', 'd'), line('d', 'e'), line('a', 'e'), line('c', 'b', 'fail'), line('d', 'a', 'fail')] };
   for (const width of [400, 1000]) {
      const { box, lines, backs, height } = layOut(shape(flow), width);
      apart(box, Math.max(width, 0));
      const [, lane] = (width === 1000 ? /C\S+ \S+ \S+ \S+ \S+ (\S+)H/ : /Q(\S+) /).exec(lines.find(({ id }) => id === 'a-e').d);
      if (width === 1000) assert.ok(Object.values(box).every(({ y, h }) => y + h < Number(lane)) && Number(lane) < height);
      else assert.ok(Object.values(box).every(({ x }) => x > Number(lane)));
      assert.equal(backs.length, 2);
      if (width === 1000) assert.notEqual(backs[0].y, backs[1].y);
   }
});
