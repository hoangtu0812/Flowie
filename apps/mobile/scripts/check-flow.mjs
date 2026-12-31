// Checks src/flows.ts with Node's TypeScript stripping (Node 22.18+), and the chart Desktop's layout makes at the width of a phone: which
// runs are shown where, what waits for the person, which answers a phone may give, and that the lines of the chart meet its steps.
// VI: Kiểm tra src/flows.ts bằng chế độ bỏ kiểu TypeScript của Node (Node 22.18+), cùng sơ đồ mà bố cục của Desktop tạo ra ở bề rộng điện thoại: lần
// VI: chạy nào hiện ở đâu, điều gì chờ người dùng, điện thoại được trả lời gì, và dây của sơ đồ có chạm đúng các bước.
import assert from 'node:assert/strict';
import { layOut } from '../src/flow-layout.generated.ts';
import { sampleFlows } from '../src/flow.generated.ts';
import { asksAgain, barred, busyOf, flowNeeds, isBroken, nowOf, piecesOf, pointsOf, runsAt, runsByDesk, taskFrom } from '../src/flows.ts';
import { commandsFor, needLine } from '../src/places.ts';
import { setLanguage } from '../src/words.ts';

const both = (words) => ({ vi: words, en: words });
const step = (id, state, more) => ({ id, kind: 'code', name: both(id), icon: 'code-xml', access: 'edit', what: '', state, ...more });
const ask = { id: 'q1', at: 5, step: 'dep', why: 'start', commit: 'abc', deploy: true, title: both('Approve?'), text: both(''), facts: [], options: ['yes', 'pr', 'back', 'stop'].map((id) => ({ id, label: both(id) })) };
const run = (id, more) => ({ id, flow: { name: 'F' }, task: { identifier: 'KV-1', title: 'a task' }, worktreeId: 'r::a', lead: 'lead', state: 'run', round: 0, startedAt: 1, steps: [step('in', 'done', { endedAt: 3 }), step('code', 'run')], links: [], asks: [], ...more });
const waits = run('w', { state: 'ask', asks: [ask], steps: [step('code', 'run'), step('dep', 'ask')] });

// Those that need the person first, those that ended last, and only of the same project. VI: Lần cần người dùng đứng đầu, lần đã xong đứng cuối, và chỉ của cùng dự án.
const runs = [run('ended', { endedAt: 100, state: 'done', startedAt: 99 }), run('old'), run('new', { startedAt: 7, worktreeId: 'r::b' }), waits, run('other', { worktreeId: 'x::a' })];
const ids = (list) => list.map(({ id }) => id).join(' ');
assert.equal(ids(runsAt(runs, 'r::b')), 'w new old ended');
assert.equal(runsAt(runs, 'desk').length, 5);
assert.equal(busyOf(waits).id, 'dep');
assert.equal(busyOf(run('x')).id, 'code');
assert.equal(busyOf(run('x', { steps: [step('a', 'done', { endedAt: 1 }), step('b', 'done', { endedAt: 2 })] })).id, 'b');
assert.equal(nowOf(waits), 'Approve?');
assert.equal(nowOf(run('x')), 'code: Working');
// A step that broke leaves the run standing still, though the computer calls it running; not while another step or the person is at it.
// VI: Bước bị hỏng làm lần chạy đứng yên dù máy tính gọi là đang chạy; nhưng không phải khi còn bước khác đang làm hoặc đang chờ người dùng.
const lead = step('in', 'run', { kind: 'in' });
const fell = step('code', 'fail', { note: both('Session stopped') });
const broke = run('x', { steps: [lead, fell, step('rc', 'idle')] });
assert.deepEqual([nowOf(broke), isBroken(broke), isBroken(run('x'))], ['code: Session stopped', true, false]);
for (const more of [{ steps: [lead, fell, step('rc', 'run')] }, { steps: [lead, fell, step('rc', 'limit')] }, { steps: [fell], state: 'ask', asks: [ask] }, { steps: [fell], state: 'stopped', endedAt: 9 }]) assert.equal(isBroken(run('x', more)), false);
setLanguage('vi');
assert.equal(nowOf(run('x', { steps: [step('code', 'run', { note: { vi: 'đang sửa', en: 'at it' } })] })), 'code: đang sửa');
setLanguage('en');

// A run with no desk of its own stands on another one, and one that ended long ago on none. VI: Lần chạy không có bàn riêng thì đứng ở bàn khác, lần đã xong từ lâu thì không ở đâu.
const DAY = 86_400_000;
const placed = (desks, now = 200) => Object.fromEntries([...runsByDesk(runs, desks.map((id) => (typeof id === 'string' ? { id } : id)), now)].map(([desk, list]) => [desk, ids(list)]));
assert.deepEqual(placed(['desk', 'r::a']), { 'r::a': 'w new old ended', desk: 'other' });
assert.deepEqual(placed(['r::b', 'r::a']), { 'r::a': 'w old ended', 'r::b': 'new other' });
assert.deepEqual(placed(['r::a'], 101 + DAY), { 'r::a': 'w new old other' });
assert.deepEqual(placed([]), {});
// A project with several repositories has the runs of each. VI: Dự án nhiều repository thì có lần chạy của từng repository.
assert.deepEqual(placed(['desk', { id: 'q::main', repos: [{ id: 'q' }, { id: 'r' }] }]), { desk: 'other', 'q::main': 'w new old ended' });

// A need for each question, by the question's own id; a computer without flows gives none. VI: Mỗi câu hỏi là một việc cần người dùng, theo id của câu hỏi; máy tính chưa có quy trình thì không có.
const view = { flows: { runs }, worktrees: [{ id: 'r::a', name: 'a', repo: 'Shop', tabs: [] }] };
const [need, ...rest] = flowNeeds(view);
assert.equal(rest.length, 0);
assert.deepEqual([need.kind, need.runId, need.askId, need.worktreeId, need.worktree], ['flow', 'w', 'q1', 'r::a', 'Shop']);
assert.deepEqual(needLine(need, view), { title: 'KV-1 · a task', text: 'Approve?' });
assert.deepEqual(flowNeeds({ worktrees: [] }), []);
assert.equal(commandsFor('quy trinh', 'h', view).filter(({ go }) => go.name === 'flow').length, 1);
assert.equal(commandsFor('quy trinh', 'h', { ...view, flows: undefined }).filter(({ go }) => go.name === 'flow').length, 0);

// An answer that lets a deploy go takes two presses. VI: Câu trả lời cho deploy đi thì phải bấm hai lần.
assert.deepEqual(ask.options.filter(({ id }) => asksAgain(ask, id)).map(({ id }) => id), ['yes', 'pr']);
assert.equal(asksAgain({ ...ask, deploy: undefined }, 'yes'), false);
// Turned off on the computer, only that yes cannot be pressed; an older computer says nothing. VI: Tắt ở máy tính thì chỉ lời đồng ý đó không bấm được; máy tính bản cũ không nói gì.
const shut = (asked, deploy) => asked.options.filter(({ id }) => barred(asked, id, deploy)).map(({ id }) => id);
assert.deepEqual([shut(ask, false), shut(ask, true), shut(ask), shut({ ...ask, deploy: undefined }, false)], [['yes'], [], [], []]);

assert.deepEqual(taskFrom(' kv-12: cancel an order '), { identifier: 'KV-12', title: 'cancel an order' });
assert.deepEqual(taskFrom('BSR-MEETING-7'), { identifier: 'BSR-MEETING-7', title: '' });
assert.deepEqual(taskFrom('cancel an order'), { title: 'cancel an order' });

// The chart fits a narrow phone and every line starts and ends at the edge of its steps. VI: Sơ đồ vừa điện thoại hẹp, và dây nào cũng bắt đầu và kết thúc ở mép bước của nó.
for (const flow of sampleFlows('en', ['claude'])) {
   for (const width of [296, 366, 640]) {
      const chart = layOut({ ...flow, steps: flow.steps.map((one) => ({ ...one, state: 'idle' })) }, width);
      assert.equal(chart.flat, false);
      for (const { x, w } of Object.values(chart.box)) assert.ok(x >= 0 && x + w <= width && w > 90, `${flow.name} at ${width}`);
      const near = ({ x, y }, box) => x >= box.x - 1 && x <= box.x + box.w + 1 && y >= box.y - 1 && y <= box.y + box.h + 1;
      // A line that sends work back leaves from the edge of the whole row. VI: Dây trả việc đi ra từ mép của cả hàng.
      const row = (box) => ({ ...box, w: width - 46 - box.x });
      for (const [list, edge] of [[chart.lines, (box) => box], [chart.backs, row]]) {
         for (const { id, d } of list) {
            const link = flow.links.find((one) => one.id === id);
            const points = pointsOf(d);
            assert.ok(points.every(({ x, y }) => Number.isFinite(x) && Number.isFinite(y)), d);
            assert.ok(near(points[0], edge(chart.box[link.a])) && near(points.at(-1), edge(chart.box[link.b])), `${id} at ${width}`);
         }
      }
   }
}
// Dashes go on from piece to piece: each knows how much of the line lies before it. VI: Nét đứt nối tiếp từ đoạn này sang đoạn sau: mỗi đoạn biết phần dây đi trước nó.
const pieces = piecesOf('M0 0V30H40');
assert.deepEqual(pieces.map(({ long, past }) => [long, past]), [[30, 0], [40, 30]]);
assert.deepEqual([pieces[0].x, pieces[0].y, pieces[1].turn], [0, 15, 0]);
assert.equal(piecesOf('M10 0C10 11 10 11 10 22').length, 1, 'a straight curve is one piece');
assert.ok(piecesOf('M10 0C10 11 90 11 90 22').length >= 4);
console.log('ok check-flow');
