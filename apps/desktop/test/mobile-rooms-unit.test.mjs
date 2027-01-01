// The room of a PM on a phone (DTD-2431), with the real PM and the real phone server; the agent and the runs are played here: what a phone gets,
// that its yes counts only for the plan it shows, and that merging, commands and the bots' rights stay with the computer.
// VI: Phòng PM trên điện thoại (DTD-2431), với PM thật và phần phục vụ điện thoại thật; agent và các lần chạy được đóng giả: điện thoại nhận gì, lời
// VI: đồng ý của nó chỉ tính cho kế hoạch nó đang hiện, còn gộp, cách chạy lệnh và quyền của bot thì vẫn chỉ máy tính làm được.
import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, test } from 'node:test';
import { pathToFileURL } from 'node:url';
import { build } from 'esbuild';

// What a phone reads of files stands beside calls that need the app; none of them is made here. VI: Phần đọc file cho điện thoại nằm cạnh các lệnh cần app; ở đây không gọi lệnh nào như vậy.
const noElectron = { name: 'no-electron', setup: (made) => (made.onResolve({ filter: /^electron$/ }, () => ({ path: 'electron', namespace: 'none' })), made.onLoad({ filter: /./, namespace: 'none' }, () => ({ contents: 'module.exports = {};' }))) };
let folder, pm, flow, logs, rooms, flows, MobileServer;
before(async () => {
   folder = await mkdtemp(join(tmpdir(), 'flowie-phone-room-'));
   const load = async (name) => {
      const file = join(folder, `${name.replace('/', '-')}.mjs`);
      await build({ entryPoints: [`src/${name}.ts`], bundle: true, format: 'esm', platform: 'node', outfile: file, logLevel: 'silent', plugins: [noElectron], banner: { js: "import { createRequire } from 'node:module'; const require = createRequire(import.meta.url); const __dirname = import.meta.dirname;" } });
      return import(pathToFileURL(file).href);
   };
   [pm, flow, logs, rooms, { MobileServer }, flows] = await Promise.all(['ai/flow-pm', 'ai/flow', 'ai/flow-log', 'mobile/rooms', 'mobile/server', 'mobile/flows'].map(load));
});
after(() => rm(folder, { recursive: true, force: true, maxRetries: 5 }));

const DESK = 'repo::C:/work/shop';
const soon = () => new Promise((done) => setTimeout(done, 25));

async function begin(commands = 'ask') {
   const home = await mkdtemp(join(folder, 'home-'));
   const all = { commands, begun: [], jobs: [], did: [], made: [], home, flows: { changedFiles: async (id) => all.changed[id], changedFile: async (...asked) => (all.asked.push(asked), all.diff) }, asked: [] };
   const chats = new Set();
   const key = Promise.resolve('k'.repeat(40));
   const it = (all.it = new pm.FlowPm(join(home, 'pm.json'), key, new logs.FlowLogs(join(home, 'logs'), key), {
      facts: async () => (await all.wait, { most: 2, commands: all.commands, team: [], jobs: all.jobs }),
      team: async () => ({ team: {}, commands: all.commands }),
      commands: async (_desk, choice) => void (all.commands = choice),
      begin: async (_desk, agreed, identifier) => void all.begun.push({ ...agreed, identifier }),
      flows: async () => ({ flows: flow.sampleFlows('en', ['claude', 'codex']), rev: 0 }),
      task: async (_desk, identifier) => ({ identifier, title: 'Filter orders by day', comments: [] }),
      agents: async () => ['claude', 'codex'], resets: async () => undefined, hosting: async () => undefined, deskOf: (desk) => desk,
      taskProject: async () => all.project, makeTask: async (_desk, task) => (all.made.push(task), 'KV-900'),
      open: (chatId) => chats.add(chatId), isOpen: (chatId) => chats.has(chatId), send: async () => {}, close: (chatId) => chats.delete(chatId), changed: () => {},
   }));
   const calls = rooms.roomCalls({
      pm: it, flows: all.flows, jobsAt: () => all.jobs, logOf: async (id, from) => (all.talk?.[id] ?? []).filter(({ n }) => n > from), onJob: async (...what) => void all.did.push(what),
      roomAt: (desk) => {
         if (desk !== DESK) throw new Error('Only a Git project has a room with a PM.');
         return DESK;
      },
   });
   const server = new MobileServer(home, { call: (method, args, by) => calls[method](args, by) }, { seal: async (text) => text, open: async (text) => text });
   server.saved.devices.push({ id: 'a', name: 'My phone', key: 'k', pairedAt: 1 });
   all.leave = () => (server.saved.devices.length = 0);
   all.call = async (method, args, once) => {
      const got = [];
      const session = { device: { id: 'a', name: 'My phone' }, socket: { readyState: 1, OPEN: 1, send: (answer) => got.push(answer), close: () => {}, terminate: () => {} }, channel: { seal: (body) => body }, fitted: new Set() };
      server.sessions.add(session);
      await server.call(session, { type: 'call', id: 1, method, args, once });
      return got[0].error ? got[0].error.message : (got[0].value ?? 'ok');
   };
   all.propose = async (task = 'KV-152') => {
      const { chatId } = await it.open(DESK);
      await it.command('plan.propose', { task, goal: 'Add a filter by day', do: ['Add the filter'], flow: 'Short', brief: ['c1: Add the filter', 'rc: Read the change', 'dep: Open the pull request'] }, chatId);
      const { id, rev, hash } = it.part(DESK).plans.at(-1);
      return { id, rev, hash };
   };
   return all;
}

test('“làm đi” from a phone counts once, only with the plan it shows, and the yes says which phone gave it', async () => {
   const room = await begin();
   const shown = await room.propose();
   for (const other of [undefined, null, 'x', { ...shown, rev: shown.rev + 1 }, { ...shown, hash: 'other' }]) assert.equal(await room.call('mobile.tellPm', [DESK, 'làm đi', other]), 'ok');
   await room.call('mobile.tellPm', [DESK, 'làm đi nhưng khoan đã', shown]);
   assert.match(await room.call('mobile.agreePlan', [DESK, { ...shown, hash: 'other' }]), /just changed/);
   await soon();
   assert.equal(room.begun.length, 0);
   // The connection broke and the same message came again. VI: Kết nối đứt và cùng một tin tới lần nữa.
   for (let time = 0; time < 2; time += 1) assert.equal(await room.call('mobile.tellPm', [DESK, 'làm đi', shown], 'one'), 'ok');
   await soon();
   assert.equal(room.begun.length, 1);
   const { plan, how, words, by, device } = room.begun[0].consent;
   assert.deepEqual([plan, how, words, by, device], [shown, 'words', 'làm đi', 'phone: My phone', 'a']);
   const said = (await room.call('mobile.room', [DESK, 0])).filter(({ kind, text }) => kind === 'say' && text === 'làm đi');
   assert.deepEqual([said.length, said.at(-1).by], [6, 'phone: My phone']);

   const next = await room.propose('KV-7');
   assert.equal(await room.call('mobile.agreePlan', [DESK, next]), 'ok');
   assert.match(await room.call('mobile.agreePlan', [DESK, next]), /no longer open/);
   await soon();
   assert.deepEqual([room.begun.length, room.begun[1].consent.how, room.begun[1].consent.device], [2, 'button', 'a']);
   const last = await room.propose('KV-8');
   assert.equal(await room.call('mobile.dropPlan', [DESK, last.id]), 'ok');
   assert.equal(room.it.part(DESK).plans.length, 0);
});

test('a yes from a phone makes a task only when the phone says that its card showed it', async () => {
   const room = await begin();
   room.project = { id: 'p1', name: 'Shop' };
   for (const [method, args] of [['mobile.agreePlan', (shown) => [DESK, shown]], ['mobile.tellPm', (shown) => [DESK, 'làm đi', shown]]]) {
      const shown = await room.propose('Fix the cancel button');
      assert.equal(await room.call(method, args(shown)), 'ok');
      await soon();
      assert.deepEqual([room.begun.length, room.begun.at(-1).identifier, room.made.length], [1, undefined, 0], 'the job runs, without a task');
      const { words } = (await room.call('mobile.room', [DESK, 0])).findLast(({ kind }) => kind === 'note');
      assert.match(words.en, /you agreed on a phone.*You can make it from the computer/);
      // The press at the computer makes it. VI: Bấm ở máy tính thì tạo.
      await room.it.newTask(DESK, shown.id, true);
      assert.equal(room.made.length, 1);
      const seen = await room.propose('Another one');
      assert.equal(await room.call(method, args({ ...seen, taskShown: true })), 'ok');
      await soon();
      assert.deepEqual([room.begun.at(-1).identifier, room.made.length], ['KV-900', 2]);
      Object.assign(room, { begun: [], made: [] });
   }
});

test('a phone taken off the list while its yes is looked at has said nothing', async () => {
   const room = await begin();
   const shown = await room.propose();
   for (const [method, args] of [['mobile.tellPm', [DESK, 'làm đi', shown]], ['mobile.tellPm', [DESK, 'chào', shown]], ['mobile.agreePlan', [DESK, shown]]]) {
      let go;
      room.wait = new Promise((done) => (go = done));
      const answer = room.call(method, args);
      room.leave();
      go();
      assert.match(await answer, /no longer paired/);
   }
   assert.deepEqual([room.begun.length, room.it.part(DESK).plans.length], [0, 1]);
   assert.ok((await room.it.log(DESK, 0)).every(({ kind }) => kind !== 'say'));
});

test('a phone never chooses how commands run, and is told where to', async () => {
   const room = await begin(null);
   room.commands = undefined;
   const shown = await room.propose();
   const [{ plans: [plan] }] = rooms.phoneRooms([{ desk: DESK, most: 2, team: [], jobs: [], ...room.it.part(DESK) }]);
   assert.equal(plan.choose, true);
   for (const more of [[], ['alone'], ['ask']]) assert.match(await room.call('mobile.agreePlan', [DESK, shown, ...more]), /on the computer/);
   await assert.rejects(room.it.agree(DESK, shown, 'alone', { id: 'a', name: 'My phone', paired: () => true, mayDeploy: () => true }), /on the computer/);
   for (const words of ['làm đi', 'chào']) assert.match(await room.call('mobile.tellPm', [DESK, words, shown, 'alone']), /on the computer/);
   assert.ok((await room.it.log(DESK, 0)).every(({ kind }) => kind !== 'say'), 'refused whole');
   await room.call('mobile.tellPm', [DESK, 'làm đi', shown]);
   await soon();
   assert.deepEqual([room.begun.length, room.commands], [0, undefined]);
   room.commands = 'ask';
   assert.equal(rooms.phoneRooms([{ desk: DESK, most: 2, commands: 'ask', team: [], jobs: [], ...room.it.part(DESK) }])[0].plans[0].choose, undefined);
   assert.equal(await room.call('mobile.agreePlan', [DESK, shown]), 'ok');
   await soon();
   assert.equal(room.begun.length, 1);
});

test('a phone reaches no call of the window, and only pauses a job or lets it go on', async () => {
   const room = await begin();
   for (const method of ['pm.merge', 'pm.mergeHere', 'pm.redoHere', 'pm.team', 'pm.commands', 'pm.agree', 'pm.send', 'pm.pick', 'pm.choose', 'flow.answer']) assert.equal(await room.call(method, [DESK]), 'Not allowed.');
   assert.equal(await room.call('mobile.pauseJob', [DESK, 'j']), 'ok');
   assert.equal(await room.call('mobile.resumeJob', [DESK, 'j']), 'ok');
   assert.deepEqual(room.did, [[DESK, 'j', 'pause'], [DESK, 'j', 'resume']]);
   assert.match(await room.call('mobile.tellPm', ['other', 'chào']), /Only a Git project/);
});

test('what a job of the PM keeps for the computer is refused through the other calls too, and a run of before the PM is left alone', () => {
   const run = (more) => ({ led: true, worktreeId: 'w1', steps: [{ chatId: 'bot', worktreeId: 'w2' }, {}], ...more });
   const tried = (method, args, runs = [run()]) => {
      try {
         rooms.keptToComputer(method, args, runs, (chatId) => chatId === 'pm');
         return '';
      } catch (cause) {
         return cause.en;
      }
   };
   for (const place of ['w1', 'w2']) assert.match(tried('mobile.mergePr', [place]), /only with the button on the computer/);
   assert.match(tried('chat.configure', ['bot', { permissionMode: 'bypassPermissions' }]), /only on the computer/);
   for (const change of [{ agent: 'codex' }, { model: 'opus' }, {}]) assert.match(tried('chat.configure', ['pm', change], []), /of the PM are changed only on the computer/);
   assert.match(tried('chat.answer', ['bot', 'x', { decision: 'allow-session' }]), /one command at a time/);
   for (const [method, args, runs] of [
      ['chat.answer', ['bot', 'x', { decision: 'allow' }]], ['chat.answer', ['bot', 'x', { decision: 'deny' }]], ['chat.answer', ['bot', 'x']],
      ['chat.answer', ['mine', 'x', { decision: 'allow-session' }]], ['chat.configure', ['mine', {}]], ['chat.configure', [undefined, {}]], ['mobile.mergePr', ['w3']], ['mobile.pr', ['w1']], ['chat.answer', ['pm', 'x', { decision: 'allow' }]],
      ...[{ led: undefined }, { endedAt: 1 }].flatMap((more) => [['mobile.mergePr', ['w1'], [run(more)]], ['chat.configure', ['bot', {}], [run(more)]]]),
   ]) assert.equal(tried(method, args, runs), '', `${method} ${JSON.stringify(args)}`);
});

test('a phone gets the room without the folders and chats of the computer, and the end of a long talk', async () => {
   const room = await begin();
   await room.propose();
   const job = { id: 'j', task: { title: 'x' }, state: 'ask', flow: 'Short', steps: [], worktreeId: 'repo::C:/work/shop-j', asks: [{ id: 'q', at: 1, step: 's', why: 'gate', merge: { into: 'main' }, title: { vi: 'a', en: 'a' }, text: { vi: 'b', en: 'See C:/work/shop-j/src/a.ts' }, facts: [], options: [] }] };
   const [sent] = rooms.phoneRooms([{ desk: DESK, most: 2, commands: 'ask', team: [], jobs: [job], ...room.it.part(DESK) }]);
   assert.equal(sent.desk, DESK);
   assert.deepEqual([sent.jobs[0].worktreeId, sent.jobs[0].asks[0].text.en, sent.jobs[0].asks[0].merge], [job.worktreeId, 'See shop-j/src/a.ts', { into: 'main' }]);
   assert.ok(!('chatId' in sent.pm) && !('flow' in sent.jobs[0]) && !('files' in sent.plans[0]));
   assert.deepEqual(sent.plans[0].steps.map(({ id, brief }) => [id, brief])[0], ['c1', 'Add the filter']);
   assert.deepEqual(sent.plans[0].todo, ['Add the filter']);
   // A kind of line an older phone does not know comes as words. VI: Loại dòng mà điện thoại cũ chưa biết thì gửi thành chữ.
   const [told] = rooms.phoneLines([{ n: 1, at: 1, kind: 'task', plan: 'p', job: 'j', identifier: 'KV-9' }], 0, DESK);
   assert.deepEqual(told, { kind: 'note', n: 1, at: 1, job: 'j', words: { vi: 'Đã tạo task KV-9 trong Flowie.', en: 'The task KV-9 was made in Flowie.' } });
   const card = { card: 'card-1', by: { vi: 'Code', en: 'Code' }, text: 'Which port?', options: ['8080', `ghp_${'b'.repeat(36)}`] };
   const [asked] = rooms.phoneLines([{ n: 1, at: 1, kind: 'choices', job: 'j', task: { identifier: 'KV-9', title: 'x' }, ...card }], 0, DESK);
   assert.deepEqual(asked, { kind: 'note', n: 1, at: 1, job: 'j', words: { vi: 'Code (KV-9) hỏi: Which port? Gợi ý: “8080”, “[hidden]”. Bạn trả lời ở ô nhắn.', en: 'Code (KV-9) asks: Which port? Suggested: “8080”, “[hidden]”. Answer in the message box.' }, choices: { ...card, options: ['8080', '[hidden]'] } });

   // What a bot quotes may hold a key; the numbers a yes names stay as they are. VI: Điều bot trích có thể chứa khoá; các số mà lời đồng ý nêu thì giữ nguyên.
   const secret = `ghp_${'a'.repeat(36)}`;
   const [{ plans: [open] }] = [{ plans: room.it.part(DESK).plans }];
   const by = { vi: 'Review', en: 'Review' };
   const quoted = rooms.phoneLines([
      { n: 1, at: 1, kind: 'back', job: 'j', task: { title: 'x' }, by, why: `The key ${secret} is in the file.`, round: 2, of: 3 }, { n: 2, at: 2, kind: 'said', text: `It is ${secret}` },
      { n: 3, at: 3, kind: 'ask', job: 'j', ask: { ...job.asks[0], commit: open.hash.slice(0, 40), said: `Found ${secret}` } }, { n: 4, at: 4, kind: 'note', words: { vi: secret, en: secret } }, { n: 5, at: 5, kind: 'plan', plan: { ...open, goal: `Remove ${secret}` } },
   ], 0, DESK);
   assert.doesNotMatch(JSON.stringify(quoted), /ghp_/);
   assert.equal(quoted[0].words.en, 'Review sent it back: The key [hidden] is in the file. Sent back, round 2 of 3.');
   assert.deepEqual([quoted[2].ask.commit, quoted[4].plan.hash], [open.hash.slice(0, 40), open.hash]);
   assert.doesNotMatch(JSON.stringify(rooms.phoneRooms([{ desk: DESK, most: 2, team: [], ...room.it.part(DESK), jobs: [{ ...job, asks: [{ ...job.asks[0], said: secret }] }] }])), /ghp_/);

   const lines = Array.from({ length: 450 }, (_, at) => ({ n: at + 1, at, kind: 'said', text: 'Read C:/work/shop/a.ts' }));
   assert.deepEqual([rooms.phoneLines(lines, 0, DESK).map(({ n }) => n)].map((all) => [all.length, all[0], all.at(-1)]), [[200, 251, 450]]);
   assert.equal(rooms.phoneLines(lines, 1, DESK).length, 450, 'what comes after a line it has is whole');
   assert.equal(rooms.phoneLines(lines, 0, DESK)[0].text, 'Read shop/a.ts');
   const [long] = rooms.phoneLines([{ n: 1, at: 1, kind: 'pm', text: 'y'.repeat(50_000) }], 0, DESK);
   assert.equal(long.text.length, 20_001);
});

test('a phone reads what was said in a job of that room only, without keys and folders, and the end of a long one', async () => {
   const room = await begin();
   const start = { n: 1, at: 1, kind: 'start', flow: 'Short', task: { title: 'x' }, steps: [{ id: 'c1', kind: 'code', name: { vi: 'Code', en: 'Code' }, icon: 'code-xml' }] };
   const key = `ghp_${'a'.repeat(36)}`;
   room.jobs = [{ id: 'j', task: { title: 'x' }, state: 'run', steps: [], asks: [], worktreeId: 'repo::C:/work/shop-j' }];
   room.talk = { j: [start, { n: 2, at: 2, kind: 'report', step: 'c1', text: `Changed C:/work/shop-j/src/a.ts with ${key}`, commit: '4b1f09c' }], other: [start] };
   const [first, second] = await room.call('mobile.job', [DESK, 'j', 0]);
   assert.equal(first.kind, 'start');
   assert.equal(second.text, 'Changed shop-j/src/a.ts with [hidden]');
   assert.deepEqual(await room.call('mobile.job', [DESK, 'j', 2]), []);
   assert.match(await room.call('mobile.job', [DESK, 'other', 0]), /no such job/);
   assert.match(await room.call('mobile.job', ['elsewhere', 'j', 0]), /Only a Git project/);

   // The key crosses the limit, so cutting first would leave half of it. VI: Khoá nằm vắt qua giới hạn, nên nếu cắt trước thì còn lại nửa khoá.
   room.talk.j = [start, ...Array.from({ length: 300 }, (_, at) => ({ n: at + 2, at, kind: 'said', text: at === 299 ? `${'x '.repeat(9_990)}${key} ${'y'.repeat(50_000)}` : 'ok' }))];
   const long = await room.call('mobile.job', [DESK, 'j', 0]);
   assert.deepEqual([long.length, long[0].kind, long[1].n, long.at(-1).n], [201, 'start', 102, 301]);
   assert.equal(long.at(-1).text.length, 20_001);
   assert.doesNotMatch(long.at(-1).text, /ghp_/);

   // So does a folder of the computer, of which half would no longer be taken for one. VI: Thư mục của máy cũng vậy: còn một nửa thì không nhận ra là thư mục nữa.
   room.jobs = [{ ...room.jobs[0], worktreeId: 'repo::C:/my work/shop-j' }];
   room.talk.j = [start, { n: 2, at: 2, kind: 'said', text: `${'x '.repeat(9_996)}C:/my work/shop-j/src/a.ts ${'y'.repeat(50_000)}` }];
   const [, across] = await room.call('mobile.job', [DESK, 'j', 0]);
   assert.match(across.text, /x shop-j\/s…$/);
   assert.doesNotMatch(across.text, /my/);
});

test('a phone reads what a job of that room changed, without files that may hold secrets, keys and folders', async () => {
   const room = await begin();
   const key = `ghp_${'a'.repeat(36)}`;
   const file = (path) => ({ path, status: 'M', added: 1, removed: 0 });
   room.jobs = [{ id: 'j', task: { title: 'x' }, state: 'ask', steps: [], asks: [], worktreeId: 'repo::C:/work/shop-j' }];
   room.changed = { j: { commit: 'c1', files: [file('src/a.ts'), file('.env'), file('keys/server.pem')] }, other: { commit: 'c2', files: [file('b.ts')] } };
   room.diff = `+const key = '${key}';\n+const place = 'C:/work/shop-j/src';\n`;
   assert.deepEqual(await room.call('mobile.jobChanges', [DESK, 'j']), { commit: 'c1', files: [file('src/a.ts')], hidden: 2, more: 0 });
   const { text } = await room.call('mobile.jobDiff', [DESK, 'j', 'c1', 'src/a.ts']);
   assert.equal(text, "+const key = '[hidden]';\n+const place = 'shop-j/src';\n");
   assert.deepEqual(room.asked, [['j', 'c1', 'src/a.ts']]);
   assert.match(await room.call('mobile.jobDiff', [DESK, 'j', 'c1', '.env']), /may hold secrets/);
   assert.equal(room.asked.length, 1, 'never read');
   for (const method of ['mobile.jobChanges', 'mobile.jobDiff']) {
      assert.match(await room.call(method, [DESK, 'other', 'c2', 'b.ts']), /no such job/);
      assert.match(await room.call(method, ['elsewhere', 'j', 'c1', 'src/a.ts']), /Only a Git project/);
   }
   room.changed.j.files = Array.from({ length: 302 }, (_, at) => file(`${at}.ts`));
   const { files, more } = await room.call('mobile.jobChanges', [DESK, 'j']);
   assert.deepEqual([files.length, more], [300, 2]);
});

test('a phone is told why a step is left out, what changed in the plan, and that it was made from an older folder', async () => {
   const room = await begin();
   await room.propose();
   const part = room.it.part(DESK);
   const [plan] = part.plans;
   const given = { ...plan, files: ['src/a.ts'], before: { goal: 'Before' }, steps: [...plan.steps.slice(0, -1), { ...plan.steps.at(-1), skip: 'Read C:/work/shop/a.ts' }] };
   const shown = (source) => rooms.phoneRooms([{ desk: DESK, most: 2, team: [], jobs: [], ...part, plans: [given], source }])[0];
   const { plans: [told], folder, changes } = shown({ branch: 'main', why: 'folder', behind: 3 });
   assert.deepEqual([told.files, told.before, told.hash], [['src/a.ts'], { goal: 'Before' }, plan.hash]);
   assert.deepEqual([told.steps.at(-1).skip, told.steps.at(-1).why, 'why' in told.steps[0]], [true, 'Read shop/a.ts', false]);
   assert.deepEqual([folder, changes], [{ branch: 'main', behind: 3 }, true]);
   assert.equal(shown({ branch: 'main', commit: 'c', why: 'offline' }).folder, undefined, 'only for the folder of the person');
});

test('the words of a bot for its command are told apart from it, without keys and folders', () => {
   const why = (given, agent = 'claude') => rooms.whyOf({ toolName: 'Bash', input: {}, ...given }, agent, 'repo::C:/work/shop-j');
   assert.equal(why({ input: { description: ` Test C:/work/shop-j/src with ghp_${'a'.repeat(36)} ` } }), 'Test shop-j/src with [hidden]');
   assert.equal(why({ description: 'Needs the network' }, 'codex'), 'Needs the network');
   // Claude's own sentence there is no word of the bot. VI: Với Claude, câu ở đó không phải lời của bot.
   assert.equal(why({ description: 'This command requires approval' }), '');
   assert.equal(why({ toolName: 'Edit', input: { description: 'x' } }), '');
   assert.equal(why({ input: { description: { a: 1 } } }), '');
   assert.equal(why({ input: { description: 'y'.repeat(900) } }).length, 401);
});

test('reading a room makes no chat, and the log holds no word the person wrote', async () => {
   const room = await begin();
   assert.deepEqual(await room.call('mobile.room', [DESK, 0]), []);
   assert.equal(room.it.part(DESK).pm.state, 'new');
   assert.equal(await room.call('mobile.tellPm', [DESK, 'PRIVATE words', undefined]), 'ok');
   assert.deepEqual((await room.call('mobile.room', [DESK, 0])).map(({ kind, text }) => [kind, text]), [['say', 'PRIVATE words']]);
   const log = await readFile(join(room.home, 'mobile-audit.log'), 'utf8');
   assert.match(log, /"mobile.tellPm"[^\n]*13 chars/);
   assert.doesNotMatch(log, /PRIVATE/);
});

test('the phone is told that a job was merged on the computer, and into which branch', async () => {
   const room = await begin();
   const here = { commit: '4f2d0a9e', done: { into: 'main', at: 5 } };
   const [{ jobs: [job] }] = rooms.phoneRooms([{ desk: DESK, most: 2, team: [], ...room.it.part(DESK), jobs: [{ id: 'j', task: { title: 'x' }, flow: 'Short', state: 'done', steps: [], asks: [], here }] }]);
   assert.deepEqual(job.here, here);
});

test('the phone is told when a step goes on by itself and what a deploy was told to do, without keys and folders (DTD-2473)', async () => {
   const room = await begin();
   const secret = `ghp_${'a'.repeat(36)}`;
   const words = { vi: 'x', en: 'x' };
   const asks = [{ id: 'q', at: 1, step: 'd', why: 'start', deploy: true, commit: 'abc', brief: `Run C:/work/shop-j/deploy.ps1 with ${secret}`, title: words, text: words, facts: [], options: [] }, { id: 'r', at: 1, step: 's', why: 'limit', until: 9e12, title: words, text: words, facts: [], options: [] }];
   const job = { id: 'j', task: { title: 'x' }, flow: 'Short', state: 'ask', steps: [], worktreeId: 'repo::C:/work/shop-j', asks };
   const [sent] = rooms.phoneRooms([{ desk: DESK, most: 2, team: [], ...room.it.part(DESK), jobs: [job] }]);
   assert.deepEqual(sent.jobs[0].asks.map(({ brief, until }) => [brief, until]), [['Run shop-j/deploy.ps1 with [hidden]', undefined], [undefined, 9e12]]);
   const [line] = rooms.phoneLines([{ n: 1, at: 1, kind: 'ask', job: 'j', ask: asks[0] }], 0, DESK, [job]);
   assert.equal(line.ask.brief, 'Run shop-j/deploy.ps1 with [hidden]');
   // The list of runs hides no keys, so the words of a deploy are not in it. VI: Danh sách lần chạy không che khoá, nên lời giao cho bước deploy không nằm ở đó.
   const [run] = flows.phoneFlows([{ id: 'j', worktreeId: job.worktreeId, steps: [], asks, startedAt: 1 }]);
   assert.deepEqual(run.asks.map(({ id, brief, until }) => [id, brief, until]), [['q', undefined, undefined], ['r', undefined, 9e12]]);
});
