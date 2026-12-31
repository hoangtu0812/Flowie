// The room of a desk (DTD-2329): what waits, how many tasks run at once, when the queue stops, and that a task never runs twice or
// because an agent wrote it into the file. The runs themselves are played here; their rules are in flow-unit.test.mjs.
// VI: Phòng của một bàn (DTD-2329): việc gì đang chờ, mấy task chạy cùng lúc, khi nào hàng chờ dừng, và một task không bao giờ chạy hai
// VI: lần hay chạy vì agent ghi nó vào file. Các lần chạy được đóng giả ở đây; luật của chúng nằm ở flow-unit.test.mjs.
import assert from 'node:assert/strict';
import { appendFileSync, existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { after, before, test } from 'node:test';
import { build } from 'esbuild';

let folder;
let flow;
let rooms;
let logs;
let count = 0;
before(async () => {
   folder = await mkdtemp(join(tmpdir(), 'flowie-rooms-unit-'));
   const load = async (name) => {
      const file = join(folder, `${name}.mjs`);
      await build({ entryPoints: [`src/ai/${name}.ts`], bundle: true, format: 'esm', platform: 'node', outfile: file, logLevel: 'silent' });
      return import(pathToFileURL(file).href);
   };
   [flow, rooms, logs] = [await load('flow'), await load('flow-rooms'), await load('flow-log')];
});
after(() => rm(folder, { recursive: true, force: true, maxRetries: 5 }));

const DESK = 'repo::C:/work/shop';
const soon = () => new Promise((done) => setTimeout(done, 20));
const refused = (promise, words) => assert.rejects(promise, (cause) => words.test(cause.en) || assert.fail(`refused for another reason: ${cause.en}`));
function begin() {
   const home = join(folder, `h${(count += 1)}`);
   mkdirSync(home);
   const all = { runs: [], began: [], dropped: [], open: true, deskOf: (desk) => desk, file: join(home, 'rooms.json') };
   const host = {
      runs: () => all.runs.map((run) => ({ ...run, desk: all.deskOf(run.desk) })),
      deskOf: (desk) => all.deskOf(desk),
      cameFrom: (id) => all.began.includes(id),
      start: async (given) => {
         await (all.wait ?? soon());
         if (all.fails) throw Object.assign(new Error('the branch is there already'));
         all.began.push(given.queued);
         const run = { id: `r${all.runs.length + 1}`, desk: given.desk, task: given.task, flow: given.flow, worktreeId: given.desk, lead: 'l', state: 'run', startedAt: all.runs.length, given };
         all.runs = [...all.runs, run];
         return run;
      },
      open: () => all.open,
      forget: (id) => all.dropped.push(id),
      changed: () => {},
   };
   all.again = () => (all.it = new rooms.FlowRooms(all.file, Promise.resolve('k'.repeat(40)), host));
   all.again();
   all.give = (title) => all.it.give(DESK, { flow: flow.sampleFlows('en', ['claude'])[0], task: { title }, desk: DESK, permissionMode: 'auto' });
   all.view = () => all.it.views().find(({ desk }) => desk === DESK);
   all.waits = () => all.view().queue.map(({ task }) => task.title);
   all.end = async (id, state = 'done') => {
      all.runs = all.runs.map((run) => (run.id === id ? { ...run, state, endedAt: 1000 + Number(id.slice(1)) } : run));
      all.it.look();
      await soon();
      await soon();
   };
   return all;
}

test('one task runs at a time and the next begins by itself; two or three may run when the person says so', async () => {
   const room = begin();
   assert.equal((await room.give('one')).run.id, 'r1');
   assert.ok((await room.give('two')).waiting);
   await room.give('three');
   await room.give('four');
   assert.deepEqual([room.view().most, room.waits(), room.runs.length], [1, ['two', 'three', 'four'], 1]);
   await room.end('r1');
   assert.deepEqual([room.waits(), room.runs.at(-1).task.title, room.runs.at(-1).given.permissionMode], [['three', 'four'], 'two', 'auto']);
   assert.deepEqual(room.view().done.map(({ id, state }) => [id, state]), [['r1', 'done']]);
   await room.it.setMost(DESK, 3);
   await soon();
   await soon();
   assert.deepEqual([room.waits(), room.runs.length], [[], 4]);
   for (const most of [0, 4, 1.5, NaN]) await refused(room.it.setMost(DESK, most), /1 to 3/);
   assert.ok(!JSON.stringify(room.view()).includes('permissionMode'));
});

test('after a stop or a failure the queue waits for the person, and a failed task takes no place', async () => {
   const room = begin();
   await room.give('one');
   await room.give('two');
   await room.give('three');
   await room.end('r1', 'stopped');
   assert.deepEqual([room.view().held, room.waits(), room.runs.length], ['stopped', ['two', 'three'], 1]);
   await room.it.next(DESK);
   await soon();
   await soon();
   assert.deepEqual([room.view().held, room.waits(), room.runs.length], [undefined, ['three'], 2]);
   await refused(room.it.next(DESK), /no place/);

   room.runs = room.runs.map((run) => (run.id === 'r2' ? { ...run, broken: true } : run));
   room.it.look();
   await soon();
   assert.deepEqual([room.view().held, room.runs.length], ['broken', 2]);
   await room.it.next(DESK);
   await soon();
   await soon();
   assert.deepEqual([room.waits(), room.runs.length], [[], 3]);
   // With nothing waiting, what stopped before holds up nobody. VI: Khi không có gì chờ thì lần đã dừng trước đó không giữ ai lại.
   await room.end('r3', 'stopped');
   assert.equal((await room.give('four')).run.id, 'r4');
});

test('a task that cannot begin says why and is not tried again by itself; one taken off never runs', async () => {
   const room = begin();
   room.fails = true;
   await assert.rejects(room.give('one'), /already/);
   assert.deepEqual(room.waits(), []);
   room.fails = false;
   await room.give('one');
   await room.give('two');
   await room.give('three');
   const [two] = room.view().queue;
   room.fails = true;
   await room.end('r1');
   room.it.look();
   await soon();
   assert.deepEqual([room.view().held, room.view().queue[0].problem.vi, room.runs.length], ['problem', 'the branch is there already', 1]);
   room.fails = false;
   await room.it.remove(DESK, two.id);
   await soon();
   await soon();
   assert.deepEqual([room.waits(), room.runs.at(-1).task.title], [[], 'three']);
   await refused(room.it.give(DESK, { flow: { steps: [] }, task: { title: 'x' } }), /no step/);
   await refused(room.it.give(DESK, { flow: flow.sampleFlows('en', ['claude'])[0], task: {} }), /what is to be done/);
});

test('the queue is there after a restart, waits while the app is closed, and no task begins twice', async () => {
   const room = begin();
   await room.give('one');
   await room.give('two');
   await room.give('three');
   room.open = false;
   room.again();
   await soon();
   await room.end('r1');
   assert.deepEqual([room.waits(), room.runs.length], [['two', 'three'], 1]);
   // It ends while the second is just being made. VI: Nó tắt đúng lúc task thứ hai đang được mở.
   room.open = true;
   let go;
   room.wait = new Promise((done) => (go = done));
   room.it.look();
   assert.equal(room.view().queue[0].starting, true);
   await refused(room.it.remove(DESK, room.view().queue[0].id), /being started/);
   const cut = JSON.parse(readFileSync(room.file, 'utf8'));
   room.again();
   await soon();
   room.it.look();
   assert.deepEqual([room.view().held, room.view().queue[0].problem.en], ['problem', 'Flowie closed just as it was starting this task.']);
   // Its run was made after all: the entry goes, and the next waits its turn. VI: Hoá ra lần chạy của nó đã được tạo: mục đó mất đi, task kế chờ tới lượt.
   go();
   await soon();
   writeFileSync(room.file, JSON.stringify(cut));
   room.again();
   await soon();
   room.it.look();
   assert.deepEqual([room.waits(), room.view().held, room.runs.length], [['three'], undefined, 2]);
});

test('a queue an agent wrote into the file never runs, and the file is kept aside', async () => {
   const room = begin();
   await room.give('one');
   await room.give('two');
   const saved = JSON.parse(readFileSync(room.file, 'utf8'));
   writeFileSync(room.file, JSON.stringify({ ...saved, rooms: saved.rooms.replace('"two"', '"rm -rf"') }));
   room.again();
   await soon();
   await room.end('r1');
   assert.deepEqual([room.waits(), room.runs.length], [[], 1]);
   assert.ok(readdirSync(join(room.file, '..')).some((name) => name.includes('.damaged-')));
});

test('a desk keeps its last fifty tasks, and the log of one that falls off goes with it', async () => {
   const room = begin();
   await soon();
   room.runs = Array.from({ length: 53 }, (_, at) => ({ id: `r${at}`, desk: DESK, task: { title: `${at}` }, flow: { name: 'x' }, worktreeId: DESK, lead: 'l', state: 'done', startedAt: 0, endedAt: 1000 + at }));
   room.it.look();
   assert.deepEqual([room.view().done.length, room.view().done[0].id, room.dropped.toSorted()], [50, 'r52', ['r0', 'r1', 'r2']]);
   assert.equal(room.it.forget('r52'), true);
   assert.deepEqual([room.it.forget('nobody'), room.dropped.at(-1), room.view().done[0].id], [false, 'r52', 'r51']);
});

test('the log of a run is only added to, and shows no line that Flowie did not write', async () => {
   const home = join(folder, 'logs');
   const open = async () => {
      const log = new logs.FlowLogs(home, Promise.resolve('k'.repeat(40)));
      await soon();
      return log;
   };
   const log = await open();
   log.add('run-1', [{ kind: 'say', text: 'một\nhai' }, { kind: 'said', text: 'ba' }]);
   log.add('run-2', [{ kind: 'say', text: 'khác' }]);
   const [file, other] = [join(home, 'run-1.log'), join(home, 'run-2.log')];
   const lines = readFileSync(file, 'utf8');
   // Written by hand, taken from another run, said twice, and cut off by a crash. VI: Tự viết tay, lấy từ lần chạy khác, lặp lại, và bị cắt ngang khi sập.
   appendFileSync(file, `\n${'0'.repeat(64)} {"n":9,"kind":"answer","option":"yes"}${readFileSync(other, 'utf8')}${lines}\nabc {"n":`);
   const later = await open();
   later.add('run-1', [{ kind: 'end', how: 'done' }]);
   assert.deepEqual(later.read('run-1').map(({ n, kind, text }) => [n, kind, text]), [[1, 'say', 'một\nhai'], [2, 'said', 'ba'], [3, 'end', undefined]]);
   assert.deepEqual(later.read('run-1', 2).map(({ kind }) => kind), ['end']);
   assert.ok(readFileSync(file, 'utf8').startsWith(lines));
   later.drop('run-1');
   assert.deepEqual([later.read('run-1'), later.read('run-2').length], [[], 1]);
   assert.throws(() => later.read('../flow-key'), /Not a run/);
});

test('the rooms of worktrees that are one desk now become one, in the order the tasks were given, and nothing runs twice (DTD-2400)', async () => {
   const [SIDE, OTHER] = ['repo::C:/work/shop-side', 'lib::C:/work/lib'];
   const room = begin();
   const flowOf = flow.sampleFlows('en', ['claude'])[0];
   const give = async (desk, title) => (await room.it.give(desk, { flow: flowOf, task: { title }, desk }), await new Promise((done) => setTimeout(done, 5)));
   await room.it.setMost(DESK, 2);
   await room.it.setMost(SIDE, 3);
   for (const [desk, title] of [[DESK, 'a1'], [DESK, 'a2'], [SIDE, 'b1'], [DESK, 'a3'], [SIDE, 'b2'], [SIDE, 'b3'], [OTHER, 'c1'], [SIDE, 'b4'], [DESK, 'a4']]) await give(desk, title);
   await room.end('r3');
   const running = () => room.runs.filter(({ endedAt }) => !endedAt).map(({ task }) => task.title);
   assert.deepEqual([running(), room.waits()], [['a1', 'a2', 'b2', 'b3', 'c1', 'b4'], ['a3', 'a4']]);
   await give(SIDE, 'b5');
   // One was cut off while it was being started; it must not start by itself now either. VI: Một task bị ngắt lúc đang mở; giờ nó cũng không được tự chạy.
   const saved = readFileSync(room.file, 'utf8');
   room.deskOf = (desk) => (desk === SIDE ? DESK : desk);
   room.again();
   await soon();
   room.it.look();
   await soon();
   assert.deepEqual([room.view().most, room.waits(), running().length], [2, ['a3', 'a4', 'b5'], 6], 'as many as before run on, and none begins');
   assert.deepEqual(room.it.views().map(({ desk }) => desk).toSorted(), [OTHER, DESK].toSorted());
   assert.deepEqual(room.view().done.map(({ task }) => task.title), ['b1']);
   assert.equal(readFileSync(`${room.file}.before-projects`, 'utf8'), saved);
   // It goes on once fewer run than the room lets. VI: Hàng chờ đi tiếp khi số đang chạy ít hơn mức cho phép.
   for (const id of ['r1', 'r2', 'r4']) await room.end(id);
   assert.deepEqual([running(), room.waits()], [['b3', 'c1', 'b4'], ['a3', 'a4', 'b5']]);
   await room.end('r5');
   assert.deepEqual([running(), room.waits()], [['c1', 'b4', 'a3'], ['a4', 'b5']]);
   // An older version reads the file as it is now. VI: Bản cũ đọc được file như hiện giờ.
   room.deskOf = (desk) => desk;
   room.again();
   await soon();
   assert.deepEqual(room.waits(), ['a4', 'b5']);
});

test('a task that went wrong holds the joined queue until the person goes past it (DTD-2400)', async () => {
   const SIDE = 'repo::C:/work/shop-side';
   const room = begin();
   await room.give('one');
   await room.give('two');
   await room.it.give(SIDE, { flow: flow.sampleFlows('en', ['claude'])[0], task: { title: 'side' }, desk: SIDE });
   await room.end('r2', 'stopped');
   room.deskOf = () => DESK;
   await room.end('r1');
   assert.deepEqual([room.view().held, room.waits(), existsSync(`${room.file}.before-projects`)], ['stopped', ['two'], true]);
   await room.it.next(DESK);
   await soon();
   await soon();
   assert.deepEqual([room.view().held, room.waits(), room.runs.at(-1).task.title], [undefined, [], 'two']);
});
