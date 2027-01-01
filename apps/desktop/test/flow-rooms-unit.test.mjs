// The room of a desk (DTD-2329): what waits, how many tasks run at once, when the queue stops, and that a task never runs twice or
// because an agent wrote it into the file. The runs themselves are played here; their rules are in flow-unit.test.mjs.
// VI: Phòng của một bàn (DTD-2329): việc gì đang chờ, mấy task chạy cùng lúc, khi nào hàng chờ dừng, và một task không bao giờ chạy hai
// VI: lần hay chạy vì agent ghi nó vào file. Các lần chạy được đóng giả ở đây; luật của chúng nằm ở flow-unit.test.mjs.
import assert from 'node:assert/strict';
import { appendFileSync, existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { mkdtemp, rm } from 'node:fs/promises';
import { homedir, tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { after, before, test } from 'node:test';
import { build } from 'esbuild';

let folder;
let flow;
let rooms;
let logs;
let ofJobs;
let count = 0;
before(async () => {
   folder = await mkdtemp(join(tmpdir(), 'flowie-rooms-unit-'));
   const load = async (name) => {
      const file = join(folder, `${name}.mjs`);
      await build({ entryPoints: [`src/ai/${name}.ts`], bundle: true, format: 'esm', platform: 'node', outfile: file, logLevel: 'silent' });
      return import(pathToFileURL(file).href);
   };
   [flow, rooms, logs, ofJobs] = [await load('flow'), await load('flow-rooms'), await load('flow-log'), await load('flow-jobs')];
});
after(() => rm(folder, { recursive: true, force: true, maxRetries: 5 }));

const DESK = 'repo::C:/work/shop';
const soon = () => new Promise((done) => setTimeout(done, 20));
const refused = (promise, words) => assert.rejects(promise, (cause) => words.test(cause.en) || assert.fail(`refused for another reason: ${cause.en}`));

test('the name of the PM is the first its flows give it, the usual flow before the others', () => {
   const flows = (one, other) => [{ steps: [{ kind: 'in', name: one }] }, { main: true, steps: [{ kind: 'code', name: 'Binh' }, { kind: 'in', name: other }] }];
   assert.equal(flow.leadName(flows('', '')), undefined);
   assert.deepEqual(flow.leadName(flows('An', '')), { vi: 'An', en: 'An' });
   assert.equal(flow.leadName(flows('An', 'Chi')).vi, 'Chi');
   assert.equal(flow.leadName([]), undefined);
});

test('the model of a PM is told only once its own chat said it', () => {
   const models = [{ value: 'default', label: 'Default' }, { value: 'gpt-x', label: 'GPT X' }];
   const chat = (more) => ({ agent: 'codex', model: 'default', models, ...more });
   assert.equal(ofJobs.modelSaid(undefined, 'codex'), undefined);
   assert.equal(ofJobs.modelSaid(chat(), 'codex'), undefined, 'nothing is guessed');
   assert.equal(ofJobs.modelSaid(chat({ runs: 'gpt-x' }), 'codex'), 'GPT X');
   assert.equal(ofJobs.modelSaid(chat({ runs: 'gpt-y' }), 'codex'), 'gpt-y');
   assert.equal(ofJobs.modelSaid(chat({ runs: 'gpt-x' }), 'claude'), undefined, 'the chat of the agent before');
   assert.equal(ofJobs.modelSaid({ agent: 'claude', model: 'default', models: [], named: 'claude-opus-5-6' }, 'claude'), 'claude-opus-5-6');
});

// One at a time unless a test says otherwise; a new room has two places. VI: Mỗi lúc một task trừ khi bài thử nói khác; phòng mới có hai chỗ.
async function begin(most = 1) {
   const home = join(folder, `h${(count += 1)}`);
   mkdirSync(home);
   const all = { calls: [], runs: [], began: [], dropped: [], open: true, deskOf: (desk) => desk, file: join(home, 'rooms.json') };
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
      pause: async (id, by) => {
         all.calls.push(['pause', id, by]);
         all.runs = all.runs.map((run) => (run.id === id ? { ...run, paused: by } : run));
      },
      resume: async (id, now = true) => {
         all.calls.push(['resume', id, now]);
         all.runs = all.runs.map((run) => (run.id === id ? { ...run, paused: now ? undefined : 'room' } : run));
      },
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
   if (most !== 2) await all.it.setMost(DESK, most);
   return all;
}

test('one task runs at a time and the next begins by itself; two or three may run when the person says so', async () => {
   const room = await begin();
   assert.equal((await room.give('one')).run.id, 'r1');
   assert.ok((await room.give('two')).waiting);
   await room.give('three');
   await room.give('four');
   assert.deepEqual([room.view().most, room.waits(), room.runs.length], [1, ['two', 'three', 'four'], 1]);
   await room.end('r1');
   assert.deepEqual([room.waits(), room.runs.at(-1).task.title, room.runs.at(-1).given.permissionMode], [['three', 'four'], 'two', 'auto']);
   assert.deepEqual(room.view().done.map(({ id, state }) => [id, state]), [['r1', 'done']]);
   // One that goes on again is over no more, and is told anew at its next end. VI: Việc chạy lại thì không còn là đã xong, và được ghi lại ở lần kết thúc sau.
   room.runs = room.runs.map((run) => (run.id === 'r1' ? { ...run, state: 'run', endedAt: undefined } : run));
   room.it.look();
   assert.deepEqual(room.view().done, []);
   await room.end('r1');
   assert.deepEqual(room.view().done.map(({ id }) => id), ['r1']);
   await room.it.setMost(DESK, 3);
   await soon();
   await soon();
   assert.deepEqual([room.waits(), room.runs.length], [[], 4]);
   for (const most of [0, 4, 1.5, NaN]) await refused(room.it.setMost(DESK, most), /1 to 3/);
   assert.ok(!JSON.stringify(room.view()).includes('permissionMode'));
});

test('a job that waits gets the task made for it, and begins with it', async () => {
   const room = await begin();
   await room.give('one');
   const { waiting } = await room.give('two');
   await room.it.named(DESK, waiting, 'KV-9');
   await room.it.named(DESK, 'gone', 'KV-10');
   await room.again();
   await room.it.setMost(DESK, 2);
   await soon();
   await soon();
   assert.deepEqual(room.runs.at(-1).task, { identifier: 'KV-9', title: 'two' });
});

test('after a stop or a failure the queue waits for the person, and a failed task takes no place', async () => {
   const room = await begin();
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
   const room = await begin();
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
   const room = await begin();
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
   const room = await begin();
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
   const room = await begin();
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
   const room = await begin();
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
   const room = await begin();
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

/* ---- jobs that Flowie leads (DTD-2427) ---- */
const settle = async () => {
   for (let i = 0; i < 6; i += 1) await soon();
};
// A job given as the PM's half does (daemon.ts); its run has the id of the job. VI: Một việc giao như nửa phía PM làm (daemon.ts); lần chạy của nó mang mã của việc.
async function jobs() {
   const all = await begin(2);
   const given = flow.sampleFlows('en', ['claude'])[0];
   all.job = (id, more = {}) => all.it.give(DESK, { flow: given, task: { title: id }, desk: DESK, agreed: { plan: { job: id, ...more }, consent: {} } });
   all.look = async () => {
      // The runs of agreed jobs are led, under their own id. VI: Lần chạy của việc đã đồng ý là do Flowie dẫn, theo mã riêng.
      all.runs = all.runs.map((run) => (run.given?.agreed ? { ...run, id: run.given.queued, led: true, steps: run.steps ?? [] } : run));
      all.it.look();
      await settle();
      all.runs = all.runs.map((run) => (run.given?.agreed ? { ...run, id: run.given.queued, led: true, steps: run.steps ?? [] } : run));
   };
   all.set = async (id, more) => {
      all.runs = all.runs.map((run) => (run.id === id ? { ...run, ...more } : run));
      await all.look();
   };
   all.running = () => all.runs.filter((run) => !run.endedAt && !run.paused && !run.rests).map(({ id }) => id);
   all.queue = () => all.it.waiting(DESK).map(({ id }) => id);
   return all;
}

test('two jobs run side by side; the same id twice is one job; stopping one holds nobody up', async () => {
   const all = await jobs();
   for (const id of ['a', 'b', 'c', 'd', 'c', 'a']) {
      await all.job(id);
      await all.look();
   }
   assert.deepEqual([all.view().most, all.running(), all.queue()], [2, ['a', 'b'], ['c', 'd']]);
   await all.set('a', { state: 'stopped', endedAt: 5 });
   assert.deepEqual([all.view().held, all.running(), all.queue()], [undefined, ['b', 'c'], ['d']]);
});

test('a job that only waits for the yes to a deploy, or that is paused, takes no place, and goes on when the person lets it', async () => {
   const all = await jobs();
   for (const id of ['a', 'b', 'c', 'd']) {
      await all.job(id);
      await all.look();
   }
   await all.set('a', { rests: true });
   assert.deepEqual([all.running(), all.queue()], [['b', 'c'], ['d']]);
   await all.set('a', { rests: undefined });
   assert.deepEqual(all.running(), ['a', 'b', 'c'], 'it goes on beside the others');
   await all.set('b', { paused: 'person' });
   assert.deepEqual([all.running(), all.queue()], [['a', 'c'], ['d']]);
   // No place now: it waits for one, before the queue. VI: Lúc này hết chỗ: nó đợi chỗ, đứng trước hàng chờ.
   await all.it.resume(DESK, 'b');
   await all.look();
   assert.deepEqual([all.calls.at(-1), all.running()], [['resume', 'b', false], ['a', 'c']]);
   await all.set('a', { state: 'done', endedAt: 5 });
   assert.deepEqual([all.running(), all.queue()], [['b', 'c'], ['d']]);
});

test('one at a time: while one job is asked about its deploy and one waits for that deploy, a third begins; none more begins until there is a place again', async () => {
   const all = await jobs();
   await all.it.setMost(DESK, 1);
   for (const id of ['b', 'a', 'c', 'd']) {
      await all.job(id);
      await all.look();
   }
   assert.deepEqual([all.running(), all.queue()], [['b'], ['a', 'c', 'd']]);
   await all.set('b', { rests: true });
   await all.set('a', { rests: true });
   assert.deepEqual([all.running(), all.queue()], [['c'], ['d']]);
   // The person let it go, so it goes on beside the third. VI: Người dùng đã cho đi, nên nó chạy tiếp cạnh việc thứ ba.
   await all.set('b', { state: 'done', endedAt: 5 });
   await all.set('a', { rests: undefined });
   assert.deepEqual([all.running(), all.queue()], [['a', 'c'], ['d']]);
   await all.set('a', { state: 'done', endedAt: 6 });
   assert.deepEqual([all.running(), all.queue()], [['c'], ['d']]);
   await all.set('c', { state: 'done', endedAt: 7 });
   assert.deepEqual([all.running(), all.queue()], [['d'], []]);
});

test('a job put first takes the place of the newest one, which goes on by itself later; one being deployed is left alone', async () => {
   const all = await jobs();
   for (const id of ['a', 'b', 'c', 'd']) {
      await all.job(id);
      await all.look();
   }
   await all.it.first(DESK, 'd');
   await all.look();
   assert.deepEqual([all.runs.find(({ id }) => id === 'b').paused, all.running(), all.queue()], ['room', ['a', 'd'], ['c']]);
   await all.set('a', { state: 'done', endedAt: 5 });
   assert.deepEqual([all.running(), all.queue()], [['b', 'd'], ['c']]);
   for (const id of ['b', 'd']) await all.set(id, { steps: [{ kind: 'dep', state: 'run' }] });
   await all.it.first(DESK, 'c');
   await all.look();
   assert.deepEqual([all.running(), all.queue()], [['b', 'd'], ['c']]);
   await all.set('d', { state: 'done', endedAt: 6 });
   assert.deepEqual([all.running(), all.queue()], [['b', 'c'], []]);
});

test('a job being started has no problem; the one Flowie closed in the middle of says so (DTD-2443)', async () => {
   const all = await jobs();
   let go;
   all.wait = new Promise((next) => (go = next));
   const given = all.job('a');
   await soon();
   assert.deepEqual(all.it.waiting(DESK).map(({ starting, problem }) => [starting, problem]), [[true, undefined]]);
   all.again();
   await soon();
   assert.deepEqual(all.it.waiting(DESK).map(({ starting, problem }) => [starting, /closed just as it was starting/.test(problem.en)]), [[undefined, true]]);
   go();
   await given;
});

test('a job waits for the one it comes after, and one that cannot begin keeps its reason and lets the next go', async () => {
   const all = await jobs();
   await all.job('a');
   await all.look();
   await all.job('b', { after: 'a' });
   await all.look();
   await all.job('c');
   await all.look();
   assert.deepEqual([all.running(), all.queue()], [['a', 'c'], ['b']]);
   await all.set('a', { state: 'done', endedAt: 5 });
   assert.deepEqual([all.running(), all.queue()], [['c', 'b'], []]);
   all.fails = true;
   await all.job('x');
   await all.set('b', { state: 'done', endedAt: 6 });
   assert.match(all.it.waiting(DESK)[0].problem.en, /branch is there already/);
   all.fails = false;
   await all.job('y');
   await all.look();
   assert.deepEqual([all.running(), all.queue()], [['c', 'y'], ['x']]);
   await all.set('y', { state: 'done', endedAt: 7 });
   assert.deepEqual(all.queue(), ['x'], 'not tried again by itself');
   await all.it.resume(DESK, 'x');
   await all.look();
   assert.deepEqual(all.running(), ['c', 'x']);
});

test('the team and the choice of how commands run are kept with the seal, and nothing else gets in', async () => {
   const all = await jobs();
   await all.it.setRole(DESK, 'code-2', { agent: 'codex', model: ' m ', access: 'ask', more: 1 });
   await all.it.setCommands(DESK, 'alone');
   assert.deepEqual(all.it.teamOf(DESK), { team: { 'code-2': { agent: 'codex', model: 'm', access: 'ask' } }, commands: 'alone' });
   for (const role of ['gate', 'boss', '__proto__', 'code-0']) await refused(all.it.setRole(DESK, role, {}), /no such bot/);
   await refused(all.it.setRole(DESK, 'code', { access: 'everything' }), /cannot be used/);
   await refused(all.it.setCommands(DESK, 'full'), /no such choice/);
   all.again();
   await all.it.ready;
   assert.equal(all.it.teamOf(DESK).commands, 'alone');
   const saved = JSON.parse(readFileSync(all.file, 'utf8'));
   writeFileSync(all.file, JSON.stringify({ ...saved, rooms: saved.rooms.replace('"access":"ask"', '"access":"full"') }));
   all.again();
   await all.it.ready;
   assert.deepEqual(all.it.teamOf(DESK), { team: {}, commands: undefined }, 'a file changed outside Flowie grants nothing');
   await all.it.setRole(DESK, 'code', { access: 'ask' });
   await all.it.setRole(DESK, 'code', {});
   assert.deepEqual(all.it.teamOf(DESK).team, {});
});

test('a queue of 0.59.0 goes on after the update with one at a time as it had, and its file is kept once', async () => {
   const all = await begin();
   await all.give('one');
   await all.give('two');
   const { v, ...old } = JSON.parse(readFileSync(all.file, 'utf8'));
   assert.equal(v, 2);
   const text = JSON.stringify(old);
   writeFileSync(all.file, text);
   all.again();
   await all.it.ready;
   assert.equal(readFileSync(`${all.file}.before-pm`, 'utf8'), text);
   assert.deepEqual([all.view().most, all.waits()], [1, ['two']]);
   await all.end('r1');
   assert.deepEqual([all.waits(), all.runs.at(-1).task.title], [[], 'two']);
});

test('why a job could not begin is told without a key and without the home folder (DTD-2457)', () => {
   const said = rooms.wordsOf(new Error(`fatal: cannot read ${join(homedir(), 'shop')} at https://me:hunter2secret@git.example.com/shop.git`));
   assert.match(said.en, /^fatal: cannot read ~[\\/]shop at https:\/\/me:\[hidden\]@git\.example\.com/);
   assert.match(said.vi, /\[đã che\]/);
});
