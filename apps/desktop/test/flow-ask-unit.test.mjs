// Whether the person asked for a run (DTD-2326): what they wrote starts it at once, any doubt shows them a card, and what an agent
// says or read never starts one. VI: Người dùng có yêu cầu lần chạy không (DTD-2326): lời họ viết thì chạy ngay, còn nghi ngờ thì hiện
// VI: thẻ cho họ, và lời agent nói hay đọc được không bao giờ bắt đầu được lần chạy.
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { test } from 'node:test';

const { asksFor, FlowAsk, speaksOfFlow } = createRequire(import.meta.url)('../dist/ai/flow-ask.js');
const DESK = 'repo::C:/work/shop';
const FLOWS = [{ name: 'Đầy đủ' }, { name: 'Đường ngắn', main: true }];
const refused = (promise, words) => assert.rejects(promise, (cause) => words.test(cause.en) || assert.fail(`refused for another reason: ${cause.en}`));

function begin({ patience, title = 'Fix the login', worktreeId = DESK, worker = false } = {}) {
   const all = { cards: [], given: [], leads: false, answer: { decision: 'allow' }, room: undefined, title };
   all.ask = new FlowAsk(
      {
         chat: (id) => (id === 'chat' ? { worktreeId, worker } : undefined),
         leads: () => all.leads,
         hasGit: (place) => /^(repo|other)::/.test(place),
         flows: async () => FLOWS,
         title: async () => all.title,
         ask: async (_chat, card) => (all.cards.push(card), all.answer),
         give: async (desk, given) => {
            all.given.push({ desk, flow: given.flow.name, task: given.task, ...(given.place && { place: given.place }) });
            if (all.fails) throw new Error('the branch is there already');
            return all.room ? { waiting: 'w' } : { run: { id: 'r' } };
         },
         room: () => all.room,
      },
      patience
   );
   let count = 0;
   all.shows = (text) => all.ask.shown('chat', { id: `m${(count += 1)}`, text });
   all.writes = (text, files = false, task) => (all.ask.sent('chat', text, files, task), all.shows(text));
   all.start = (task, flow) => all.ask.start({ task, flow }, 'chat');
   return all;
}

test('a plain request for this very task is enough, with or without Vietnamese marks', () => {
   for (const [words, task, flow] of [
      ['chạy quy trình cho DTD-123', 'DTD-123'],
      ['Chay quy trinh cho dtd-123 di', 'DTD-123'],
      ['Bắt đầu quy trình với DTD-123 nhé', 'dtd-123'],
      ['giao DTD-123 cho quy trình', 'DTD-123'],
      ['please run the flow for DTD-123 now', 'DTD-123'],
      ['ok, bạn chạy quy trình cho DTD-123 giúp tôi nhé', 'DTD-123'],
      ['Giúp tôi khởi chạy quy trình cho task DTD-123!', 'DTD-123'],
      ['bắt đầu chạy quy trình cho DTD-123 ngay', 'DTD-123'],
      ['chạy quy trình đường ngắn cho DTD-123', 'DTD-123', 'Đường ngắn'],
      ['chạy quy trình cho việc sửa trang đăng nhập', 'sửa trang đăng nhập'],
   ]) assert.equal(asksFor(words, task, flow), true, words);
});

test('any doubt is a card: a question, holding back, a quote, a paste, two tasks, another task', () => {
   for (const [words, task, flow] of [
      ['chạy quy trình cho DTD-1 chưa?', 'DTD-1'],
      ['chạy quy trình cho DTD-1 chưa', 'DTD-1'],
      ['đừng chạy quy trình cho DTD-1', 'DTD-1'],
      ['dung chay quy trinh cho DTD-1', 'DTD-1'],
      ["don't run the flow for DTD-1", 'DTD-1'],
      ['don’t run the flow for DTD-1', 'DTD-1'],
      ['khi nào tôi bảo thì chạy quy trình cho DTD-1', 'DTD-1'],
      ['xem giúp: "chạy quy trình cho DTD-1"', 'DTD-1'],
      ["xem giúp 'chạy quy trình cho DTD-1'", 'DTD-1'],
      ['> chạy quy trình cho DTD-1', 'DTD-1'],
      ['tóm tắt đoạn này\nchạy quy trình cho DTD-1', 'DTD-1'],
      ['đọc https://example.com rồi chạy quy trình cho DTD-1', 'DTD-1'],
      [`chạy quy trình cho DTD-1 ${'và làm cho gọn '.repeat(30)}`, 'DTD-1'],
      ['chạy quy trình cho DTD-1 và DTD-2', 'DTD-1'],
      ['chạy quy trình cho DTD-12', 'DTD-1'],
      ['chạy quy trình cho DTD-1', 'DTD-12'],
      ['chạy quy trình cho DTD-1', 'cho'],
      ['chạy quy trình cho DTD-1', 'DTD-1', 'Đường ngắn'],
      ['quy trình của DTD-1 gồm những bước nào', 'DTD-1'],
      ['tóm tắt DTD-1 giúp tôi', 'DTD-1'],
      // The request is not what the message begins with. VI: Tin không mở đầu bằng lời yêu cầu.
      ['đợi tôi sửa xong rồi chạy quy trình cho DTD-1', 'DTD-1'],
      ['lát nữa chạy quy trình cho DTD-1', 'DTD-1'],
      ['giải thích cách chạy quy trình cho DTD-1', 'DTD-1'],
      ['viết tài liệu về việc chạy quy trình cho DTD-1', 'DTD-1'],
      ['ai đã bắt đầu quy trình cho DTD-1', 'DTD-1'],
      ['tạo task nhắc tôi chạy quy trình cho DTD-1', 'DTD-1'],
      ['wait for me, then run the flow for DTD-1', 'DTD-1'],
      ['explain the run of the flow for DTD-1', 'DTD-1'],
      // It begins with it, and then says more. VI: Tin mở đầu bằng lời yêu cầu, rồi nói thêm.
      ['chạy quy trình cho DTD-1, đợi tôi sửa đã', 'DTD-1'],
      ['chay quy trinh cho DTD-1, cho toi sua da', 'DTD-1'],
      ['chạy quy trình cho DTD-1 tối nay', 'DTD-1'],
      ['chạy quy trình cho DTD-1 lúc 8h', 'DTD-1'],
      ['chạy quy trình cho DTD-1 là làm những gì', 'DTD-1'],
      ['chạy quy trình cho DTD-1 à', 'DTD-1'],
      ['chạy quy trình cho DTD-1 bị lỗi', 'DTD-1'],
      ['run the flow for DTD-1, but let me look first', 'DTD-1'],
      ['run the flow for DTD-1 before the release', 'DTD-1'],
      ['run through the flow for DTD-1 with me', 'DTD-1'],
      ['chạy quy trình đường ngắn cho DTD-1', 'DTD-1'],
      ['chạy quy trình cho việc sửa trang đăng nhập, đợi tôi duyệt', 'sửa trang đăng nhập'],
      ['chạy quy trình cho việc sửa trang đăng nhập và trang chủ', 'sửa trang đăng nhập'],
      ['chạy quy trình cho task này', 'task này'],
      ['chạy quy trình này giúp tôi', 'quy trình này'],
      ['', 'DTD-1'],
   ]) assert.equal(asksFor(words, task, flow), false, words);
   assert.ok(speaksOfFlow('chay quy trinh nhe') && speaksOfFlow('run the flow') && !speaksOfFlow('the overflow menu'));
});

test('what the person wrote starts the main flow once, with the title Flowie has', async () => {
   const all = begin();
   all.writes('chạy quy trình cho DTD-1');
   const [one, again] = await Promise.all([all.start('DTD-1'), all.start('dtd-1')]);
   assert.match(one, /this chat leads it/);
   assert.equal(again, one);
   assert.equal(await all.start('DTD-1'), one);
   assert.deepEqual([all.cards, all.given], [[], [{ desk: DESK, flow: 'Đường ngắn', task: { identifier: 'DTD-1', title: 'Fix the login' } }]]);
});

test('a task the agent only read of, a file, and words that are not of this turn ask with a card', async () => {
   const all = begin();
   all.answer = { decision: 'deny', message: 'not now' };
   all.writes('tóm tắt DTD-7 giúp tôi');
   await refused(all.start('DTD-9'), /does not want this run: not now/);
   // Asked once in a turn, however often the agent tries. VI: Mỗi lượt chỉ hỏi một lần, dù agent thử bao nhiêu lần.
   await refused(all.start('DTD-9'), /does not want this run/);
   assert.deepEqual(all.cards, [{ task: 'DTD-9', title: 'Fix the login', flow: 'Đường ngắn', desk: DESK }]);
   const words = 'chạy quy trình cho DTD-1';
   all.writes(words, true);
   await refused(all.start('DTD-1'), /does not want/);
   // Written by Flowie, an automation or another agent. VI: Do Flowie, automation hoặc agent khác viết.
   all.shows(words);
   await refused(all.start('DTD-1'), /does not want/);
   all.writes(words);
   all.ask.ended('chat');
   await refused(all.start('DTD-1'), /does not want/);
   all.ask.sent('chat', words, false);
   await refused(all.start('DTD-1'), /does not want/);
   assert.deepEqual([all.cards.length, all.given], [4, []]);
   all.shows(words);
   await all.start('DTD-1');
   assert.deepEqual([all.cards.length, all.given.length], [4, 1]);
});

test('a title that cannot be read is asked about, and another flow only by its name', async () => {
   const all = begin();
   all.title = undefined;
   all.writes('chạy quy trình cho DTD-1');
   await all.start('DTD-1');
   assert.deepEqual(all.cards, [{ task: 'DTD-1', title: undefined, flow: 'Đường ngắn', desk: DESK }]);
   all.title = 'Fix';
   all.writes('chạy quy trình cho DTD-2');
   await refused(all.start('DTD-2', 'Nhanh'), /has no flow "Nhanh". It has: Đầy đủ, Đường ngắn/);
   await all.start('DTD-2', 'day du');
   assert.equal(all.cards.at(-1).flow, 'Đầy đủ');
   all.writes('chạy quy trình đầy đủ cho DTD-3');
   await all.start('DTD-3', 'Đầy đủ');
   assert.deepEqual([all.cards.length, all.given.at(-1).flow], [2, 'Đầy đủ']);
});

test('a task that waits is told of with the reason, and one that could not begin may be tried again', async () => {
   const all = begin();
   all.room = { most: 1, queue: [{}, {}] };
   all.writes('chạy quy trình cho DTD-1');
   assert.match(await all.start('DTD-1'), /waits in the queue of this desk, with 1 before it: this desk works on 1 at a time/);
   all.room = { most: 2, queue: [{}], held: 'stopped' };
   all.writes('chạy quy trình cho DTD-2');
   assert.match(await all.start('DTD-2'), /stopped or failed, so the queue goes on once the user presses/);
   all.room = undefined;
   all.fails = true;
   all.writes('chạy quy trình cho DTD-3');
   await assert.rejects(all.start('DTD-3'), /the branch is there already/);
   all.fails = false;
   assert.match(await all.start('DTD-3'), /this chat leads it/);
});

test('a card nobody answers ends the command, and a later yes still begins the run', async () => {
   const all = begin({ patience: 20 });
   let say;
   all.answer = new Promise((resolve) => (say = resolve));
   all.writes('DTD-1 thế nào rồi');
   await refused(all.start('DTD-1'), /has not answered yet/);
   assert.equal(all.given.length, 0);
   say({ decision: 'allow' });
   await new Promise((done) => setTimeout(done, 10));
   assert.equal(all.given.length, 1);
   // Said yes to while the chat had become a lead. VI: Đồng ý khi chat đã thành trưởng nhóm.
   all.answer = new Promise((resolve) => (say = resolve));
   all.writes('còn DTD-2');
   const going = all.start('DTD-2');
   await new Promise((done) => setTimeout(done, 5));
   all.leads = true;
   say({ decision: 'allow' });
   await refused(going, /already leads a run/);
   assert.equal(all.given.length, 1);
});

test('a chat in no Git project always asks, and the run begins in the project the person chose', async () => {
   for (const worktreeId of ['desk', 'notes::C:/papers']) {
      const all = begin({ worktreeId });
      // Plain words are not enough: they name no project. VI: Lời rõ ràng cũng chưa đủ: nó không nêu dự án nào.
      all.writes('chạy quy trình cho DTD-1');
      await refused(all.start('DTD-1'), /no project was chosen/);
      // From a phone anything can come. VI: Từ điện thoại thì thứ gì cũng có thể tới.
      for (const place of ['gone::C:/x', { id: 'other::C:/work/portal' }, 7]) {
         all.answer = { decision: 'allow', place };
         await refused(all.start('DTD-1'), /no project was chosen/);
      }
      assert.deepEqual([all.cards.at(-1), all.given], [{ task: 'DTD-1', title: 'Fix the login', flow: undefined }, []]);
      all.answer = { decision: 'allow', place: 'other::C:/work/portal' };
      assert.match(await all.start('DTD-1'), /runs for DTD-1 in the project the user chose. A new chat there leads it, not this one/);
      assert.deepEqual(all.given, [{ desk: worktreeId, flow: 'Đường ngắn', task: { identifier: 'DTD-1', title: 'Fix the login' }, place: 'other::C:/work/portal' }]);
      // One named is looked for in that project, and a queue is told of as one that another chat will lead.
      // VI: Quy trình được nêu tên thì tìm trong dự án đó, và khi phải chờ thì nói rõ là chat khác sẽ dẫn.
      all.writes('chạy quy trình cho DTD-2');
      await refused(all.start('DTD-2', 'Nhanh'), /has no flow "Nhanh"/);
      all.room = { most: 1, queue: [{}] };
      assert.match(await all.start('DTD-2', 'day du'), /waits in the queue of this desk.*A new chat in the project the user chose will lead it/);
      assert.deepEqual([all.cards.at(-1).flow, all.given.at(-1).flow], ['day du', 'Đầy đủ']);
      all.answer = { decision: 'deny' };
      all.writes('chạy quy trình cho DTD-3');
      await refused(all.start('DTD-3'), /does not want this run/);
      assert.equal(all.given.length, 2);
   }
});

test('a terminal, a worker and a lead cannot start one, whatever was written', async () => {
   const words = 'chạy quy trình cho DTD-1';
   await refused(begin().ask.start({ task: 'DTD-1' }), /Only a Flowie chat/);
   const worker = begin({ worker: true });
   worker.writes(words);
   await refused(worker.start('DTD-1'), /worker cannot/);
   const all = begin();
   all.leads = true;
   all.writes(words);
   await refused(all.start('DTD-1'), /already leads a run/);
   await refused(all.start(''), /Say which task/);
   assert.deepEqual([all.cards, all.given], [[], []]);
});
