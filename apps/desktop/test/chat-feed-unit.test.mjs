// How an opened chat combines the daemon's snapshot with the events that reach the pane while the open is on its
// way (DTD-1778), without the app: each case plays the order a busy main process can deliver them in.
// VI: Chat được mở ghép snapshot của daemon với các sự kiện tới pane trong lúc lời mở đang đi như thế nào (DTD-1778),
// VI: không cần app: mỗi trường hợp diễn lại thứ tự mà tiến trình chính đang bận có thể giao chúng.
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { after, before, test } from 'node:test';
import { build } from 'esbuild';

let folder;
let chatFeed, gathered, mayWait, upsert;
before(async () => {
   folder = await mkdtemp(join(tmpdir(), 'flowie-chat-feed-unit-'));
   const file = join(folder, 'chat-feed.mjs');
   await build({ entryPoints: ['src/ai-ui/chat-feed.ts'], bundle: true, format: 'esm', outfile: file, logLevel: 'silent' });
   ({ chatFeed, gathered, mayWait, upsert } = await import(pathToFileURL(file).href));
});
after(() => rm(folder, { recursive: true, force: true }));

const state = (status) => ({ chatId: 'c', status });
const approval = (value) => ({ id: 'a1', kind: 'approval', state: value });
const text = (id, words) => ({ id, kind: 'text', text: words });
// A place in the order one daemon made things. VI: Vị trí theo thứ tự một daemon tạo ra.
const at = (seq, epoch = 'd1') => ({ epoch, seq });
const snapshot = (seq, status, records, epoch) => ({ ...state(status), records, order: at(seq, epoch) });

test('events newer than the snapshot are laid over it: the request and the waiting state show', () => {
   const feed = chatFeed();
   const opening = feed.begin('c');
   // The worker asks while the open is on its way; the snapshot was taken before. VI: Worker hỏi khi lời mở đang đi; snapshot chụp trước đó.
   feed.state('c', state('waiting'), at(11));
   feed.record('c', approval('pending'), at(12));
   const view = feed.end('c', opening, snapshot(10, 'working', [text('t1', 'hi')]));
   assert.equal(view.state.status, 'waiting');
   assert.deepEqual(view.records.map(({ id }) => id), ['t1', 'a1']);
   assert.equal(view.records[1].state, 'pending');
});

test('events older than the snapshot never bring back what it moved past', () => {
   const feed = chatFeed();
   const opening = feed.begin('c');
   // Still on their way when the open was sent; the snapshot already has the answer and the rest.
   // VI: Còn đang đi khi lời mở được gửi; snapshot đã có câu trả lời và trạng thái nghỉ.
   feed.state('c', state('waiting'), at(8));
   feed.record('c', approval('pending'), at(9));
   const view = feed.end('c', opening, snapshot(10, 'idle', [approval('cancelled')]));
   assert.equal(view.state.status, 'idle');
   assert.deepEqual(view.records, [approval('cancelled')]);
});

test('new records keep the order they were added in, each with its newest version', () => {
   const feed = chatFeed();
   const opening = feed.begin('c');
   feed.record('c', text('t1', 'one'), at(11));
   feed.record('c', text('t2', 'two'), at(12));
   feed.record('c', text('t1', 'one, longer'), at(13));
   const view = feed.end('c', opening, snapshot(10, 'working', []));
   assert.deepEqual(view.records, [text('t1', 'one, longer'), text('t2', 'two')]);
});

test('a long wait holds one version per record, and a failed open lets go of it', () => {
   const feed = chatFeed();
   const opening = feed.begin('c');
   for (let seq = 1; seq <= 1000; seq += 1) feed.record('c', text('t1', `word ${seq}`), at(seq));
   feed.state('c', state('working'), at(1001));
   assert.equal(feed.held('c'), 2);
   feed.fail('c', opening);
   assert.equal(feed.held('c'), 0);
   // Nothing is collected for a chat no open waits for. VI: Không giữ gì cho chat không có lời mở nào đang chờ.
   feed.record('c', text('t1', 'later'), at(1002));
   assert.equal(feed.held('c'), 0);
});

test('a chat closed while it opens stays closed', () => {
   const feed = chatFeed();
   const opening = feed.begin('c');
   feed.record('c', approval('pending'), at(11));
   feed.close('c');
   assert.equal(feed.held('c'), 0);
   assert.equal(feed.end('c', opening, snapshot(10, 'working', [])), undefined);
   // Opened again afterwards, it shows. VI: Mở lại sau đó thì hiện.
   const again = feed.begin('c');
   assert.equal(feed.end('c', again, snapshot(20, 'idle', [])).state.status, 'idle');
});

test('of two opens that come back in the wrong order, the older snapshot changes nothing', () => {
   const feed = chatFeed();
   const first = feed.begin('c');
   const second = feed.begin('c');
   feed.record('c', approval('pending'), at(15));
   const newer = feed.end('c', second, snapshot(20, 'idle', [approval('allowed')]));
   assert.equal(newer.records[0].state, 'allowed');
   assert.equal(feed.end('c', first, snapshot(10, 'working', [])), undefined);
   assert.equal(feed.held('c'), 0);
});

test('an unqueue read in the same chunk as the open reports first, yet its emptied queue stays', () => {
   const feed = chatFeed();
   const opening = feed.begin('c');
   // The daemon made the snapshot (10) with one queued message, then the unqueue's state (11), which arrived first.
   // VI: Daemon tạo snapshot (10) có một tin trong hàng đợi, rồi trạng thái của unqueue (11), cái này tới trước.
   feed.state('c', { ...state('working'), queued: [] }, at(11));
   const view = feed.end('c', opening, { ...snapshot(10, 'working', []), queued: [{ id: 'q', text: 'later' }] });
   assert.deepEqual(view.state.queued, []);
});

test("a restarted daemon numbers from the start again: its snapshot shows, and the stopped one's events are dropped", () => {
   const feed = chatFeed();
   feed.end('c', feed.begin('c'), snapshot(50, 'working', [], 'd1'));
   const opening = feed.begin('c');
   // Still on its way from the daemon that stopped, then the new daemon's own event.
   // VI: Còn đang đi từ daemon đã dừng, rồi sự kiện của chính daemon mới.
   feed.record('c', approval('pending'), at(60, 'd1'));
   feed.state('c', state('waiting'), at(60, 'd1'));
   feed.record('c', text('t2', 'new'), at(4, 'd2'));
   const view = feed.end('c', opening, snapshot(3, 'idle', [text('t1', 'old')], 'd2'));
   assert.equal(view.state.status, 'idle');
   assert.deepEqual(view.records.map(({ id }) => id), ['t1', 't2']);
   // And numbers of the new daemon are compared again. VI: Và số của daemon mới lại được so với nhau.
   assert.equal(feed.end('c', feed.begin('c'), snapshot(2, 'working', [], 'd2')), undefined);
});

test('a daemon from before numbering sends no places: everything that arrives is laid over, as before', () => {
   const feed = chatFeed();
   feed.end('c', feed.begin('c'), snapshot(50, 'working', []));
   const opening = feed.begin('c');
   feed.state('c', state('waiting'));
   feed.record('c', approval('pending'));
   const view = feed.end('c', opening, { ...state('working'), records: [text('t1', 'hi')] });
   assert.equal(view.state.status, 'waiting');
   assert.deepEqual(view.records.map(({ id }) => id), ['t1', 'a1']);
   // A later numbered snapshot is not held against the unnumbered one. VI: Snapshot có số sau đó không bị so với snapshot không số.
   assert.equal(feed.end('c', feed.begin('c'), snapshot(1, 'idle', [])).state.status, 'idle');
});

test('an event that arrives after the snapshot that already has it is stale', () => {
   const feed = chatFeed();
   assert.equal(feed.stale('c', at(5)), false, 'nothing is shown yet');
   const opening = feed.begin('c');
   feed.end('c', opening, snapshot(10, 'waiting', [approval('pending')]));
   // The state from before the request must not hide it again. VI: Trạng thái trước lúc hỏi không được giấu yêu cầu đi lần nữa.
   assert.equal(feed.stale('c', at(8)), true);
   assert.equal(feed.stale('c', at(10)), true);
   assert.equal(feed.stale('c', at(11)), false);
   // A new daemon counts from the start, and an old one does not count. VI: Daemon mới đếm lại từ đầu, và daemon cũ thì không đánh số.
   assert.equal(feed.stale('c', at(1, 'd2')), false);
   assert.equal(feed.stale('c', undefined), false);
   feed.close('c');
   assert.equal(feed.stale('c', at(8)), false);
});

test('a chat that goes on and on keeps its newest records only, as the daemon does, and drops them some hundreds at a time (DTD-2390)', () => {
   let list = [];
   const lengths = new Set();
   for (let n = 1; n <= 10_000; n++) {
      list = upsert(list, text(`t${n}`, 'words'));
      if (n > 3300) lengths.add(list.length);
      assert.equal(list.at(-1).id, `t${n}`);
   }
   assert.equal(Math.max(...lengths), 3300);
   assert.equal(Math.min(...lengths), 3000);
   const first = list[0].id;
   list = upsert(list, text('t10000', 'other words'));
   assert.equal(list[0].id, first);
   assert.equal(list.at(-1).text, 'other words');
});

test('a turn that is cut keeps the words that began it, and an ended one does not come back (DTD-2390)', () => {
   const user = (id, more) => ({ id, kind: 'user', text: id, ...more });
   const grow = (list) => {
      for (let n = 0; n < 4000; n++) list = upsert(list, text(`s${n}`, 'words'));
      return list;
   };
   const open = grow([user('u1'), { id: 'e1', kind: 'turn' }, user('u2'), user('j1', { joined: true })]);
   assert.deepEqual(open.filter(({ kind }) => kind !== 'text').map(({ id }) => id), ['u2']);
   assert.equal(open[0].id, 'u2');
   assert.equal(grow([user('u1'), { id: 'e1', kind: 'turn' }]).some(({ kind }) => kind !== 'text'), false);
});

const later = (ms) => new Promise((done) => setTimeout(done, ms));

test('events that may wait are shown together, the first at once and none lost or out of order', async () => {
   const shown = [];
   const coming = gathered((all) => shown.push(all), 80);
   coming.add('a1', true);
   assert.deepEqual(shown, [['a1']], 'the first after a rest does not wait');
   for (const one of ['b1', 'a2', 'c1']) coming.add(one, true);
   assert.equal(shown.length, 1);
   await later(200);
   assert.deepEqual(shown, [['a1'], ['b1', 'a2', 'c1']], 'all chats in one showing');
   coming.add('a3', true);
   coming.add('a4', true);
   coming.add('asks', false);
   assert.deepEqual(shown.slice(2), [['a3'], ['a4', 'asks']], 'a request takes what waits along, before it');
   await later(200);
   assert.equal(shown.length, 4, 'and nothing is shown twice');
   coming.add('a5', true);
   coming.add('a6', true);
   coming.flush();
   assert.deepEqual(shown.at(-1), ['a6']);
});

test('only the words and steps of a turn may wait', () => {
   const kinds = ['user', 'text', 'thinking', 'tool', 'approval', 'turn', 'notice', 'note', 'switch', 'orchestration'];
   assert.deepEqual(kinds.filter((kind) => mayWait({ kind })), ['text', 'thinking', 'tool']);
});
