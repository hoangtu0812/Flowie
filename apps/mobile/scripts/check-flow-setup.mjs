// Checks src/flow-place.ts with Node's TypeScript stripping (Node 22.18+): on a phone's width every step stands inside the screen and on none other, the
// lines meet their steps, no mark lies on another, and a held step finds what is under it. Then the board itself, with a computer that is played here:
// what is saved after a lost answer is one call, and a proposal waits to be applied.
// VI: Kiểm tra src/flow-place.ts bằng chế độ bỏ kiểu TypeScript của Node (Node 22.18+): ở bề rộng điện thoại, mọi bước nằm trong màn hình và không đè lên nhau,
// VI: dây chạm đúng bước, không dấu nào nằm đè lên dấu khác, và bước đang giữ tìm đúng thứ nằm dưới nó. Rồi
// VI: tới chính bảng vẽ, với một máy tính đóng giả ở đây: lần lưu bị mất câu trả lời vẫn là một lệnh, và đề xuất chờ được áp dụng.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import ts from 'typescript';
import * as rules from '../src/flow-edit.generated.ts';
import { placeBoard, targetAt } from '../src/flow-place.ts';
import * as flowFile from '../src/flow.generated.ts';
import { pointsOf } from '../src/flows.ts';

const { add, onBoard } = rules;
const { sampleFlows } = flowFile;
const flows = () => sampleFlows('en', ['claude', 'codex', 'antigravity']).map(onBoard);
const wide = flows()[0];
// Three side by side, a condition over the top, and a long line past the steps between. VI: Ba bước cạnh nhau, thêm một điều kiện, và một dây dài đi qua các bước nằm giữa.
add(wide, 'test', 'en', { on: 'c1-rc' });
Object.assign(wide.links.find(({ id }) => id === 'g1-c2'), { kind: 'if', text: 'it touches the shop' });
wide.links.push({ id: 'long', a: 'in', b: 'dep', kind: 'ok' });
const near = (one, other) => Math.abs(one - other) < 0.6;
for (const width of [336, 366, 640]) {
   for (const board of [...flows(), wide]) {
      const chart = placeBoard(board, width);
      const boxes = Object.values(chart.box);
      assert.equal(boxes.length, board.steps.length);
      for (const one of boxes) {
         assert.ok(one.x >= 0 && one.x + one.w <= width - 36 && one.w >= 80 && one.y + one.h < chart.height, `inside ${width}`);
         assert.ok(boxes.every((other) => other === one || one.x + one.w <= other.x || other.x + other.w <= one.x || one.y + one.h <= other.y || other.y + other.h <= one.y), 'none on another');
      }
      for (const rope of chart.ropes) {
         const link = board.links.find(({ id }) => id === rope.id);
         const [a, b] = [chart.box[link.a], chart.box[link.b]];
         const [from, to] = [pointsOf(rope.d)[0], pointsOf(rope.d).at(-1)];
         assert.ok(from.x >= a.x && from.x <= a.x + a.w && from.y >= a.y && near(Math.min(Math.abs(from.y - a.y - a.h), Math.abs(from.x - a.x - a.w)), 0), `${rope.id} leaves its step`);
         assert.ok(to.x >= b.x - 3 && to.x <= b.x + b.w + 3 && to.y >= b.y - 3 && to.y <= b.y + b.h, `${rope.id} reaches its step`);
         assert.ok(rope.x >= 0 && rope.x <= width - 22 && rope.y < chart.height);
         assert.ok(chart.ropes.every((other) => other === rope || Math.abs(other.x - rope.x) >= 40 || Math.abs(other.y - rope.y) >= 26), `${rope.id} is covered`);
      }
      assert.deepEqual(chart.ends.map(({ id }) => id), board.steps.some(({ id }) => id === 'dep') ? ['dep'] : ['rc']);
   }
}

const board = flows()[1];
const chart = placeBoard(board, 366);
const [mark, own] = [chart.ropes.find(({ id }) => id === 'rc-dep'), chart.box.rc];
assert.deepEqual(targetAt(board, chart, 'c1', mark.x + 5, mark.y - 5), { on: 'rc-dep' });
assert.equal(targetAt(board, chart, 'rc', mark.x, mark.y), undefined, 'its own line');
assert.deepEqual(targetAt(board, chart, 'c1', own.x + 20, own.y + 20), { by: 'rc' });
assert.equal(targetAt(board, chart, 'rc', own.x + 20, own.y + 20), undefined, 'itself');
const back = chart.ropes.find(({ kind }) => kind === 'fail');
assert.equal(targetAt(board, chart, 'dep', back.x, back.y), undefined, 'a line that goes back');

// As in the app, but the calls end here and a second is over at once. VI: Như trong app, nhưng các lệnh dừng ở đây và một giây trôi qua tức thì.
const loaded = (name, given) => {
   const { outputText } = ts.transpileModule(readFileSync(new URL(`../src/${name}`, import.meta.url), 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } });
   const module = { exports: {} };
   new Function('module', 'exports', 'require', 'setTimeout', outputText)(module, module.exports, (one) => given[one], (run) => setImmediate(run));
   return module.exports;
};
class LostAnswer extends Error {}
const computer = { rev: 4, flows: flows(), calls: [], lose: 0, answer: undefined };
const status = { h: 'online' };
let onces = 0;
const answers = {
   'mobile.flows': () => ({ flows: structuredClone(computer.flows), rev: computer.rev, pm: { agent: 'claude', permission: 'auto' } }),
   'mobile.saveFlows': (_, given, rev, ...more) => {
      assert.deepEqual(more, [], 'a phone sends no PM: the computer keeps its own');
      if (rev !== computer.rev) throw new Error('These flows were just saved elsewhere.');
      Object.assign(computer, { flows: given, rev: rev + 1 });
      return { rev: computer.rev };
   },
   'mobile.buildFlow': () => computer.answer,
};
const done = new Map();
const call = async (hostId, method, ...args) => answers[method](...args);
const callOnce = async (hostId, once, method, ...args) => {
   computer.calls.push([hostId, once, method, args[0]]);
   if (!done.has(once)) done.set(once, answers[method](...args));
   if (computer.lose-- > 0) {
      status.h = 'connecting';
      setImmediate(() => setImmediate(() => (status.h = 'online')));
      throw new LostAnswer('lost');
   }
   return done.get(once);
};
const calls = loaded('flow-calls.ts', { react: {}, './link': { LostAnswer }, './store': { call, callOnce, getState: () => ({ status }), newOnce: () => `once${++onces}` }, './words': { language: () => 'en' } });
const setup = loaded('flow-setup.generated.ts', { './flow.generated.ts': flowFile, './flow-edit.generated.ts': rules, './flow-calls': calls });
const [project, place] = [calls.placeOn('h', 'r'), calls.placeOn('h', 'r::C:/a')];
const now = () => setup.useSetups.getState()[project];

await setup.load(project, place);
assert.deepEqual([now().rev, now().at, setup.isDirty(now())], [4, 0, false]);
setup.goTo(project, 1);
setup.edit(project, (own) => void rules.moveInto(own, 'c1', 'rc-dep'));
assert.ok(setup.isDirty(now()));
await setup.load(project, place);
assert.ok(setup.isDirty(now()), 'what is not saved stays');
computer.lose = 1;
await setup.save(project, place);
assert.deepEqual([now().rev, setup.isDirty(now()), now().problem], [5, false, undefined]);
assert.deepEqual(computer.calls, [['h', 'once1', 'mobile.saveFlows', 'r::C:/a'], ['h', 'once1', 'mobile.saveFlows', 'r::C:/a']], 'sent again as the same call');
setup.undo(project);
assert.ok(setup.isDirty(now()));
computer.rev = 9;
await setup.save(project, place);
assert.match(now().problem.en, /saved elsewhere/);
assert.ok(setup.isDirty(now()), 'a refused save keeps the work');
await setup.load(project, place, true);
assert.equal(setup.isDirty(now()), false);

const next = structuredClone(now().flows[now().at]);
next.steps[0].what = 'Write less code.';
computer.answer = { by: 'claude', flow: next, fresh: false, text: 'So:', list: [], reads: [], notes: [] };
setup.change(project, { agent: 'claude' });
await setup.build(project, place, 'less code');
assert.equal(setup.isDirty(now()), false, 'a proposal changes nothing');
assert.equal(setup.shown(now()).steps[0].what, 'Write less code.');
setup.take(project);
assert.ok(setup.isDirty(now()));

// What was typed stays with its flow, whatever is pressed before the pause is over. VI: Chữ vừa gõ ở lại với quy trình của nó, dù bấm gì trước khi hết quãng chờ.
const typing = loaded('flow-typed.ts', { './flow-setup.generated': setup });
const names = () => now().flows.map(({ name }) => name);
const rename = (name) => typing.typed('name', () => typing.edit(project, (own) => void (own.name = name), 'name'));
await setup.load(project, place, true);
const [, second] = names();
setup.goTo(project, 0);
rename('Typed');
typing.goTo(project, 1);
assert.deepEqual(names().slice(0, 2), ['Typed', second], 'another flow is opened');
typing.goTo(project, 0);
rename('Copied');
typing.edit(project, (own, all) => (all.push({ ...structuredClone(own), name: 'Copy' }), { at: all.length - 1 }));
assert.deepEqual([names()[0], names().at(-1)], ['Copied', 'Copy'], 'it is duplicated');
typing.goTo(project, 0);
rename('Gone');
typing.edit(project, (own, all) => (all.splice(all.indexOf(own), 1), { at: 0 }));
assert.deepEqual([names()[0], names().includes('Gone')], [second, false], 'it is removed');
rename('Later');
await new Promise((resolve) => setTimeout(resolve, 20));
assert.equal(names()[0], 'Later', 'the pause is over');

console.log('ok check-flow-setup');
