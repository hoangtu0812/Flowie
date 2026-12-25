// Group chats without the app (DTD-1874): the real Rooms and Orchestration over stand-in chats. Making a room, `@` routing,
// the limit on hand-overs, Stop, leaving, workers after a conversation closed, and a daemon that starts again.
// VI: Group chat không cần app (DTD-1874): Rooms và Orchestration thật chạy trên chat giả. Tạo phòng, định tuyến `@`, giới hạn
// VI: chuyển việc, Stop, rời phòng, worker sau khi cuộc trò chuyện đóng, và daemon khởi động lại.
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync } from 'node:fs';
import { mkdtemp, realpath, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { after, before, test } from 'node:test';
import { build } from 'esbuild';
import { until } from './wait.mjs';

let folder;
let lib;
before(async () => {
   folder = await realpath(await mkdtemp(join(tmpdir(), 'flowie-rooms-unit-')));
   const outfile = join(folder, 'rooms.mjs');
   await build({
      stdin: { contents: "export * from './src/ai/rooms'; export * from './src/ai/turn'; export { Orchestration } from './src/ai/orchestration';", resolveDir: process.cwd(), loader: 'ts' },
      bundle: true,
      format: 'esm',
      platform: 'node',
      outfile,
      logLevel: 'silent',
      banner: { js: "import { createRequire } from 'node:module'; const require = createRequire(import.meta.url);" },
   });
   lib = await import(pathToFileURL(outfile).href);
});
// Writes still waiting go first, as the folder they go to is about to be removed. VI: Ghi nốt những gì còn chờ trước, vì thư mục của chúng sắp bị xoá.
const made = [];
after(() => {
   for (const rooms of made) rooms.flush();
   return rm(folder, { recursive: true, force: true });
});

const settle = () => new Promise((resolve) => setTimeout(resolve, 30));

// A daemon over `store` (what outlives it): bots, each with a Home Chat, and chats that take one message at a time. `said`
// lists what reached the agents. VI: Một daemon trên `store` (những gì sống lâu hơn nó): các bot, mỗi bot một Home Chat, và các chat
// VI: mỗi lần nhận một tin. `said` liệt kê những gì đã tới agent.
function daemon(store) {
   const chats = new Map();
   const said = [];
   const stopped = [];
   let rooms, run;
   const bots = () => store.bots;
   const record = (chatId, one) => {
      chats.get(chatId).records.push(one);
      run.recordAdded(chatId, one);
      rooms.recordAdded(chatId, one);
   };
   const publish = (chatId, status) => {
      const chat = chats.get(chatId);
      if (!chat) return;
      chat.status = status;
      rooms.chatChanged(chatId, { status });
      run.chatChanged(chatId, { status });
   };
   const open = (chatId) => void (chats.has(chatId) || chats.set(chatId, { status: 'idle', records: [...(store.journals?.get(chatId) ?? [])], queue: [] }));
   const deliver = (chatId, { card, text, done }) => {
      record(chatId, card);
      said.push({ chatId, text });
      publish(chatId, 'working');
      done?.(true);
   };
   const notify = async (chatId, card, text, done) => {
      const chat = chats.get(chatId);
      if (!chat) throw new Error('This chat is not open.');
      if (chat.status === 'idle' || chat.status === 'failed') deliver(chatId, { card, text, done });
      else chat.queue.push({ card, text, done });
   };
   const finish = (chatId, turn) => {
      record(chatId, { kind: 'turn', id: Math.random().toString(), ms: 1, isError: false, at: 1, ...turn });
      publish(chatId, 'idle');
      const next = chats.get(chatId)?.queue.shift();
      if (next) deliver(chatId, next);
   };
   const stop = async (chatId) => {
      stopped.push(chatId);
      const chat = chats.get(chatId);
      for (const { done } of chat.queue.splice(0)) done?.(false);
      if (chat.status === 'working') finish(chatId, { isError: true, error: 'Interrupted by the user.' });
   };
   // What a closed chat leaves is its journal, as on disk (chat.ts `recordsOf`). VI: Chat đã đóng để lại journal, như trên đĩa (`recordsOf` trong chat.ts).
   const journals = (store.journals ??= new Map());
   const closeChat = (chatId) => {
      if (chats.has(chatId)) journals.set(chatId, chats.get(chatId).records);
      chats.delete(chatId);
      run.chatClosed(chatId);
   };
   const openBot = async (chatId) => void (bots().some((bot) => bot.chats.some((one) => one.chatId === chatId && !one.ended)) && open(chatId));
   run = new lib.Orchestration(
      store.orchestration,
      {
         settings: () => ({ enabled: true, depth: 2, autoClose: false, coordinatorApproves: false }),
         ask: async (method, [id] = []) => (method === 'worktree.show' ? { id, name: id, path: id } : { id: 'r::/w1', name: 'w1', path: '/w1' }),
         openChat: open,
         message: async () => {},
         notify,
         note: () => {},
         closeChat: (chatId) => chats.delete(chatId),
         chatAgent: (chatId) => (chats.has(chatId) ? 'claude' : undefined),
         turnOf: () => ({ reply: '', failed: false }),
         typeInto() {},
         emit() {},
         bots,
         openBot,
         roomOf: (chatId) => rooms.mailOf(chatId),
         stopped: (root) => rooms.stopped(root),
         reached: (...given) => rooms.reached(...given),
      },
      60_000,
      { quiet: 10, wake: 10 }
   );
   rooms = new lib.Rooms(store.rooms, {
      bots,
      newChat: (botId, title) => {
         const chatId = `${botId}-room-${(store.made += 1)}`;
         bots().find(({ id }) => id === botId).chats.push({ chatId, title, kind: 'room' });
         return chatId;
      },
      closeChat: (botId, chatId) => {
         const bot = bots().find(({ id }) => id === botId);
         run.moveHome(chatId, bot.homeChatId);
         bot.chats.find((one) => one.chatId === chatId).ended = true;
         closeChat(chatId);
      },
      // `store.lost` names sessions that are no longer saved. VI: `store.lost` là các phiên không còn được lưu.
      reopenChat: (botId, chatId, used) => {
         const chat = bots().find(({ id }) => id === botId).chats.find((one) => one.chatId === chatId);
         if (!chat || (used && store.lost?.has(chatId))) return false;
         delete chat.ended;
         return true;
      },
      open: openBot,
      notify: (chatId, card, text) => notify(chatId, card, text),
      stop,
      stateOf: (chatId) => chats.get(chatId),
      recordsOf: (chatId) => chats.get(chatId)?.records ?? journals.get(chatId) ?? [],
      rootOf: (chatId) => run.chainOf(chatId)?.root,
      stopChain: (root) => run.stopChain(root),
      changed() {},
   });
   made.push(rooms);
   run.restored();
   for (const { homeChatId } of bots()) open(homeChatId);
   return {
      rooms,
      run,
      chats,
      said,
      stopped,
      // The bot's turn in a chat ends with these last words. VI: Lượt của bot trong một chat kết thúc với những lời cuối này.
      reply: async (chatId, text, ...steps) => {
         for (const step of steps) record(chatId, { kind: 'tool', id: step, name: 'Bash', input: { command: step }, done: true });
         record(chatId, { kind: 'text', id: Math.random().toString(), text, done: true });
         finish(chatId, {});
         await settle();
      },
      fail: async (chatId, error, ...said) => {
         for (const text of said) record(chatId, { kind: 'text', id: text, text, done: true });
         finish(chatId, { isError: true, error });
         await settle();
      },
      heard: (chatId) => said.filter((one) => one.chatId === chatId).map(({ text }) => text),
   };
}

async function room(names = ['Nunu', 'Mimi', 'Ben'], options = {}) {
   const id = Math.random().toString(36).slice(2);
   const store = {
      rooms: join(folder, `rooms-${id}.json`),
      orchestration: join(folder, `orchestration-${id}.json`),
      made: 0,
      bots: [...names, 'Outsider'].map((name) => ({ id: name.toLowerCase(), name, folder: name.toLowerCase(), homeChatId: `${name.toLowerCase()}-home`, chats: [{ chatId: `${name.toLowerCase()}-home`, kind: 'home' }] })),
   };
   const one = daemon(store);
   const made = one.rooms.create({ name: 'Release', members: names.map((name) => name.toLowerCase()), ...options });
   const talk = made.talks[0];
   const chat = (name) => talk.chats[name.toLowerCase()];
   const post = async (text) => {
      const { id: root } = one.rooms.post(made.id, talk.id, text);
      await settle();
      return root;
   };
   const posts = () => one.rooms.posts(made.id, talk.id).map(({ name, text, error }) => `${name ?? 'owner'}: ${text || `(${error})`}`);
   return { ...one, store, id: made.id, talk, chat, post, posts, root: (root) => one.rooms.posts(made.id, talk.id).find((one) => one.id === root) };
}

test('a mention is a whole name, the longest one, in any case, and never inside code', () => {
   const members = ['Soát', 'Soát PR', 'Ben'].map((name) => ({ name }));
   const names = (text) => lib.mentionsIn(text, members).map(({ name }) => name);
   assert.deepEqual(names('Nhờ @soát pr xem, rồi **@Ben** chạy.'), ['Soát PR', 'Ben']);
   assert.deepEqual(names('Nhờ (@Soát) xem'), ['Soát']);
   assert.deepEqual(names('mail a@Ben, @Benny, src/@Ben/x, `@Ben` and\n```\n@Ben\n```'), []);
   assert.deepEqual(lib.paragraphsOf('one\ntwo\n\n```\na\n\nb\n```\nthree\n\n\nfour'), ['one\ntwo', '```\na\n\nb\n```\nthree', 'four']);
});

test('what an agent said last is what follows its last step', () => {
   const say = (text, more) => ({ kind: 'text', id: text, text, ...more });
   assert.equal(lib.lastWords([say('old'), { kind: 'turn' }, say('Let me look.'), { kind: 'tool' }, say('Done.'), say('sub', { parent: 't' }), say('Bye.')]), 'Done.\n\nBye.');
   assert.equal(lib.lastWords([say('Started it.'), { kind: 'tool' }]), 'Started it.');
   assert.equal(lib.lastWords([say('old'), { kind: 'turn' }, { kind: 'tool' }]), '');
});

test('a room needs a name and two bots with names of their own, and each member gets a session apart from its Home Chat', async () => {
   const one = await room();
   assert.throws(() => one.rooms.create({ name: ' ', members: ['nunu', 'ben'] }), /name/);
   assert.throws(() => one.rooms.create({ name: 'x', members: ['nunu', 'nunu'] }), /two bots/);
   assert.throws(() => one.rooms.create({ name: 'x', members: ['nunu', 'nobody'] }), /no such bot/);
   assert.throws(() => one.rooms.create({ name: 'x', members: ['nunu', 'ben'], answers: 'one', one: 'mimi' }), /bot of this room/);
   one.store.bots.push({ ...one.store.bots[0], id: 'twin', name: 'NUNU' });
   assert.throws(() => one.rooms.create({ name: 'x', members: ['nunu', 'twin'] }), /already has a bot named NUNU/);
   assert.throws(() => one.rooms.mayRename('ben', 'mimi'), /already has a bot with this name/);
   assert.doesNotThrow(() => one.rooms.mayRename('ben', 'Benny'));
   const chats = ['Nunu', 'Mimi', 'Ben'].map(one.chat);
   assert.equal(new Set([...chats, 'nunu-home', 'mimi-home', 'ben-home']).size, 6);
   const { id } = one.rooms.newTalk(one.id);
   const [first, second] = one.rooms.list()[0].talks;
   assert.equal(second.id, id);
   assert.equal(Object.values(second.chats).some((chat) => Object.values(first.chats).includes(chat)), false, 'another conversation, other sessions');
});

test('a post goes to the bots it names, else to the first; to one bot; or to all', async () => {
   const one = await room();
   const woken = () => [...new Set(one.said.splice(0).map(({ chatId }) => chatId.split('-')[0]))];
   await one.post('Look at this');
   assert.deepEqual(woken(), ['nunu']);
   await one.reply(one.chat('Nunu'), 'ok');
   await one.post('@Ben and @mimi look');
   assert.deepEqual(woken(), ['mimi', 'ben']);
   await one.reply(one.chat('Ben'), 'ok');
   await one.reply(one.chat('Mimi'), 'ok');
   one.rooms.update(one.id, { answers: 'one', one: 'mimi' });
   await one.post('@Ben too');
   assert.deepEqual(woken(), ['mimi', 'ben']);
   await one.reply(one.chat('Ben'), 'ok');
   await one.reply(one.chat('Mimi'), 'ok');
   one.rooms.update(one.id, { answers: 'all' });
   await one.post('Everyone');
   assert.deepEqual(woken(), ['nunu', 'mimi', 'ben']);
});

test('`@` in a reply wakes that member with its paragraph, what it missed, and the result stays under the post', async () => {
   const one = await room();
   const root = await one.post('@Nunu fix the column');
   assert.match(one.heard(one.chat('Nunu'))[0], /your owner posted in the group chat "Release"\. Members: Nunu \(you\), Mimi, Ben\.[\s\S]*What your owner wrote:\n@Nunu fix the column$/);
   await one.reply(one.chat('Nunu'), 'Fixed it.\n\n@Ben run the tests at 944 px.\n\nNothing else.');
   const [asked] = one.heard(one.chat('Ben'));
   assert.match(asked, /Nunu named you in the group chat/);
   assert.match(asked, /<<< Your owner\n@Nunu fix the column\n>>>/);
   assert.match(asked, /What Nunu asks of you\.[^\n]*\n@Ben run the tests at 944 px\.$/);
   assert.deepEqual(one.rooms.list()[0].talks[0].open, [{ botId: 'ben', root }]);
   assert.equal(one.rooms.goesOn(one.chat('Nunu')), true);
   await one.reply(one.chat('Ben'), 'All 5 pass. @Mimi write the changelog line.');
   await one.reply(one.chat('Mimi'), 'Written.');
   assert.deepEqual(one.posts(), ['owner: @Nunu fix the column', 'Nunu: Fixed it.\n\n@Ben run the tests at 944 px.\n\nNothing else.', 'Ben: All 5 pass. @Mimi write the changelog line.', 'Mimi: Written.']);
   assert.equal(one.rooms.posts(one.id, one.talk.id).every((post) => post.root === root), true);
   assert.equal(one.root(root).hops, 2);
   assert.equal(one.rooms.goesOn(one.chat('Mimi')), false);
   assert.deepEqual(one.heard('ben-home'), [], 'nothing reached a Home Chat');
   assert.match(one.rooms.list()[0].talks[0].title, /^fix the column$/);
});

test('mail inside a room goes to its members there, counts as a hand-over, and `@` does not wake the same bot again', async () => {
   const one = await room();
   const root = await one.post('@Nunu go');
   const as = { chatId: one.chat('Nunu') };
   await assert.rejects(one.run.run('send', { to: 'bot:Outsider', text: 'hi' }, as), /Outsider is not in the group chat Release\. Its other members: Mimi, Ben/);
   const { request } = await one.run.run('send', { to: 'bot:Ben', type: 'question', text: 'Is dev up?' }, as);
   await one.reply(one.chat('Nunu'), 'Asked @Ben about dev.');
   assert.equal(one.heard(one.chat('Ben')).length, 1);
   assert.match(one.heard(one.chat('Ben'))[0], /Question from bot Nunu:\n\nIs dev up\?/);
   assert.deepEqual(one.rooms.posts(one.id, one.talk.id)[1].woke, [{ botId: 'ben', name: 'Ben' }]);
   assert.equal(one.root(root).hops, 1);
   await one.run.run('reply', { id: request, text: 'Yes.' }, { chatId: one.chat('Ben') });
   await one.reply(one.chat('Ben'), 'Told @Nunu that dev is up.');
   assert.equal(one.heard(one.chat('Nunu')).length, 2, 'the answer, and no second turn for the mention');
   assert.match(one.heard(one.chat('Nunu'))[1], /Answer from bot Ben:\n\nYes\./);
   assert.equal(one.root(root).hops, 1, 'an answer passes no work on');
});

test('five hand-overs for one post, whoever makes them; a paused bot is not woken; a failed turn says so', async () => {
   const one = await room();
   const root = await one.post('@Nunu go');
   for (const [from, to] of [['Nunu', 'Ben'], ['Ben', 'Nunu'], ['Nunu', 'Ben'], ['Ben', 'Nunu'], ['Nunu', 'Ben']]) await one.reply(one.chat(from), `@${to} your turn`);
   assert.equal(one.root(root).hops, 5);
   await assert.rejects(one.run.run('send', { to: 'bot:Mimi', type: 'question', text: 'x' }, { chatId: one.chat('Ben') }), /passed this on 5 times/);
   const before = one.said.length;
   await one.reply(one.chat('Ben'), '@Nunu once more');
   assert.equal(one.said.length, before);
   assert.deepEqual(one.rooms.posts(one.id, one.talk.id).at(-1).woke, [{ botId: 'nunu', name: 'Nunu', refused: 'hops' }]);
   assert.equal(one.rooms.goesOn(one.chat('Ben')), false);

   one.store.bots[2].active = false;
   const again = await one.post('@Nunu again');
   assert.equal(one.root(again).hops, 0, 'a new post counts from nothing');
   await one.reply(one.chat('Nunu'), '@Ben look');
   assert.deepEqual(one.rooms.posts(one.id, one.talk.id).at(-1).woke, [{ botId: 'ben', name: 'Ben', refused: 'paused' }]);
   await one.post('@Mimi go');
   await one.fail(one.chat('Mimi'), 'Usage limit reached');
   assert.equal(one.posts().at(-1), 'Mimi: (Usage limit reached)');
   assert.deepEqual(one.rooms.list()[0].talks[0].open, []);
});

test('[quiet] posts nothing, and a post for a bot at work waits for its turn to end', async () => {
   const one = await room();
   await one.post('@Nunu first');
   await one.post('@Nunu second');
   assert.equal(one.heard(one.chat('Nunu')).length, 1);
   await one.reply(one.chat('Nunu'), '[quiet]');
   assert.equal(one.heard(one.chat('Nunu')).length, 2);
   await one.reply(one.chat('Nunu'), 'Did the second.');
   assert.deepEqual(one.posts(), ['owner: @Nunu first', 'owner: @Nunu second', 'Nunu: Did the second.']);
});

test('Stop ends the whole chain: turns, waiting work, workers and late mail, also after the daemon starts again', async () => {
   const one = await room();
   const root = await one.post('@Nunu @Mimi go');
   const { worker } = await one.run.run('worker.start', { task: 'Build' }, { chatId: one.chat('Nunu') });
   const started = one.run.workers()[0];
   await one.run.run('send', { to: 'bot:Mimi', type: 'question', text: 'Ready?' }, { chatId: one.chat('Nunu') });
   one.rooms.stop(one.id, one.talk.id, root);
   await settle();
   assert.deepEqual(one.stopped.sort(), [one.chat('Mimi'), one.chat('Nunu')].sort());
   assert.deepEqual(one.root(root).stopped, ['nunu', 'mimi']);
   assert.equal(started.status, 'ended');
   assert.equal(one.run.requests()[0].status, 'unanswered');
   const before = one.said.length;
   const late = async (daemon) => {
      await daemon.run.run('worker.done', { id: worker.id, summary: 'Built it.' }, { chatId: started.chatId });
      await settle();
   };
   await late(one);
   await assert.rejects(one.run.run('send', { to: 'bot:Ben', text: 'x' }, { chatId: one.chat('Nunu') }), /owner stopped this request/);
   assert.equal(one.said.length, before, 'nobody was woken');
   assert.deepEqual(one.posts(), ['owner: @Nunu @Mimi go'], 'and nothing more was posted');

   const next = daemon(one.store);
   assert.equal(next.rooms.stopped(root), true);
   await late(next);
   assert.deepEqual(next.said, []);
   // A new post is work of its own; what is late from the stopped one stays out of it. VI: Bài mới là việc riêng; thư muộn của bài đã dừng không chen vào.
   next.rooms.post(one.id, one.talk.id, '@Nunu fresh');
   await settle();
   await late(next);
   await next.reply(one.chat('Nunu'), 'Fresh start.');
   assert.equal(next.said.length, 1);
   assert.equal(next.rooms.posts(one.id, one.talk.id).at(-1).text, 'Fresh start.');
});

test('stopping one post leaves the other going, and a turn that would go on for the stopped one is stopped at once', async () => {
   const one = await room();
   const first = await one.post('@Nunu first');
   const second = await one.post('@Ben second');
   const third = await one.post('@Nunu third');
   one.rooms.stop(one.id, one.talk.id, first);
   await settle();
   assert.deepEqual(one.stopped, [one.chat('Nunu')]);
   assert.match(one.heard(one.chat('Nunu')).at(-1), /@Nunu third$/, 'the post that waited has its turn');
   assert.deepEqual(one.rooms.list()[0].talks[0].open.map(({ root }) => root).sort(), [second, third].sort());
   one.rooms.stop(one.id, one.talk.id, third);
   await settle();
   const before = one.stopped.length;
   one.rooms.chatChanged(one.chat('Nunu'), { status: 'working' });
   assert.equal(one.stopped.length, before + 1);
   assert.deepEqual(one.root(third).stopped, ['nunu']);
});

test('a bot that leaves keeps its Home Chat and can no longer write in the room; one that joins hears what was said', async () => {
   const one = await room();
   await one.post('@Nunu go');
   const left = one.chat('Nunu');
   one.rooms.update(one.id, { members: ['mimi', 'ben', 'outsider'] });
   await settle();
   assert.equal(one.chats.has(left), false);
   assert.equal(one.chats.has('nunu-home'), true);
   assert.equal(one.store.bots[0].chats.find(({ kind }) => kind === 'home').ended, undefined);
   await assert.rejects(one.run.run('send', { to: 'bot:Ben', text: 'x' }, { chatId: left }), /no longer in this group chat/);
   assert.deepEqual(one.rooms.list()[0].talks[0].open, []);
   await one.post('@Outsider catch up');
   assert.match(one.heard(one.talk.chats.outsider)[0], /<<< Your owner\n@Nunu go\n>>>/);
   // Removed from Flowie altogether. VI: Bị xoá hẳn khỏi Flowie.
   one.rooms.update(one.id, { answers: 'one', one: 'ben' });
   one.rooms.botRemoved('ben');
   assert.deepEqual([one.rooms.list()[0].members, one.rooms.list()[0].answers], [['mimi', 'outsider'], 'mentioned']);
});

test("a member's worker reports to its Home Chat once the conversation closed or the room was deleted", async () => {
   for (const close of [(one) => one.rooms.closeTalk(one.id, one.talk.id), (one) => one.rooms.remove(one.id)]) {
      const one = await room();
      await one.post('@Nunu go');
      await one.run.run('worker.start', { task: 'Build' }, { chatId: one.chat('Nunu') });
      const [worker] = one.run.workers();
      close(one);
      await settle();
      assert.equal(worker.status, 'running');
      await one.run.run('worker.done', { summary: 'Built it.' }, { chatId: worker.chatId });
      await settle();
      assert.match(one.heard('nunu-home')[0], /Update from worker .*: done\.\n\nBuilt it\./);
      assert.equal(one.store.bots.every((bot) => bot.chats[0].ended === undefined), true);
   }
});

test('a daemon that starts again keeps the room and says whose turn it cut off', async () => {
   const one = await room();
   const root = await one.post('@Nunu @Ben go');
   await one.reply(one.chat('Ben'), 'Done.');
   one.rooms.flush();
   assert.equal(JSON.parse(readFileSync(one.store.rooms, 'utf8')).rooms.length, 1);
   const next = daemon(one.store);
   const [{ talks: [talk] }] = next.rooms.list();
   assert.deepEqual(talk.open, []);
   assert.deepEqual(next.rooms.posts(one.id, talk.id)[0].cut, ['nunu']);
   next.rooms.post(one.id, talk.id, '@Nunu go on');
   await until('Nunu goes on in the same session', () => next.heard(one.chat('Nunu')).length === 1);
   assert.match(next.heard(one.chat('Nunu'))[0], /<<< Ben\nDone\.\n>>>/);
   assert.equal(next.rooms.stopped(root), false);
});

test("a worker's report goes on with the post it was started for, not with a later one", async () => {
   const one = await room();
   const first = await one.post('@Nunu build it');
   await one.run.run('worker.start', { task: 'Build' }, { chatId: one.chat('Nunu') });
   await one.reply(one.chat('Nunu'), 'A worker builds it.');
   await one.post('@Nunu something else');
   await one.reply(one.chat('Nunu'), 'Done with that.');
   await one.run.run('worker.done', { summary: 'Built it.' }, { chatId: one.run.workers()[0].chatId });
   await settle();
   await one.reply(one.chat('Nunu'), 'The build is ready.');
   const last = one.rooms.posts(one.id, one.talk.id).at(-1);
   assert.deepEqual([last.text, last.root], ['The build is ready.', first]);
});

test('hand-overs by mail are counted for the post, not for each bot', async () => {
   const one = await room();
   const root = await one.post('@Nunu @Mimi go');
   const send = (name, text) => one.run.run('send', { to: 'bot:Ben', type: 'question', text }, { chatId: one.chat(name) });
   for (const text of ['1', '2', '3']) await send('Nunu', text);
   for (const text of ['4', '5']) await send('Mimi', text);
   assert.equal(one.root(root).hops, 5);
   await assert.rejects(send('Mimi', '6'), /passed this on 5 times/);
});

test('a stopped post that still waited for a bot at work never reaches it', async () => {
   const one = await room();
   await one.post('@Nunu first');
   const second = await one.post('@Nunu second');
   one.rooms.stop(one.id, one.talk.id, second);
   assert.deepEqual(one.stopped, [], 'the turn for the first post goes on');
   await one.reply(one.chat('Nunu'), 'First done.');
   assert.equal(one.said.length, 1);
   assert.deepEqual(one.posts(), ['owner: @Nunu first', 'owner: @Nunu second', 'Nunu: First done.']);
});

test('a closed conversation keeps its posts, survives a restart, and reopens in the same sessions', async () => {
   const one = await room(['Nunu', 'Ben']);
   await one.post('Plan the release');
   await one.reply(one.chat('Nunu'), 'Tuesday.');
   const chats = { ...one.talk.chats };
   one.rooms.closeTalk(one.id, one.talk.id);
   const [listed, ...more] = one.rooms.list()[0].talks;
   assert.deepEqual([more.length, listed.ended, listed.title, listed.last.name, listed.last.text], [0, true, 'Plan the release', 'Nunu', 'Tuesday.'], 'no empty conversation is added');
   assert.deepEqual(one.posts(), ['owner: Plan the release', 'Nunu: Tuesday.']);
   assert.throws(() => one.rooms.post(one.id, one.talk.id, 'late'), /closed/);
   one.rooms.flush();

   const two = daemon(one.store);
   assert.equal(two.rooms.list()[0].talks[0].ended, true);
   two.rooms.reopenTalk(one.id, one.talk.id);
   const [open] = two.rooms.list()[0].talks;
   assert.deepEqual([open.ended, open.chats], [undefined, chats]);
   assert.equal(two.rooms.posts(one.id, one.talk.id).length, 2);
   two.rooms.post(one.id, one.talk.id, 'Go on');
   await settle();
   assert.match(two.heard(chats.nunu)[0], /What your owner wrote:\nGo on$/);
   assert.doesNotMatch(two.heard(chats.nunu)[0], /Plan the release/, 'the old session already read it');
});

test('a member whose session is gone, or who joined while it was closed, starts a new one; who left gets none', async () => {
   const one = await room(['Nunu', 'Mimi', 'Ben']);
   await one.post('Plan the release');
   await one.reply(one.chat('Nunu'), 'Tuesday.');
   const old = { ...one.talk.chats };
   one.rooms.closeTalk(one.id, one.talk.id);
   one.rooms.update(one.id, { members: ['nunu', 'ben', 'outsider'] });
   one.store.lost = new Set([old.nunu]);
   one.rooms.reopenTalk(one.id, one.talk.id);
   const { chats } = one.rooms.list()[0].talks[0];
   assert.deepEqual(Object.keys(chats).sort(), ['ben', 'nunu', 'outsider']);
   assert.notEqual(chats.nunu, old.nunu);
   assert.equal(chats.ben, old.ben);
   await one.post('Go on');
   assert.match(one.heard(chats.nunu)[0], /<<< Your owner\nPlan the release\n>>>[\s\S]*<<< Nunu\nTuesday\./);
});

test('an old file shows its closed conversations with posts, and not the empty ones', async () => {
   const one = await room(['Nunu', 'Ben']);
   const posts = (count) => Array.from({ length: count }, (_, at) => ({ id: `${count}-${at}`, root: `${count}-${at}`, at: count * 100 + at, text: `post ${at}` }));
   const talk = (id, count) => ({ id, title: id, createdAt: 1, ended: true, chats: {}, read: {}, open: [], posts: posts(count) });
   const open = { id: 'fresh', title: '', createdAt: 9999, chats: {}, read: {}, open: [], posts: [] };
   writeFileSync(one.store.rooms, JSON.stringify({ rooms: [{ id: 'old', name: 'Old', members: ['nunu', 'ben'], answers: 'mentioned', createdAt: 1, talks: [talk('long', 21), talk('empty', 0), talk('short', 2), talk('void', 0), open] }] }));
   const two = daemon(one.store);
   assert.deepEqual(two.rooms.list()[0].talks.map(({ id, ended }) => [id, !!ended]), [['long', true], ['short', true], ['fresh', false]]);
   assert.equal(two.rooms.posts('old', 'long').length, 21);
   two.rooms.closeTalk('old', 'fresh');
   assert.equal(two.rooms.list()[0].talks.length, 2);
   two.rooms.reopenTalk('old', 'long');
   assert.equal(two.rooms.posts('old', 'long').length, 21);
});

test('only a closed conversation can be deleted, from the list and the file, and the others stay', async () => {
   const one = await room(['Nunu', 'Ben']);
   await one.post('First');
   assert.throws(() => one.rooms.removeTalk(one.id, one.talk.id), /Close the conversation/);
   const { id: other } = one.rooms.newTalk(one.id);
   one.rooms.post(one.id, other, 'Second');
   await settle();
   one.rooms.closeTalk(one.id, one.talk.id);
   one.rooms.removeTalk(one.id, one.talk.id);
   assert.deepEqual(one.rooms.list()[0].talks.map(({ id }) => id), [other]);
   assert.deepEqual(JSON.parse(readFileSync(one.store.rooms, 'utf8')).rooms[0].talks.map(({ id }) => id), [other]);
   assert.throws(() => one.rooms.reopenTalk(one.id, one.talk.id), /no such conversation/);
   one.rooms.closeTalk(one.id, other);
   one.rooms.removeTalk(one.id, other);
   assert.equal(one.rooms.list()[0].talks.length, 1, 'a room with nothing left gets a new conversation');
});

// The ids of the steps a post shows, by the post's words. VI: Id các bước mà một bài hiện, theo lời của bài.
const stepsOf = (rooms, one, text) => {
   const post = rooms.posts(one.id, one.talk.id).find((each) => each.text === text || each.error === text);
   return lib.workOf(rooms.steps(one.id, one.talk.id, post.id), !!post.error).map(({ id }) => id);
};

test("a bot's post names its turn, and gives exactly that turn's steps, without the post's own words", async () => {
   const one = await room(['Nunu', 'Ben']);
   const chat = one.chat('Nunu');
   for (const [text, ...steps] of [['First.', 'a', 'b'], ['No steps.'], ['Third.', 'c']]) {
      await one.post(`@Nunu ${text}`);
      await one.reply(chat, text, ...steps);
   }
   const [first, plain, third] = one.rooms.posts(one.id, one.talk.id).filter(({ botId }) => botId);
   const turns = one.chats.get(chat).records.filter(({ kind }) => kind === 'turn');
   assert.deepEqual([first, plain, third].map(({ chatId, turn, ms }) => [chatId, turn, ms]), [[chat, turns[0].id, 1], [chat, turns[1].id, undefined], [chat, turns[2].id, 1]]);
   assert.deepEqual(one.rooms.steps(one.id, one.talk.id, first.id).map(({ kind, id, text }) => (kind === 'tool' ? id : text)), ['a', 'b', 'First.']);
   assert.deepEqual([stepsOf(one.rooms, one, 'First.'), stepsOf(one.rooms, one, 'No steps.'), stepsOf(one.rooms, one, 'Third.')], [['a', 'b'], [], ['c']]);

   await one.post('@Nunu again');
   await one.fail(chat, 'Usage limit reached', 'Half an answer');
   const failed = one.rooms.posts(one.id, one.talk.id).at(-1);
   assert.deepEqual([failed.chatId, failed.ms], [chat, 1]);
   assert.deepEqual(stepsOf(one.rooms, one, 'Usage limit reached'), ['Half an answer'], 'the post of a failed turn holds the error only');
});

test('the steps are read again after closing, reopening and a restart, and no chat is opened for it', async () => {
   const one = await room(['Nunu', 'Ben']);
   await one.post('Go');
   await one.reply(one.chat('Nunu'), 'Done.', 'a');
   one.rooms.closeTalk(one.id, one.talk.id);
   assert.deepEqual(stepsOf(one.rooms, one, 'Done.'), ['a']);
   one.rooms.flush();
   const two = daemon(one.store);
   assert.deepEqual(stepsOf(two.rooms, one, 'Done.'), ['a']);
   assert.equal(two.chats.has(one.chat('Nunu')), false);
   assert.equal(two.rooms.list()[0].talks[0].ended, true);
   two.rooms.reopenTalk(one.id, one.talk.id);
   assert.deepEqual(stepsOf(two.rooms, one, 'Done.'), ['a']);
   assert.equal(two.chats.has(one.chat('Nunu')), false);
});

test("a member's new session has its own steps, and its old post still gives the old ones", async () => {
   const one = await room(['Nunu', 'Ben']);
   const old = one.chat('Nunu');
   await one.post('Go');
   await one.reply(old, 'Old.', 'a');
   one.rooms.closeTalk(one.id, one.talk.id);
   one.store.lost = new Set([old]);
   one.rooms.reopenTalk(one.id, one.talk.id);
   assert.notEqual(one.chat('Nunu'), old);
   await one.post('Go on');
   await one.reply(one.chat('Nunu'), 'New.', 'b');
   assert.deepEqual([stepsOf(one.rooms, one, 'Old.'), stepsOf(one.rooms, one, 'New.')], [['a'], ['b']]);
});

test('steps no longer kept and a post from before give nothing; a wrong id is refused', async () => {
   const one = await room(['Nunu', 'Ben']);
   const root = await one.post('Go');
   await one.reply(one.chat('Nunu'), 'Done.', 'a');
   const post = one.rooms.posts(one.id, one.talk.id).at(-1);
   // The chat keeps its last records only. VI: Chat chỉ giữ các bản ghi cuối.
   one.chats.get(one.chat('Nunu')).records.splice(0);
   assert.deepEqual(one.rooms.steps(one.id, one.talk.id, post.id), []);
   one.chats.delete(one.chat('Nunu'));
   assert.deepEqual(one.rooms.steps(one.id, one.talk.id, post.id), [], 'no journal');
   delete post.turn;
   delete post.chatId;
   assert.deepEqual(one.rooms.steps(one.id, one.talk.id, post.id), [], 'an old post');
   assert.deepEqual(one.rooms.steps(one.id, one.talk.id, root), [], "the owner's own post");
   assert.throws(() => one.rooms.steps(one.id, one.talk.id, 'nope'), /no such post/);
   assert.throws(() => one.rooms.steps(one.id, 'nope', post.id), /no such conversation/);
   assert.throws(() => one.rooms.steps('nope', one.talk.id, post.id), /no such room/);
});

test('what a room shows of a turn: not what a cut-off turn left, a lone [quiet], a waiting question or an empty thought', () => {
   const say = (text) => ({ kind: 'text', id: text, text });
   const tool = (id) => ({ kind: 'tool', id });
   const given = (id) => ({ kind: 'bot', id, event: 'room' });
   const ids = (records) => records.map(({ id }) => id);
   const records = [given('1'), tool('a'), { kind: 'turn', id: 't1' }, given('2'), tool('cut off'), given('3'), tool('b'), say('End.'), { kind: 'turn', id: 't3' }, given('4'), tool('now')];
   assert.deepEqual([ids(lib.turnOf(records, 't1')), ids(lib.turnOf(records, 't3')), ids(lib.turnOf(records)), lib.turnOf(records, 'gone')], [['a'], ['b', 'End.'], ['now'], []]);
   assert.deepEqual(ids(lib.workOf([say('[qui'), { kind: 'approval', id: 'p', state: 'pending' }, { kind: 'approval', id: 'ok', state: 'allowed' }, { kind: 'thinking', id: 'empty', text: '' }, say('[quiet]'), say('Hi [quiet]')], true)), ['ok', 'Hi [quiet]']);
   const cards = [{ kind: 'orchestration', id: 'u', event: 'update' }, { kind: 'notice', id: 'n' }];
   assert.equal(lib.hasSteps(cards), false, 'as in its own chat, cards alone are not folded');
   assert.equal(lib.hasSteps([...cards, tool('a')]), true);
});
