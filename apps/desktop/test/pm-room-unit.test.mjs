// What the window makes of a PM's room (DTD-2429): which cards still have their buttons, when a typed message carries a plan, and the counts.
// VI: Cửa sổ dựng gì từ phòng PM (DTD-2429): thẻ nào còn nút, khi nào tin gõ mang theo kế hoạch, và các con số.
import assert from 'node:assert/strict';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { after, before, test } from 'node:test';
import { build } from 'esbuild';

let folder, room, ROOMS, JOURNAL, plan, merge;
before(async () => {
   folder = await mkdtemp(join(tmpdir(), 'flowie-pm-room-'));
   // The page's bridge to the app, which these rules never call. VI: Cầu nối từ trang tới app, mà các luật này không bao giờ gọi.
   const electron = join(folder, 'electron.mjs');
   await writeFile(electron, 'export const ipcRenderer = {};');
   const load = async (path, name) => {
      const outfile = join(folder, `${name}.mjs`);
      await build({ entryPoints: [path], bundle: true, format: 'esm', platform: 'node', alias: { electron }, outfile, logLevel: 'silent' });
      return import(pathToFileURL(outfile).href);
   };
   [room, { ROOMS, JOURNAL, plan, merge }] = await Promise.all([load('src/ai-ui/pm-room.ts', 'room'), load('test/pm-room-sample.ts', 'sample')]);
});
after(() => rm(folder, { recursive: true, force: true }));
const kinds = (items) => items.map(({ kind, open }) => (open === undefined ? kind : `${kind}${open ? '+' : '-'}`));

test('the counts tell how much there is and how much waits for the person', () => {
   const { countsOf } = room;
   assert.equal(countsOf(ROOMS.first).en, 'free');
   assert.equal(countsOf(ROOMS.working).vi, '3 việc');
   assert.equal(countsOf(ROOMS.working, ROOMS.approve).vi, '5 việc, 1 chờ bạn', 'a desk with two repositories adds them up');
   assert.equal(countsOf(ROOMS.working).en, '3 jobs');
   assert.equal(countsOf(ROOMS.approve).vi, '2 việc, 1 chờ bạn');
   assert.equal(countsOf(ROOMS.trouble).vi, '2 việc, 2 chờ bạn');
   assert.equal(countsOf(ROOMS.paused).en, '3 jobs');
   assert.deepEqual(room.tallyOf([ROOMS.working, ROOMS.approve]), { all: 5, run: 3, wait: 1 });
});

test('the line under the name tells what the PM itself does, then its jobs', () => {
   const { countsOf } = room;
   const at = (state, of) => countsOf({ ...ROOMS[of], pm: { ...ROOMS[of].pm, state } });
   assert.deepEqual(at('work', 'first'), { vi: 'đang trả lời', en: 'answering' });
   assert.equal(at('work', 'working').vi, 'đang trả lời, 3 việc');
   assert.deepEqual(at('limit', 'first'), { vi: 'hết lượt dùng', en: 'out of usage' });
   assert.equal(countsOf(ROOMS.pmLimit).en, 'out of usage, 3 jobs');
   assert.equal(at('failed', 'approve').vi, 'lượt vừa rồi bị lỗi, 2 việc, 1 chờ bạn');
   assert.equal(at('rest', 'first').vi, 'đang rảnh');
   assert.deepEqual(countsOf(ROOMS.twoPlans), { vi: '2 chờ bạn', en: '2 for you' });
   assert.equal(countsOf(ROOMS.plan).en, '1 job, 1 for you');
   assert.equal(at('work', 'twoPlans').en, 'answering, 2 for you', 'what it does now comes first');
   assert.equal(countsOf(ROOMS.working, { ...ROOMS.first, pm: { ...ROOMS.first.pm, state: 'work' } }).en, 'answering, 3 jobs', 'one of two PMs answers');
});

test('the PM goes by the name it was given, and by its role without one', () => {
   const { pmName, inWords, standingOf } = room;
   const name = { vi: 'An', en: 'An' };
   const [job] = ROOMS.working.jobs;
   const own = { ...ROOMS.working, pm: { ...ROOMS.working.pm, name } };
   const now = { ...job, now: { ...job.now, step: 'in', role: 'in' } };
   assert.equal(standingOf(now, own).vi, 'An đang sửa file');
   assert.equal(standingOf(now, ROOMS.working).en, 'PM: changing files');
   assert.equal(pmName(ROOMS.working).vi, 'PM');
   assert.deepEqual([inWords(pmName(own)).en, inWords(pmName(ROOMS.working)).en], ['An', 'the PM']);
});

test('where each job stands', () => {
   const words = (of) => ROOMS[of].jobs.map((job) => room.standingOf(job, ROOMS[of]).vi);
   assert.deepEqual(words('approve'), ['chờ bạn cho deploy', 'Code đang sửa file']);
   assert.deepEqual(words('paused'), ['Code đang thêm bộ lọc', 'tạm nhường chỗ, sẽ tự chạy tiếp', 'đang dừng']);
   assert.equal(words('mixed').at(-1), 'bắt đầu sau KV-131');
   // Why it waits, when it is the team's own limit. VI: Vì sao phải chờ, khi đó là giới hạn của chính đội.
   assert.equal(words('working').at(-1), 'chờ tới lượt, đội làm tối đa 2 việc cùng lúc');
   assert.equal(room.standingOf(ROOMS.working.jobs.at(-1), { ...ROOMS.working, most: 3 }).en, 'waits its turn', 'there is room: it only has not begun yet');
   const [job] = ROOMS.working.jobs;
   const at = (more) => room.standingOf({ ...job, ...more }, ROOMS.working).vi;
   assert.equal(at({ state: 'ask', asks: [merge] }), 'chờ bạn gộp');
   assert.equal(at({ state: 'paused', paused: 'person', asks: [merge] }), 'đang dừng', 'paused comes before what it will ask');
   assert.equal(at({ now: { step: 'flowie:merge', role: 'gate', words: { vi: 'Đang đẩy nhánh và mở pull request', en: '' }, since: 1 } }), 'đang gộp · đang đẩy nhánh và mở pull request', 'the app merges, not the PM');
   assert.equal(words('trouble')[0], 'Code hết lượt dùng. Ai làm tiếp?');
   assert.equal(at({ state: 'queue', now: undefined, starting: true }), 'đang chuẩn bị nhánh');
   assert.equal(at({ now: { step: 'c1', role: 'code', words: { vi: 'PM chưa trả lời', en: '' }, since: 1 } }), 'Code PM chưa trả lời', 'a name in capitals is not cut to “pM”');
});

test('the step, the round and the minutes of a job, and no minutes for one that stands still', () => {
   const now = Date.now();
   const where = (job) => room.whereOf(job, now);
   const [quiet, second] = ROOMS.quiet.jobs;
   assert.deepEqual(where(quiet), { vi: 'bước 1/4 · vòng 2 · 22 phút', en: 'step 1 of 4 · round 2 · 22 min' });
   assert.equal(where(second).en, 'step 2 of 4 · 4 min');
   assert.equal(where({ ...second, steps: second.steps.map((step) => (step.id === 'dep' ? { ...step, state: 'skip' } : step)) }).en, 'step 2 of 3 · 4 min', 'a step left out is not counted');
   assert.equal(where(ROOMS.approve.jobs[0]).en, 'step 3 of 4 · 3 min');
   assert.deepEqual([where(ROOMS.working.jobs[2]), where(ROOMS.paused.jobs[1])], [undefined, undefined]);
   assert.equal(room.standingOf(quiet, ROOMS.quiet, now).vi, 'Code im lặng 9 phút');
   assert.deepEqual([30_000, 60 * 60_000, 125 * 60_000].map((ms) => room.tookWords(ms).en), ['1 min', '1 h', '2 h 5 min']);
});

test('a card has its buttons only while the room still has that very plan or question', () => {
   const { itemsOf } = room;
   // Done, given back and done again: one end. VI: Xong, được giao lại rồi lại xong: chỉ một dòng kết thúc.
   const end = (n) => ({ n, at: n, kind: 'job', job: 'job-1', task: { title: 'x' }, what: 'done' });
   assert.deepEqual(itemsOf(ROOMS.first, [end(1), { ...end(2), job: 'job-2' }, end(3)]).map(({ line }) => line.n), [2, 3]);
   const agreed = itemsOf(ROOMS.approve, JOURNAL);
   assert.deepEqual(kinds(agreed), ['me', 'pm', 'plan-', 'me', 'note', 'ask+'], 'the job of the plan is told by its card, not twice');
   assert.equal(agreed[2].how, 'agreed');
   assert.equal(agreed[2].job, 'job-152');
   const answered = itemsOf({ ...ROOMS.approve, jobs: [] }, [...JOURNAL, { n: 9, at: 1, kind: 'answer', job: 'job-131', ask: 'ask-1', label: { vi: 'Cho deploy', en: 'Deploy' }, by: 'desktop' }]);
   assert.equal(answered.at(-1).open, false);
   assert.equal(answered.at(-1).answer.label.en, 'Deploy');
   // A newer version closes the older card, whatever it is called. VI: Bản mới đóng thẻ cũ, dù thẻ mang mã gì.
   const older = plan('152', 'Lọc đơn theo ngày');
   const newer = { ...older, rev: 2, hash: 'hash-152-2' };
   const changed = itemsOf({ ...ROOMS.first, plans: [newer] }, [{ n: 1, at: 1, kind: 'plan', plan: older }, { n: 2, at: 2, kind: 'plan', plan: newer }]);
   assert.deepEqual(changed.map(({ open, how }) => [open, how]), [[false, 'changed'], [true, undefined]]);
   const forged = itemsOf({ ...ROOMS.first, plans: [{ ...older, hash: 'other' }] }, [{ n: 1, at: 1, kind: 'plan', plan: older }]);
   assert.deepEqual(forged.map(({ open }) => open), [false, true], 'the same number with another content is not the same card');
});

test('a card written anew by the first yes itself is shown once, as given out; one that changed otherwise says so', () => {
   const { itemsOf } = room;
   const [older] = ROOMS.choose.plans;
   const chosen = { ...older, rev: 2, hash: 'hash-152-2', steps: older.steps.map(({ alone, ...step }) => ({ ...step, access: alone ?? step.access })) };
   const kindsOf = (from, to, how) => itemsOf(ROOMS.first, [
      { n: 1, at: 1, kind: 'plan', plan: from }, { n: 2, at: 2, kind: 'plan-end', plan: older.id, how: 'changed' }, { n: 3, at: 2, kind: 'plan', plan: to }, { n: 4, at: 2, kind: 'plan-end', plan: older.id, how },
   ]).map((item) => item.how);
   assert.deepEqual(kindsOf(older, chosen, 'agreed'), ['agreed']);
   assert.deepEqual(kindsOf(older, { ...chosen, goal: 'Another goal' }, 'agreed'), ['changed', 'agreed']);
   assert.deepEqual(kindsOf(older, { ...chosen, steps: chosen.steps.map((step) => (step.kind === 'code' ? { ...step, access: 'full' } : step)) }, 'agreed'), ['changed', 'agreed'], 'an access the card did not name');
   assert.deepEqual(kindsOf(older, chosen, 'dropped'), ['changed', 'dropped']);
});

test('the task in Flowie turned on or off leaves one card; a job sent back and its task are lines of the room', () => {
   const { itemsOf } = room;
   const first = { ...plan('152', 'Lọc đơn theo ngày'), newTask: 'Shop' };
   const { newTask, ...off } = { ...first, rev: 2, hash: 'hash-152-2' };
   const lines = (next) => [{ n: 1, at: 1, kind: 'plan', plan: first }, { n: 2, at: 2, kind: 'plan-end', plan: first.id, how: 'changed' }, { n: 3, at: 2, kind: 'plan', plan: next }];
   assert.deepEqual(itemsOf({ ...ROOMS.first, plans: [off] }, lines(off)).map(({ open }) => open), [true]);
   const other = { ...off, goal: 'Another goal' };
   assert.deepEqual(itemsOf({ ...ROOMS.first, plans: [other] }, lines(other)).map(({ open }) => open), [false, true]);
   const made = { n: 9, at: 9, kind: 'task', plan: first.id, job: 'j', identifier: 'KV-9' };
   const [given, ...rest] = itemsOf(ROOMS.first, [{ n: 1, at: 1, kind: 'plan', plan: first }, { n: 2, at: 2, kind: 'plan-end', plan: first.id, how: 'agreed' }, made]);
   assert.deepEqual([given.how, given.made, rest], ['agreed', made, []], 'the task is told on the card of its plan');
   const notes = itemsOf(ROOMS.first, [
      { n: 1, at: 1, kind: 'back', job: 'j', task: { title: 'x' }, by: { vi: 'Review', en: 'Review' }, why: 'Huỷ hai lần thì tính hai lần.', round: 2, of: 3, step: 'c1', to: { vi: 'Code', en: 'Code' } },
      { n: 2, at: 2, kind: 'task', plan: 'p', job: 'j', identifier: 'KV-9' },
      { n: 3, at: 3, kind: 'task', plan: 'p', job: 'j', why: { vi: 'Bạn không có quyền.', en: 'No right.' } },
   ]);
   assert.deepEqual(notes.map(({ kind, words }) => [kind, words.vi]), [
      ['note', 'Review chưa cho qua: Huỷ hai lần thì tính hai lần. Trả lại Code, vòng 2 trên 3.'],
      ['note', 'Đã tạo task KV-9 trong Flowie.'],
      ['note', 'Chưa tạo được task trong Flowie: Bạn không có quyền. Việc vẫn chạy, không cần mã.'],
   ]);
});

test('a job whose bot waits for the person comes first and is not counted as running', () => {
   const { withBots, countsOf, standingOf, roleIn } = room;
   const ask = { job: 'job-131', step: 'rc', chatId: 'c', agent: 'claude', approval: { id: 'a' }, words: { vi: 'xin chạy lệnh: npm test', en: 'asks to run: npm test' } };
   const now = withBots(ROOMS.working, [ask]);
   assert.deepEqual(now.jobs.map(({ id }) => id), ['job-131', 'job-140', 'job-152']);
   assert.equal(countsOf(now).vi, '3 việc, 1 chờ bạn');
   assert.equal(standingOf(now.jobs[0], now).vi, 'Review code xin chạy lệnh: npm test');
   assert.equal(roleIn(now.jobs[0]), 'rc');
   assert.equal(now.jobs[0].steps[1].state, 'ask');
   assert.equal(withBots(ROOMS.working, []), ROOMS.working);
   // A question of the job itself is told before that of a bot. VI: Câu hỏi của chính việc được nói trước câu hỏi của bot.
   const both = withBots(ROOMS.approve, [{ ...ask, step: 'c1' }]);
   assert.equal(standingOf(both.jobs[0], both).en, 'waits for your deploy');
});

test('what is open and not in the journal is still drawn, once', () => {
   assert.deepEqual(kinds(room.itemsOf(ROOMS.twoPlans, [])), ['plan+', 'plan+']);
   assert.deepEqual(kinds(room.itemsOf(ROOMS.trouble, [])), ['ask+', 'ask+']);
   const line = { kind: 'plan', plan: ROOMS.plan.plans[0] };
   assert.deepEqual(kinds(room.itemsOf(ROOMS.plan, [{ n: 1, at: 1, ...line }, { n: 2, at: 2, ...line }])), ['plan+']);
});

test('a message carries a plan only when it was the one in sight from the first letter to the sending', () => {
   const { cardInSight, shownFor } = room;
   const seen = () => true;
   const card = { id: 'plan-152', rev: 1, hash: 'hash-152-1' };
   assert.deepEqual(cardInSight(ROOMS.plan, seen), card);
   assert.deepEqual(shownFor(ROOMS.plan, card, seen), card);
   assert.equal(shownFor(ROOMS.plan, card, () => false), undefined, 'scrolled away');
   assert.equal(shownFor(ROOMS.plan, undefined, seen), undefined, 'it came while the person was writing');
   assert.equal(shownFor(ROOMS.twoPlans, card, seen), undefined, 'two are open');
   assert.equal(shownFor({ ...ROOMS.plan, plans: [{ ...ROOMS.plan.plans[0], rev: 2, hash: 'hash-152-2' }] }, card, seen), undefined, 'it changed meanwhile');
});

test('a card is in sight when half of it is seen, or when it fills half of what is seen', () => {
   const sized = (y, height) => room.inView({ y, height }, { top: 100, tall: 300 });
   assert.equal(sized(150, 200), true);
   assert.equal(sized(-700, 1000), true, 'taller than the talk, its end is seen');
   assert.equal(sized(-740, 1000), true, 'it fills more than half');
   assert.equal(sized(-760, 1000), false, 'it fills less than half');
   assert.equal(sized(0, 200), true, 'just half of a small one');
   assert.equal(sized(-1, 200), false);
   assert.equal(sized(400, 200), false, 'below');
   assert.equal(room.inView({ y: 0, height: 0 }, { top: 0, tall: 0 }), false, 'nothing is drawn');
});

test('a task joins what is typed, and task numbers become links outside code', () => {
   assert.equal(room.withTask('', { identifier: 'KV-9', title: 'Tax' }), 'KV-9: Tax');
   assert.equal(room.withTask('look at this ', { title: 'Tax' }), 'look at this\nTax');
   assert.equal(room.withTask('typed'), 'typed');
   const { jobs } = ROOMS.working;
   assert.equal(room.linkJobs('KV-131 xong, KV-999 chưa', jobs), '[KV-131](#job:KV-131) xong, KV-999 chưa');
   for (const same of ['`KV-131`', '```\nKV-131\n```', '[KV-131](https://a.example/KV-131)', 'https://a.example/KV-131', 'x-KV-131', 'KV-1310']) assert.equal(room.linkJobs(same, jobs), same);
});
