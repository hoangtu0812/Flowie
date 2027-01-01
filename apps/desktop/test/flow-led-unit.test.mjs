// A job that Flowie leads itself after the person agreed to a plan (DTD-2427), against a real Git folder and without the app: it opens the
// steps, commits and joins their work, goes on after a restart, and asks the person only for what is theirs to decide.
// VI: Một việc do chính Flowie dẫn sau khi người dùng đồng ý kế hoạch (DTD-2427), với thư mục Git thật và không cần app: nó mở các bước,
// VI: commit và gộp phần việc của chúng, đi tiếp sau khi mở lại, và chỉ hỏi người dùng điều thuộc quyền họ quyết.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { chmodSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { mkdtemp, realpath, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { after, before, test } from 'node:test';
import { build } from 'esbuild';

let folder;
let flowOf, runs, plans, hash, gits, jobs, mergeHere;
let count = 0;
before(async () => {
   folder = await realpath(await mkdtemp(join(tmpdir(), 'flowie-led-unit-')));
   const load = async (name) => {
      const file = join(folder, `${name.replace('/', '-')}.mjs`);
      await build({ entryPoints: [`src/${name}.ts`], bundle: true, format: 'esm', platform: 'node', outfile: file, logLevel: 'silent', external: ['electron'], banner: { js: "import { createRequire } from 'node:module'; const require = createRequire(import.meta.url);" } });
      return import(pathToFileURL(file).href);
   };
   ({ mergeHere } = await load('ai/merge-here'));
   jobs = await load('ai/flow-jobs');
   [flowOf, runs, plans, hash, gits] = [await load('ai/flow'), await load('ai/flow-runs'), await load('ai/flow-plan'), await load('ai/flow-hash'), await load('ai/git')];
});
after(() => rm(folder, { recursive: true, force: true, maxRetries: 5 }));

const NAMED = ['-c', 'user.name=t', '-c', 'user.email=t@t', '-c', 'core.autocrlf=false'];
const git = (cwd, ...args) => execFileSync('git', [...NAMED, ...args], { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();
const KEY = 'k'.repeat(40);
const until = async (true_, what) => {
   for (const end = Date.now() + 15_000; Date.now() < end; await new Promise((next) => setTimeout(next, 20))) if (await true_()) return;
   assert.fail(`still waiting: ${what}`);
};
const refused = (promise, words) => assert.rejects(promise, (cause) => words.test(cause.en ?? cause.message) || assert.fail(`refused for another reason: ${cause.en ?? cause.message}`));

const { step, line } = { step: (kind, id, more) => flowOf.step(kind, id, 'en', more), line: (...args) => flowOf.line(...args) };
// Code, then a review that may send it back, then the person. VI: Code, rồi một bước review có thể trả lại, rồi tới người dùng.
const small = () => ({ name: 'Small', use: '', steps: [step('in', 'in'), step('code', 'c1'), step('rc', 'rc'), step('gate', 'g')], links: [line('in', 'c1'), line('c1', 'rc'), line('rc', 'g'), line('rc', 'c1', 'fail')] });
// Two bots that write at once. VI: Hai bot viết cùng lúc.
const twin = () => ({ name: 'Twin', use: '', steps: [step('in', 'in'), step('code', 'c1'), step('code', 'c2'), step('rc', 'rc')], links: [line('in', 'c1'), line('in', 'c2'), line('c1', 'rc'), line('c2', 'rc'), line('rc', 'c1', 'fail')] });

function agree(flow, more = {}) {
   const plan = { id: `plan-${(count += 1)}`, rev: 1, hash: '', at: 1, task: { identifier: 'KV-7', title: 'cancel an order' }, goal: 'Orders can be cancelled.', flow: flow.name, files: [], state: 'agreed', job: `job-${count}`, steps: flow.steps.filter(({ kind }) => kind !== 'in').map(({ id, kind, agent, access }) => ({ id, kind, name: { vi: id, en: id }, agent, access, brief: kind === 'gate' ? '' : `brief of ${id}` })), ...more };
   plan.hash = hash.hashOf(plan, flow);
   return { plan, consent: { plan: { id: plan.id, rev: plan.rev, hash: plan.hash }, how: 'words', words: 'go', by: 'desktop', at: 2 } };
}

async function begin(flow, { hosted = false, shared = hosted, beside, set = { team: {}, commands: 'ask' }, start = true, agreed = agree(flow) } = {}) {
   // `beside`: another job of the same project. VI: `beside`: một việc khác của cùng dự án.
   count += 1;
   const main = beside?.main ?? join(folder, `p${count}`);
   if (!beside) {
      mkdirSync(main);
      git(main, 'init', '-q', '-b', 'main');
      writeFileSync(join(main, 'readme.md'), 'one\n');
      git(main, 'add', '-A');
      git(main, 'commit', '-q', '-m', 'first');
      if (hosted) {
         git(folder, 'init', '-q', '--bare', '-b', 'main', `${main}.git`);
         git(main, 'remote', 'add', 'origin', `${main}.git`);
         git(main, 'push', '-q', 'origin', 'main');
         git(main, 'remote', 'set-head', 'origin', 'main');
      }
   }
   const root = `${main}-job${beside ? '-2' : ''}`;
   // Worktrees of one project share what comes before `::`. VI: Các worktree của một dự án có chung phần trước `::`.
   const idOf = (path) => (shared ? `${main}::${path}` : path);
   const pathOf = (id) => id.split('::').at(-1);
   git(main, 'worktree', 'add', '-q', '-b', beside ? 'kv-8' : 'kv-7', root);
   const all = { main, root, workers: new Map(), opened: [], told: [], wentOn: [], halted: [], notes: [], logged: [], woken: [], lowered: [], leads: [], joins: [], set, window: true, git: NAMED };
   const host = {
      git: async (at, ...args) => all.stays && args.includes('--merge') ? assert.fail('cannot undo') : execFileSync('git', [...all.git, ...args], { cwd: at, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim(),
      work: (at, ...args) => gits.gitWork(at, [...all.git, ...args], all.limit),
      secret: (path) => /(^|\/)\.env$/.test(path),
      folderOf: pathOf,
      worker: (id) => all.workers.get(id),
      stop: () => {},
      interrupt: (id) => all.halted.push(id),
      running: () => all.command,
      resets: async () => all.resets,
      tellLead: (chatId, text) => all.leads.push([chatId, text]),
      tellWorker: (id, text) => all.told.push([id, text]),
      changed: () => {},
      window: () => all.window,
      // As openStep does (orchestration.ts). VI: Như openStep làm (orchestration.ts).
      open: async (prepared, brief) => {
         if (all.fails) throw new Error(all.fails);
         const id = prepared.again ?? `w${all.workers.size + 1}`;
         const apart = prepared.options.worktree === 'new-child' && !prepared.again;
         const where = apart ? `${main}-${id}` : pathOf(all.workers.get(id)?.worktreeId ?? all.it.views().find((one) => one.id === prepared.runId).worktreeId);
         if (apart) git(root, 'worktree', 'add', '-q', '-b', id, where, prepared.commit);
         all.workers.set(id, { id, chatId: `chat-${id}`, worktreeId: idOf(where), agent: prepared.options.agent, status: 'running' });
         await all.it.began(prepared, id, brief);
         all.opened.push({ run: prepared.runId, step: prepared.step.id, id, where, brief, words: prepared.words, ...prepared.options });
      },
      // The bot is in a turn from then on, as chatChanged tells (orchestration.ts). VI: Từ lúc đó bot ở trong lượt, như chatChanged báo (orchestration.ts).
      goOn: (id, text) => (all.wentOn.push([id, text]), all.deaf || all.it.resumed(id)),
      // What the bot has not read, as orchestration keeps it. VI: Những gì bot chưa đọc, như orchestration giữ.
      withdraw: (id, only) => {
         const gone = (all.unread ??= []).filter((mail) => mail.to === id && (!only || only.includes(mail.text)));
         all.unread = all.unread.filter((mail) => !gone.includes(mail));
         return gone.map(({ text }) => text);
      },
      down: () => !!all.down,
      told: (desk, job, step) => (all.settled ??= []).push([job, step]),
      lower: async (id, mode) => (all.lowered.push([id, mode]), !!all.keeps),
      team: () => all.set,
      note: (desk, line_) => all.notes.push(line_),
      log: (id, entries) => all.logged.push(...entries),
      resting: () => !!all.rests,
      spoke: () => all.spoke,
      wake: (desk, why, text, job) => all.woken.push({ why, text, job }),
      hosting: async () => (all.none ? 'none' : undefined),
      join: async (...given) => (all.joins.push(given), all.joining ? all.joining(...given) : 'main'),
      base: async () => ({ name: 'main', commit: git(main, 'rev-parse', 'main') }),
      clash: gits.clashesOf,
   };
   if (beside) {
      // One daemon holds both; the bots of each are kept apart. VI: Một daemon giữ cả hai; bot của mỗi việc được để riêng.
      const { it, workers, opened, view } = beside;
      const id = agreed.plan.job;
      await it.start({ flow, task: { identifier: 'KV-8', title: 'another' }, worktreeId: idOf(root), lead: 'pm', desk: main, queued: id, agreed });
      const mine = { ...beside, root, id, workers, opened };
      mine.view = () => it.views().find((one) => one.id === id);
      mine.at = (one) => mine.view().steps.find((at) => at.id === one);
      mine.ask = () => mine.view().asks[0];
      mine.bot = async (one, time = 1) => {
         const found = () => opened.filter((at) => at.step === one && at.run === id);
         await until(() => found().length >= time, `${one} of the second job opens ${time} times ${JSON.stringify(mine.view().steps.map((at) => [at.id, at.state, at.note?.en]))}`);
         return found()[time - 1];
      };
      assert.ok(view());
      return mine;
   }
   if (hosted) {
      Object.assign(all, { landings: [], lands: undefined });
      Object.assign(host, {
         hosting: async () => 'github',
         main: async (at) => {
            const found = await gits.fetchedDefault(at);
            return found && { name: found.ref.replace('refs/remotes/origin/', ''), commit: found.commit };
         },
         clash: gits.clashesOf,
         // As the service would: joins the commit into the main branch of origin. VI: Như dịch vụ sẽ làm: gộp commit vào nhánh chính của origin.
         land: async (at, given) => {
            all.landings.push(given);
            const said = await all.lands?.(given);
            if (said) return said;
            all.onMain(given.commit);
            return { state: 'merged', pull: { number: 7, url: 'https://github.com/acme/web/pull/7' } };
         },
      });
      const there = `${main}-there`;
      all.onMain = (commit, change) => {
         if (!existsSync(there)) git(main, 'worktree', 'add', '-q', '--detach', there, 'origin/main');
         git(there, 'fetch', '-q', 'origin');
         git(there, 'checkout', '-q', '--detach', 'origin/main');
         if (commit) git(there, 'merge', '-q', '--no-ff', '-m', 'Merge', commit);
         else {
            for (const [name, words] of Object.entries(change)) writeFileSync(join(there, name), words);
            git(there, 'add', '-A');
            git(there, 'commit', '-q', '-m', 'someone else');
         }
         git(there, 'push', '-q', 'origin', 'HEAD:refs/heads/main');
      };
   }
   const file = join(folder, `led-${count}.json`);
   all.file = file;
   all.open = () => (all.it = new runs.FlowRuns(file, Promise.resolve(KEY), host));
   all.open();
   all.start = (given = agreed, more = {}) => all.it.start({ flow, task: given.plan.task, worktreeId: idOf(root), lead: 'pm', desk: main, queued: given.plan.job, agreed: given, ...more });
   all.id = agreed.plan.job;
   all.view = () => all.it.views().find(({ id }) => id === all.id);
   all.at = (id) => all.view().steps.find((one) => one.id === id);
   all.ask = () => all.view().asks[0];
   // The bot of a step once it was started for the nth time. VI: Bot của một bước sau khi được mở lần thứ n.
   all.bot = async (id, time = 1) => {
      const mine = () => all.opened.filter((one) => one.step === id);
      await until(() => mine().length >= time, `${id} opens ${time} times; now ${JSON.stringify(all.view()?.steps.map((one) => [one.id, one.state, one.note?.en]))} ${JSON.stringify(all.ask()?.text.en)}`);
      return mine()[time - 1];
   };
   all.write = (bot, file_, words) => writeFileSync(join(bot.where, file_), words);
   all.done = (bot, summary = 'Done it.', verdict) => all.it.finished(bot.id, { summary, verdict });
   all.say = (option) => all.it.answer(all.id, all.ask().id, option, all.ask().commit);
   if (start) await all.start();
   return all;
}

test('Flowie opens each step with the PM’s brief, commits the work, sends a fault back with its words, and only the person ends it', async () => {
   const all = await begin(small());
   assert.deepEqual([all.view().led, all.view().id], [true, all.id]);
   const code = await all.bot('c1');
   assert.match(code.brief, /^brief of c1/);
   assert.match(code.words, /You need not commit/);
   assert.equal(all.opened.length, 1);
   all.write(code, 'order.ts', 'one');
   await all.done(code, 'Wrote order.ts');
   assert.equal(git(all.root, 'status', '--porcelain'), '');
   assert.match(git(all.root, 'log', '-1', '--format=%B'), /^KV-7: cancel an order\n\nWrote order\.ts/);
   assert.equal(git(all.main, 'log', '--oneline', 'main').split('\n').length, 1);

   const review = await all.bot('rc');
   assert.match(review.brief, /Done before you:[\s\S]*Wrote order\.ts/);
   await all.done(review, 'order.ts:1 lacks a check', 'fail');
   const again = await all.bot('c1', 2);
   assert.equal(again.id, code.id);
   assert.match(again.brief, /order\.ts:1 lacks a check/);
   all.write(again, 'order.ts', 'two');
   await all.done(again, 'Added the check');
   await all.done(await all.bot('rc', 2), 'fine', 'pass');
   await until(() => all.view().state === 'ask', 'the gate');
   assert.deepEqual([all.ask().step, all.opened.length], ['g', 4]);
   await refused(all.it.tell(all.id, 'g', 'yes', 'pm'), /cannot be sent/);
   assert.equal(all.view().state, 'ask');
   await all.say('yes');
   assert.equal(all.view().state, 'done');
   assert.deepEqual(all.woken.map(({ why }) => why), ['ended']);
   assert.deepEqual(all.leads, [], 'no lead is told what to do next');
   assert.deepEqual(all.notes.map(({ kind, what }) => what ?? kind), ['began', 'back', 'ask', 'answer', 'done']);
   // The room tells why the check sent it back, and which round begins. VI: Phòng nói vì sao bước kiểm trả lại, và vòng nào bắt đầu.
   assert.deepEqual(all.notes[1], { kind: 'back', job: all.id, task: { identifier: 'KV-7', title: 'cancel an order' }, by: all.notes[1].by, why: 'order.ts:1 lacks a check.', round: 2, of: 3, step: 'c1', to: { vi: 'Code', en: 'Code' } });
   assert.match(review.words, /one short sentence for a person who reads no code[^]*Orders can be cancelled/);
});

test('the first sentence of a report, without its marks', () => {
   for (const [report, said] of [
      ['## Kết quả\n\n**Nút** không bấm được khi danh sách trống. Còn lại ổn.', 'Nút không bấm được khi danh sách trống.'],
      ['## Not done', 'Not done.'],
      ['- `a.ts:3` bỏ sót trường hợp danh sách trống. Xem thêm.', 'a.ts:3 bỏ sót trường hợp danh sách trống.'],
      ['\n---\nlacks a check', 'lacks a check.'],
      ['', ''],
      ['x'.repeat(400), `${'x'.repeat(280)}…`],
   ]) assert.equal(runs.firstWords(report), said);
});

test('a bot with nothing new for five minutes is said to be quiet, only while it works, and a job gets its task later', async () => {
   const all = await begin(small());
   const code = await all.bot('c1');
   assert.equal(all.at('c1').quiet, undefined);
   const since = Date.now() - 6 * 60_000;
   all.workers.get(code.id).active = since;
   assert.equal(all.at('c1').quiet, since);
   all.workers.get(code.id).active = Date.now();
   assert.equal(all.at('c1').quiet, undefined);
   await all.it.named(all.id, 'KV-9');
   assert.deepEqual(all.view().task, { identifier: 'KV-9', title: 'cancel an order' });
   assert.deepEqual([all.view().goal, all.view().rounds], ['Orders can be cancelled.', 3]);
   all.workers.get(code.id).active = since;
   await all.done(code, 'Nothing to change');
   await all.bot('rc');
   assert.equal(all.at('c1').quiet, undefined);
});

test('no step that changes code begins without the person’s yes to this very plan, and without their choice of how commands run', async () => {
   const flow = small();
   const agreed = agree(flow);
   const all = await begin(flow, { start: false, agreed });
   const bad = (change) => ({ ...structuredClone(agreed), ...change(structuredClone(agreed)) });
   await refused(all.start(bad(({ plan }) => ({ plan: { ...plan, goal: 'something else' } }))), /plan changed/);
   await refused(all.start(bad(({ consent }) => ({ consent: { ...consent, plan: { ...consent.plan, rev: 2 } } }))), /plan changed/);
   const wider = structuredClone(flow);
   wider.steps[1].access = 'full';
   await refused(all.start(agreed, { flow: wider }), /plan changed/);
   const forced = agree(flow, { steps: agreed.plan.steps.map((one) => (one.id === 'rc' ? { ...one, skip: 'no need' } : one)) });
   await refused(all.start(forced), /cannot be passed over/);
   all.set = { team: {} };
   await refused(all.start(), /Choose first whether the bots run commands/);
   assert.equal(all.it.views().length, 0);
   all.set = { team: {}, commands: 'ask' };
   await all.start();
   await refused(all.start(), /started already/);
   await all.bot('c1');
});

test('the access of a bot: the choice for the project, the ceiling of its own before that, and never more than was agreed to', async () => {
   const { accessFor } = plans;
   assert.deepEqual(['claude', 'codex', 'antigravity', 'opencode'].map((agent) => accessFor('code', agent, undefined, 'alone')), ['auto', 'edit', 'edit', 'edit']);
   assert.deepEqual([accessFor('test', 'claude', undefined, 'alone'), accessFor('test', 'codex', undefined, 'alone'), accessFor('test', 'opencode', undefined, 'alone')], ['auto', 'edit', 'ask']);
   assert.deepEqual([accessFor('rc', 'claude', undefined, 'alone'), accessFor('ba', 'claude', undefined, 'alone')], ['read', 'read']);
   assert.equal(accessFor('code', 'claude', { access: 'ask' }, 'alone'), 'ask');
   assert.equal(accessFor('code', 'codex', { access: 'auto' }), 'edit');
   assert.deepEqual([plans.asksStill('code', 'opencode', undefined, 'alone'), plans.asksStill('code', 'claude', undefined, 'alone')], [true, false]);

   const flow = small();
   flow.steps[1].access = 'auto';
   const all = await begin(flow, { set: { team: {}, commands: 'alone' } });
   assert.equal((await all.bot('c1')).permission, 'auto');
   all.set = { team: { code: { access: 'ask' } }, commands: 'alone' };
   all.it.lowered(all.main);
   assert.deepEqual(all.lowered, [['w1', 'default']]);
   // Agreed to with less, more in the panel later gives no more. VI: Đã đồng ý với mức thấp thì sau đó bảng Đội cho cao hơn cũng không thêm quyền.
   const low = small();
   low.steps[1].access = 'ask';
   const other = await begin(low, { set: { team: { code: { access: 'full' } }, commands: 'alone' } });
   assert.equal((await other.bot('c1')).permission, 'default');
});

test('a command that seems stuck is stopped by a press for that very command, and only its bot goes on another way', async () => {
   const all = await begin(small(), { set: { team: {}, commands: 'alone' } });
   const { id } = await all.bot('c1');
   const command = { id: 'run-1', command: 'pnpm build --filter shop', since: Date.now() - 9 * 60_000, last: 'Collecting page data…' };
   all.command = command;
   assert.deepEqual(all.it.running(all.id), [], 'a bot that shows signs of work is left alone');
   await assert.rejects(all.it.unstick(all.id, 'c1', 'run-1'), /does not run any more/);
   all.workers.get(id).active = Date.now() - 6 * 60_000;
   assert.deepEqual(all.it.running(all.id), [{ ...command, step: 'c1' }]);
   // The command on the card has ended and another runs. VI: Lệnh trên thẻ đã xong và lệnh khác đang chạy.
   await assert.rejects(all.it.unstick(all.id, 'c1', 'run-0'), /does not run any more/);
   assert.deepEqual(all.halted, []);
   await all.it.unstick(all.id, 'c1', 'run-1');
   assert.deepEqual(all.halted, [id]);
   assert.equal(all.notes.at(-1).words.en, 'You stopped the command of Code. It will try another way.');
   all.it.broke(id, 'Interrupted by the user.');
   assert.match(all.wentOn[0][1], /run for 9 min with nothing new:\n\npnpm build --filter shop\n\n.*try another way/);
   await all.it.tick();
   assert.deepEqual([all.at('c1').state, all.wentOn.length, all.opened.length, all.view().asks], ['run', 1, 1, []], 'it is no failure of the bot');
   // Nothing is known to run, or the job is paused: no card. VI: Không biết có lệnh nào chạy, hoặc việc đang tạm dừng: không có thẻ.
   all.command = undefined;
   assert.deepEqual(all.it.running(all.id), []);
   all.command = command;
   await all.it.pause(all.id, 'person');
   assert.deepEqual(all.it.running(all.id), []);
});

test('from “run by itself” to “ask”, a Codex bot at work stops its turn and goes on with less; that is no failure of it', async () => {
   const flow = small();
   Object.assign(flow.steps[1], { agent: 'codex', access: 'edit' });
   const all = await begin(flow, { set: { team: {}, commands: 'alone' } });
   const { id, permission } = await all.bot('c1');
   assert.equal(permission, 'acceptEdits');
   all.keeps = true;
   all.set = { team: {}, commands: 'ask' };
   all.it.lowered(all.main);
   await until(() => all.halted.length, 'its turn is stopped');
   assert.deepEqual([all.lowered, all.halted], [[[id, 'default']], [id]]);
   all.it.broke(id, 'Interrupted by the user.');
   assert.match(all.wentOn[0][1], /lowered what you may do/);
   await all.it.tick();
   assert.deepEqual([all.at('c1').state, all.wentOn.length, all.opened.length, all.view().asks], ['run', 1, 1, []]);
   // The next stop is one of its own again. VI: Lần dừng kế tiếp lại là của chính nó.
   all.it.broke(id, 'crashed');
   await until(() => all.wentOn.length + all.opened.length > 2, 'it is started again as after any fault');
});

test('Flowie closed in the middle: the bot at work goes on in its session, nothing is opened twice, and nothing opens without the window', async () => {
   const all = await begin(small());
   const code = await all.bot('c1');
   all.write(code, 'half.ts', 'half');
   all.window = false;
   all.open();
   await all.it.ready;
   await all.it.tick();
   await new Promise((next) => setTimeout(next, 100));
   assert.deepEqual([all.wentOn.length, all.opened.length], [0, 1]);
   all.window = true;
   await all.it.tick();
   await until(() => all.wentOn.length, 'the bot goes on');
   await all.it.tick();
   assert.deepEqual([all.wentOn.map(([id]) => id), all.opened.length, all.at('c1').state], [['w1'], 1, 'run']);
   await all.done(code);
   assert.equal((await all.bot('rc')).step, 'rc');
   // Its worker is gone with the restart: another takes the work up. VI: Worker của nó đã mất sau khi mở lại: worker khác làm tiếp.
   all.workers.delete('w2');
   all.open();
   await all.it.ready;
   await all.it.tick();
   assert.match((await all.bot('rc', 2)).brief, /Another agent began this/);
});

test('a bot whose program went away is told in words, and its number only in what the agent wrote', async () => {
   const all = await begin(small());
   const gone = 'Claude Code process exited with code 4294967295';
   all.it.broke((await all.bot('c1')).id, gone);
   const again = await all.bot('c1', 2);
   assert.equal(all.notes.at(-1).words.en, 'Code goes again: The program of the agent was shut down in the middle');
   assert.match(again.brief, /exited with code 4294967295/);
   all.it.broke(again.id, gone);
   await until(() => all.ask(), 'the question');
   assert.equal(all.ask().text.vi, 'Chương trình của agent bị tắt giữa chừng. Phần đã làm còn nguyên trong worktree.');
   assert.equal(all.ask().said, gone);
});

test('a bot that stops is started again once, then the person is asked; a closed session asks at once', async () => {
   const all = await begin(small());
   const code = await all.bot('c1');
   all.it.broke(code.id, 'The tool gave no result');
   const again = await all.bot('c1', 2);
   assert.match(again.brief, /You stopped before this was done \(The tool gave no result\)/);
   all.it.broke(again.id, 'The tool gave no result');
   await until(() => all.ask(), 'the question');
   assert.deepEqual([all.ask().why, all.ask().options.map(({ id }) => id)], ['stuck', ['again', 'agent:codex', 'me', 'stop']]);
   await all.it.tick();
   assert.equal(all.opened.length, 2);
   await all.it.resume(all.id);
   const third = await all.bot('c1', 3);
   all.it.quiet(third.id, 'Hello');
   await until(() => all.told.length, 'the reminder');
   assert.match(all.told[0][1], /worker done/);
   all.it.quiet(third.id, 'I think it works');
   await until(() => all.ask(), 'the question');
   assert.equal(all.ask().said, 'I think it works');
   // Done after all: the question goes. VI: Cuối cùng vẫn xong: câu hỏi biến mất.
   await all.done(third);
   assert.deepEqual([all.at('c1').state, all.view().asks], ['done', []]);
   all.it.broke((await all.bot('rc')).id);
   await until(() => all.ask(), 'the question');
   assert.equal(all.opened.length, 4);
});

test('out of usage: the person chooses, another agent goes on, and the other steps are not held', async () => {
   const flow = twin();
   flow.steps[2].agent = 'codex';
   const all = await begin(flow);
   const [one, two] = [await all.bot('c1'), await all.bot('c2')];
   all.it.broke(one.id, "You've hit your usage limit");
   await until(() => all.ask(), 'the question');
   assert.equal(all.ask().why, 'limit');
   all.write(two, 'b.ts', 'b');
   await all.done(two);
   assert.equal(all.at('c2').state, 'done');
   const other = all.ask().options.find(({ id }) => id.startsWith('agent:'));
   assert.equal(other?.id, 'agent:codex');
   await all.say(other.id);
   const next = await all.bot('c1', 2);
   assert.deepEqual([next.agent, /Another agent began this/.test(next.brief)], ['codex', true]);
});

// `later`: how far the clock was put on. VI: `later`: đồng hồ đã được vặn tới bao nhiêu.
const clocked = (t) => {
   const now = Date.now;
   const clock = { later: 0 };
   t.mock.method(Date, 'now', () => now() + clock.later);
   return clock;
};
const MIN = 60_000;

test('no network: the bot is tried again after 1, 4 and 10 minutes, a press tries it now, and only then the person decides (DTD-2473)', async (t) => {
   const all = await begin(small());
   const clock = clocked(t);
   const errors = ['API Error: Connection error.', 'API Error: 529 {"type":"overloaded_error"}', 'stream disconnected before completion: error sending request'];
   let code = await all.bot('c1');
   for (const [index, wait] of [1, 4, 10].entries()) {
      all.it.broke(code.id, errors[index]);
      await until(() => all.ask(), 'the card that says it waits');
      const { why, until: when, title, text, options } = all.ask();
      assert.deepEqual([why, Math.round((when - Date.now()) / MIN), options.map(({ id }) => id), options[0].label.vi], ['stuck', wait, ['again', 'agent:codex', 'me', 'stop'], 'Thử ngay']);
      assert.match(title.vi, /^Code tạm dừng, tự thử lại lúc \d\d:\d\d/);
      assert.match(text.vi, new RegExp(`Lần ${index + 1}/3`));
      assert.deepEqual([jobs.jobsOf([all.view()], [])[0].state, all.view().rests], ['run', true], 'nobody has to do anything, and it holds no place');
      clock.later += wait * MIN - 2000;
      await all.it.tick();
      assert.equal(all.opened.length, index + 1, 'not before its time');
      clock.later += 3000;
      await all.it.tick();
      code = await all.bot('c1', index + 2);
      assert.deepEqual(all.view().asks, []);
      assert.match(code.brief, /You stopped before this was done/);
   }
   all.it.broke(code.id, errors[0]);
   await until(() => all.ask(), 'the question');
   assert.deepEqual([all.ask().until, all.ask().options[0].label.en, jobs.jobsOf([all.view()], [])[0].state], [undefined, 'Try again', 'broken']);
   clock.later += 60 * MIN;
   await all.it.tick();
   assert.equal(all.opened.length, 4, 'the person decides now');
   // By hand it goes at once and may wait anew. VI: Bấm tay thì chạy ngay và lại được chờ từ đầu.
   await all.say('again');
   all.it.broke((await all.bot('c1', 5)).id, errors[0]);
   await until(() => all.ask(), 'it waits again');
   assert.equal(Math.round((all.ask().until - Date.now()) / MIN), 1);
   await all.say('again');
   await all.bot('c1', 6);
});

test('a bot that waits for the network starts nothing while it is paused or the app is closed, and keeps its time over a restart (DTD-2473)', async (t) => {
   const all = await begin(small());
   const clock = clocked(t);
   all.it.broke((await all.bot('c1')).id, 'getaddrinfo ENOTFOUND api.example.com');
   await until(() => all.ask(), 'the card');
   clock.later = 2 * MIN;
   all.window = false;
   await all.it.tick();
   assert.deepEqual([all.opened.length, all.view().asks.length], [1, 1]);
   await all.it.pause(all.id, 'person');
   all.window = true;
   await all.it.tick();
   assert.equal(all.opened.length, 1);
   await all.it.resume(all.id);
   const again = await all.bot('c1', 2);
   all.it.broke(again.id, 'socket hang up');
   await until(() => all.ask(), 'the card');
   all.open();
   await all.it.ready;
   await all.it.tick();
   assert.equal(all.opened.length, 2);
   clock.later += 5 * MIN;
   await all.it.tick();
   await all.bot('c1', 3);
});

test('not signed in and not allowed: the person is asked at once (DTD-2473)', async () => {
   const all = await begin(small());
   all.it.broke((await all.bot('c1')).id, 'API Error: 401 {"type":"error","error":{"type":"authentication_error"}}');
   await until(() => all.ask(), 'the question');
   assert.deepEqual([all.opened.length, all.ask().until], [1, undefined]);
   assert.match(all.ask().text.vi, /^Claude Code chưa đăng nhập\. Mở một ô Terminal[^.]*`\/login`\. Phần đã làm/);
   await all.say('again');
   all.it.broke((await all.bot('c1', 2)).id, 'API Error: 403 Your account does not have access');
   await until(() => all.ask(), 'the question');
   assert.deepEqual([all.opened.length, all.ask().until], [2, undefined]);
});

test('out of usage with a known time: the same bot goes on by itself then, and a new limit sets a new time (DTD-2473)', async (t) => {
   const all = await begin(small());
   const clock = clocked(t);
   all.resets = Date.now() + 90 * MIN;
   const code = await all.bot('c1');
   all.it.broke(code.id, "You've hit your usage limit");
   await until(() => all.ask(), 'the card');
   assert.deepEqual([all.ask().until, all.ask().options.map(({ id }) => id), jobs.jobsOf([all.view()], [])[0].state], [all.resets, ['agent:codex', 'again', 'stop'], 'run']);
   assert.match(all.ask().title.vi, /^Code hết lượt dùng, tự làm tiếp lúc \d\d:\d\d/);
   await all.it.tick();
   clock.later = 91 * MIN;
   all.window = false;
   await all.it.tick();
   assert.deepEqual(all.wentOn, []);
   all.window = true;
   // Words that begin no turn are said again, but not at each look. VI: Lời không mở được lượt nào thì được nhắn lại, nhưng không phải ở mỗi lần xem.
   all.deaf = true;
   for (let at = 0; at < 3; at += 1) await all.it.tick();
   assert.deepEqual([all.wentOn.length, all.view().asks.length], [1, 1]);
   all.deaf = false;
   clock.later += 6 * MIN;
   await all.it.tick();
   assert.deepEqual([all.wentOn.map(([id]) => id), all.at('c1').state, all.view().asks, all.opened.length], [['w1', 'w1'], 'run', [], 1], 'the same bot in its own session');
   // Still out, and told a time that is almost here: never sooner than a minute. VI: Vẫn hết, và giờ báo về gần như ngay bây giờ: không bao giờ sớm hơn một phút.
   all.resets = Date.now() + 500;
   all.it.broke(code.id, 'usage limit reached');
   await until(() => all.ask(), 'the card');
   assert.ok(all.ask().until - Date.now() > 50_000);
   clock.later += 2 * MIN;
   await all.it.tick();
   assert.equal(all.at('c1').state, 'run');
   // No time known: the person chooses, as before. VI: Không biết giờ: người dùng chọn, như trước.
   all.resets = undefined;
   all.it.broke(code.id, 'usage limit reached');
   await until(() => all.ask(), 'the question');
   assert.deepEqual([all.ask().until, all.ask().title.en, jobs.jobsOf([all.view()], [])[0].state], [undefined, 'Code is out of usage. Who goes on?', 'ask']);
   clock.later += 600 * MIN;
   await all.it.tick();
   assert.equal(all.at('c1').state, 'limit');
});

test('the PM cannot run: a question goes to the person in the bot’s own words with a box for the answer, which the bot gets itself (DTD-2473)', async () => {
   const all = await begin(small());
   const code = await all.bot('c1');
   const cards = () => all.notes.filter(({ kind }) => kind === 'choices');
   all.down = true;
   all.it.asksPm(code.id, 'Which currency?\nEuro or pound');
   for (let at = 0; at < 2; at += 1) await all.it.tick();
   assert.deepEqual(cards().map(({ text, options, by }) => [text, options, by.en]), [['Which currency?\nEuro or pound', [], 'Code']]);
   assert.deepEqual([all.at('c1').state, all.at('c1').question.card, all.woken.length], ['ask', cards()[0].card, 1]);
   await all.it.tell(all.id, 'c1', 'Euro');
   assert.match(all.told.at(-1)[1], /^The person wrote this to you[\s\S]*Euro$/);
   assert.deepEqual([all.at('c1').state, all.notes.at(-1), all.settled], ['run', { kind: 'say', text: 'Euro', by: 'desktop', card: cards()[0].card }, [[all.id, 'c1']]]);

   // Pressed while the PM still ran, which then failed: the bot gets that answer, and nobody is asked again. VI: Đã bấm lúc PM còn chạy, rồi PM lỗi: bot nhận câu trả lời đó, và không ai bị hỏi lại.
   all.down = false;
   const ask = async (text) => {
      all.it.asksPm(code.id, text);
      await all.it.askPerson(all.id, 'c1', text, ['Yes', 'No'], (line) => all.notes.push({ ...line, options: ['Yes', 'No'] }));
      return all.at('c1').question.card;
   };
   const sent = [];
   const send = async (...what) => void sent.push(what);
   await all.it.press(all.id, await ask('With tax?'), 1, send);
   assert.equal(sent[0][2], 'c1');
   all.down = true;
   await all.it.tick();
   assert.match(all.told.at(-1)[1], /^The person wrote this to you[\s\S]*No$/);
   // And pressed while it cannot run: the bot has it at once. VI: Còn bấm lúc PM không chạy được thì bot nhận ngay.
   all.down = false;
   const card = await ask('With rounding?');
   all.down = true;
   await all.it.press(all.id, card, 0, send);
   assert.match(all.told.at(-1)[1], /Yes$/);
   assert.deepEqual([sent.length, all.told.length, all.settled.length, cards().filter(({ options }) => !options.length).length], [1, 3, 3, 1]);
   // A phone writes in the bot's own chat, where it may write anyway: that answers the card too. VI: Điện thoại viết vào chat của chính bot, nơi nó vốn được viết: cũng là trả lời thẻ đó.
   all.it.asksPm(code.id, 'Which bank?');
   await all.it.tick();
   const open = all.at('c1').question.card;
   all.it.heard(code.chatId ?? 'chat-w1', 'say', 'Any bank');
   assert.deepEqual([all.at('c1').question, all.at('c1').state, all.notes.at(-1).text, all.notes.at(-1).card], [undefined, 'run', 'Any bank', open]);
});

test('branches of bots that wrote at once are merged by Flowie; a conflict goes back to the bot with the merge open in its worktree', async () => {
   const all = await begin(twin());
   const [one, two] = [await all.bot('c1'), await all.bot('c2')];
   assert.notEqual(one.where, two.where);
   all.write(one, 'readme.md', 'from one\n');
   all.write(two, 'readme.md', 'from two\n');
   await all.done(one);
   await all.done(two);
   const settle = await all.bot('c2', 2);
   assert.match(settle.brief, /Flowie began the merge in your worktree[\s\S]*readme\.md/);
   assert.equal(git(all.root, 'status', '--porcelain'), '');
   assert.match(readFileSync(join(settle.where, 'readme.md'), 'utf8'), /<<<<<<< /);
   // Said done with the marks still there: nothing is committed. VI: Báo xong khi dấu xung đột còn đó: không commit gì.
   assert.match(await all.done(settle), /still have conflict marks:\s+readme\.md/);
   await until(() => all.ask(), 'the question');
   all.write(settle, 'readme.md', 'from both\n');
   await all.done(settle);
   await all.bot('rc');
   assert.equal(readFileSync(join(all.root, 'readme.md'), 'utf8').trim(), 'from both');
   // The first bot writes in the worktree of the job itself. VI: Bot đầu tiên viết ngay trong worktree của việc.
   git(all.root, 'merge-base', '--is-ancestor', 'w2', 'HEAD');
});

test('what Flowie does not commit: a file that may hold secrets, on another branch, in the main folder, without a name, or against a hook', async () => {
   const all = await begin(small());
   const code = await all.bot('c1');
   all.write(code, '.env', 'PASSWORD=made-up');
   all.write(code, 'order.ts', 'one');
   const before_ = git(all.root, 'rev-parse', 'HEAD');
   const kept = () => git(all.root, 'rev-parse', 'HEAD') === before_ && git(all.root, 'diff', '--cached', '--name-only') === '';
   assert.match(await all.done(code), /ask the person/);
   assert.match(all.ask().text.en, /\.env/);
   assert.ok(!JSON.stringify(all.view()).includes('made-up'));
   assert.ok(kept());
   assert.deepEqual(all.ask().options.map(({ id }) => id), ['again', 'stop']);

   // The person ignores it, but the worktree is on another branch by now. VI: Người dùng cho file vào ignore, nhưng worktree lúc này đã ở nhánh khác.
   // Added to the index meanwhile, as a commit that failed leaves it, it is still seen. VI: Đã vào index trong lúc đó, như lần commit hỏng để lại, thì vẫn bị thấy.
   git(all.root, 'add', '-A');
   await all.say('again');
   assert.match(all.ask().text.en, /\.env/);
   assert.deepEqual([git(all.root, 'diff', '--cached', '--name-only'), existsSync(join(all.root, '.env'))], ['order.ts', true]);
   git(all.root, 'reset', '-q');
   writeFileSync(join(all.root, '.gitignore'), '.env\n');
   git(all.root, 'checkout', '-q', '-b', 'elsewhere');
   await all.say('again');
   assert.match(all.ask().text.en, /is on elsewhere and not on kv-7/);
   assert.ok(kept());
   git(all.root, 'checkout', '-q', 'kv-7');

   all.git = ['-c', 'user.name=', '-c', 'user.email='];
   await all.say('again');
   assert.match(all.ask().text.en, /no name and email/);
   assert.ok(kept());
   assert.equal(all.opened.length, 1, 'no bot does the step again for this');
   all.git = [...NAMED, '-c', 'commit.gpgsign=true', '-c', 'gpg.program=no-such-program'];
   await all.say('again');
   assert.match(all.ask().text.en, /has to be signed/);
   all.git = NAMED;
   await all.say('again');
   assert.deepEqual([all.at('c1').state, git(all.root, 'ls-files').split('\n')], ['done', ['.gitignore', 'order.ts', 'readme.md']]);

   // Work in the main folder of the project is never committed. VI: Không bao giờ commit ở thư mục chính của dự án.
   const other = await begin(small());
   const bot = await other.bot('c1');
   other.workers.get(bot.id).worktreeId = other.main;
   writeFileSync(join(other.main, 'loose.ts'), 'x');
   await other.done(bot);
   assert.match(other.ask().text.en, /nothing was committed/);
   assert.equal(git(other.main, 'status', '--porcelain'), '?? loose.ts');
});

test('a hook that refuses sends the step back with its words; one that never ends is stopped with what it started', async () => {
   const hook = (all, words) => {
      const file = join(all.main, '.git', 'hooks', 'pre-commit');
      writeFileSync(file, `#!/bin/sh\n${words}\n`);
      chmodSync(file, 0o755);
   };
   const all = await begin(small());
   hook(all, 'test -f fixed.ts || { echo "order.ts has no test" >&2; exit 1; }');
   const code = await all.bot('c1');
   all.write(code, 'order.ts', 'one');
   assert.match(await all.done(code), /order\.ts has no test/);
   const again = await all.bot('c1', 2);
   assert.match(again.brief, /order\.ts has no test/);
   all.write(again, 'fixed.ts', 'x');
   await all.done(again);
   assert.equal(all.at('c1').state, 'done');

   const slow = await begin(small());
   hook(slow, 'echo checking; sleep 4; touch late.txt');
   slow.limit = 1500;
   const bot = await slow.bot('c1');
   slow.write(bot, 'order.ts', 'one');
   assert.match(await slow.done(bot), /took too long and was stopped[\s\S]*checking/);
   await new Promise((next) => setTimeout(next, 3500));
   assert.ok(!existsSync(join(slow.root, 'late.txt')), 'what the hook started is stopped too');
   hook(slow, 'exit 0');
   await slow.done(await slow.bot('c1', 2));
   assert.equal(slow.at('c1').state, 'done');
});

test('a hook of a merge that never ends: the merge is undone, no lock is left, and the person’s word starts it again', async () => {
   const all = await begin(twin());
   const file = join(all.main, '.git', 'hooks', 'pre-merge-commit');
   writeFileSync(file, '#!/bin/sh\necho checking the merge\nsleep 5\n');
   chmodSync(file, 0o755);
   const [one, two] = [await all.bot('c1'), await all.bot('c2')];
   all.write(one, 'a.ts', 'a');
   all.write(two, 'b.ts', 'b');
   await all.done(one);
   all.limit = 2000;
   await all.done(two);
   await until(() => all.ask(), 'the question');
   assert.deepEqual([all.ask().why, /too long/.test(all.ask().text.en), /checking the merge/.test(all.ask().said)], ['stuck', true, true]);
   assert.equal(git(all.root, 'status', '--porcelain'), '');
   assert.throws(() => git(all.root, 'rev-parse', '-q', '--verify', 'MERGE_HEAD'));
   assert.ok(!existsSync(git(all.root, 'rev-parse', '--path-format=absolute', '--git-path', 'index.lock')));
   writeFileSync(file, '#!/bin/sh\nexit 0\n');
   await all.say('again');
   await all.bot('rc');
   git(all.root, 'merge-base', '--is-ancestor', 'w2', 'HEAD');

   // One that cannot be undone is said, and nothing goes on over it. VI: Lần gộp không huỷ được thì nói rõ, và không gì đi tiếp trên nó.
   const bad = await begin(twin());
   writeFileSync(join(bad.main, '.git', 'hooks', 'pre-merge-commit'), '#!/bin/sh\nexit 1\n');
   chmodSync(join(bad.main, '.git', 'hooks', 'pre-merge-commit'), 0o755);
   const [three, four] = [await bad.bot('c1'), await bad.bot('c2')];
   bad.write(three, 'a.ts', 'a');
   bad.write(four, 'b.ts', 'b');
   await bad.done(three);
   bad.stays = true;
   await bad.done(four);
   await until(() => bad.ask(), 'the question');
   assert.match(bad.ask().text.en, /still open in the worktree/);
   assert.equal(bad.opened.length, 2);
});

test('paused, words of the person, and a question of a bot', async () => {
   const all = await begin(small());
   const code = await all.bot('c1');
   await all.it.pause(all.id, 'person');
   assert.deepEqual([all.view().paused, all.halted], ['person', ['w1']]);
   // Its turn was cut short for this, which is no failure. VI: Lượt của nó bị cắt vì việc này, không phải lỗi.
   all.it.broke(code.id, 'interrupted');
   all.it.quiet(code.id, '');
   await all.it.tick();
   assert.deepEqual([all.at('c1').state, all.opened.length, all.told.length], ['run', 1, 0]);
   await all.it.resume(all.id);
   assert.deepEqual([all.view().paused, all.wentOn.map(([id]) => id)], [undefined, ['w1']]);

   assert.equal(all.it.asksPm(code.id, 'Which currency?'), true);
   assert.match(all.woken[0].text, /Which currency\?[\s\S]*flowie job tell KV-7 --step c1/);
   await all.it.tell(all.id, 'c1', 'Euro', 'pm');
   assert.match(all.told.at(-1)[1], /The PM passes this on[\s\S]*Euro/);
   // Kept for one that has not begun. VI: Được giữ cho bot chưa bắt đầu.
   await all.it.tell(all.id, 'rc', 'Look at the rounding.');
   await all.done(code);
   assert.match((await all.bot('rc')).words, /The person wrote this to you before you began[\s\S]*Look at the rounding/);
   // Words for work that is done have it done again. VI: Lời cho việc đã xong thì việc được làm lại.
   await all.it.tell(all.id, 'c1', 'Pounds after all.', 'pm');
   assert.match((await all.bot('c1', 2)).words, /passes this on[\s\S]*Pounds after all/);
   assert.equal(all.at('rc').state, 'idle');
});

test('a question the PM leaves open: it is called once more, then the person is asked, also when Flowie closes in between (DTD-2443)', async () => {
   const all = await begin(small());
   const code = await all.bot('c1');
   const again = () => (all.open(), all.it.ready);
   all.it.asksPm(code.id, 'Which currency?');
   await all.it.tick();
   assert.deepEqual([all.woken.map(({ why }) => why), all.at('c1').state, all.at('c1').note.en], [['question'], 'run', 'Waits for the PM to answer'], 'a PM at work is left alone');
   // It is one question when a bot that was started again asks the same. VI: Bot được mở lại mà hỏi đúng câu đó thì vẫn là một câu hỏi.
   all.it.asksPm(code.id, 'Which currency?');
   await again();
   all.rests = true;
   await all.it.tick();
   assert.deepEqual(all.woken.map(({ why }) => why), ['question', 'unanswered']);
   assert.match(all.woken[1].text, /Which currency\?[\s\S]*flowie job tell KV-7 --step c1/);
   all.rests = false;
   await all.it.tick();
   assert.equal(all.notes.some(({ kind }) => kind === 'note'), false, 'the PM has the time of its turn');
   await again();
   all.rests = true;
   for (let at = 0; at < 3; at += 1) await all.it.tick();
   await again();
   await all.it.tick();
   assert.equal(all.woken.length, 2, 'never called again');
   const [note, ...more] = all.notes.filter(({ kind }) => kind === 'note');
   assert.match(note.words.vi, /PM chưa trả lời: Which currency\?/);
   assert.deepEqual([more, all.at('c1').state, all.at('c1').note.en, all.at('c1').question.text], [[], 'ask', 'Waits for your answer', 'Which currency?']);
   await all.it.tell(all.id, 'c1', 'Euro', 'pm');
   await all.it.tick();
   assert.deepEqual([all.at('c1').state, all.at('c1').note, all.at('c1').question, all.woken.length], ['run', undefined, undefined, 2]);

   // Another question is a new one; the person who writes to the bot itself has answered it. VI: Câu hỏi khác là câu mới; người dùng viết thẳng cho bot là đã trả lời.
   all.it.asksPm(code.id, 'Which bank?');
   await all.it.tick();
   assert.deepEqual(all.woken.slice(2).map(({ why }) => why), ['question', 'unanswered']);
   all.it.heard(code.chatId ?? 'chat-w1', 'say', 'Any bank');
   await all.it.tick();
   await all.it.tick();
   assert.deepEqual([all.woken.length, all.notes.filter(({ kind }) => kind === 'note').length, all.at('c1').state], [4, 1, 'run']);
   // The thread says who spoke. VI: Luồng việc ghi đúng ai đã nói.
   assert.deepEqual(all.logged.filter(({ kind }) => kind === 'say' || kind === 'said').map(({ kind, step, text, by, to }) => [kind, step, text, by ?? to]), [['said', 'c1', 'Which currency?', 'pm'], ['say', 'c1', 'Euro', 'pm'], ['said', 'c1', 'Which bank?', 'pm'], ['say', 'c1', 'Any bank', undefined]]);
});

test('a person the PM has asked gets the time to answer before Flowie asks for it, and the bot does not wait for ever (DTD-2444)', async (t) => {
   const all = await begin(small());
   const code = await all.bot('c1');
   const now = Date.now;
   let later = 0;
   t.mock.method(Date, 'now', () => now() + later);
   const asked = () => all.notes.filter(({ kind }) => kind === 'note').length;
   all.rests = true;
   all.it.asksPm(code.id, 'Which currency?');
   await all.it.tick();
   all.spoke = Date.now();
   later = 14 * 60_000;
   for (let at = 0; at < 2; at += 1) await all.it.tick();
   all.open();
   await all.it.ready;
   await all.it.tick();
   assert.deepEqual([all.woken.map(({ why }) => why), asked(), all.at('c1').state], [['question', 'unanswered'], 0, 'run'], 'asked by the PM only');
   later = 16 * 60_000;
   for (let at = 0; at < 2; at += 1) await all.it.tick();
   assert.deepEqual([all.woken.length, asked(), all.at('c1').state], [2, 1, 'ask'], 'brought out once');
   // Words from before the question asked nothing of it. VI: Lời viết trước câu hỏi thì chưa hỏi gì về nó.
   await all.it.tell(all.id, 'c1', 'Euro', 'pm');
   later = 17 * 60_000;
   all.it.asksPm(code.id, 'Which bank?');
   for (let at = 0; at < 2; at += 1) await all.it.tick();
   assert.equal(asked(), 2);
});

test('the PM passes a question on with answers to press: the card lives as long as the question (DTD-2444)', async () => {
   const all = await begin(small());
   const code = await all.bot('c1');
   const shown = [];
   const offer = (options, text = 'Which currency?', step = 'c1') => all.it.askPerson(all.id, step, text, options, (line) => shown.push(line));
   const sent = [];
   const pick = (card, index = 0, send = async (...what) => void sent.push(what)) => all.it.press(all.id, card, index, send);

   await refused(offer(['Euro', 'Pound']), /no open question/);
   all.it.asksPm(code.id, 'EUR or GBP in `price.ts`?');
   await until(() => all.at('c1').note, 'the question is kept');
   assert.match(all.woken[0].text, /flowie job ask KV-7 --step c1[\s\S]*flowie job tell KV-7 --step c1/);
   // What an agent wrote is cleaned, and refused when too little or too much is left. VI: Chữ của agent được làm sạch, và bị từ chối khi còn quá ít hoặc quá nhiều.
   for (const wrong of [undefined, 'Euro', ['Euro', ' euro '], ['Euro', '', ' \u200b\n'], [{}, 7, 'Euro'], ['a', 'b', 'c', 'd', 'e']]) await refused(offer(wrong), /Give 2 to 4 different/);
   await refused(offer(['Euro', 'Pound'], ' \n '), /--text/);
   for (const step of ['rc', 'g', 'nothing']) await refused(offer(['Euro', 'Pound'], 'Which?', step), /no open question/);
   assert.deepEqual([shown, all.at('c1').state, all.at('c1').question], [[], 'run', undefined]);

   assert.match(await offer(['  Euro\nplease ', 'EURO PLEASE', '', `Pound ${'x'.repeat(200)}`]), /on the person's screen[\s\S]*end your turn/);
   const { card, ...line } = shown[0];
   assert.deepEqual(line, { kind: 'choices', job: all.id, task: all.view().task, by: all.at('c1').name, text: 'Which currency?', options: ['Euro please', `Pound ${'x'.repeat(74)}`] });
   assert.deepEqual([all.at('c1').state, all.at('c1').question.card], ['ask', card]);
   // The person has it: the PM at rest is not called, and nothing is said again, also after a restart.
   // VI: Người dùng đã có câu hỏi: PM đang nghỉ không bị gọi, và không nói lại gì, kể cả sau khi mở lại.
   all.rests = true;
   all.open();
   await all.it.ready;
   for (let at = 0; at < 2; at += 1) await all.it.tick();
   assert.deepEqual([all.woken.length, all.notes.filter(({ kind }) => kind === 'note').length, all.at('c1').question.card], [1, 0, card]);

   for (const index of [-1, 2, NaN]) await refused(pick(card, index), /closed/);
   await refused(pick('another'), /closed/);
   // Not taken: it stays open. VI: Gửi chưa được thì thẻ vẫn mở.
   await assert.rejects(pick(card, 0, () => Promise.reject(new Error('too many wait'))), /too many/);
   assert.equal(all.at('c1').question.card, card);
   const twice = await Promise.allSettled([pick(card), pick(card, 1)]);
   assert.deepEqual([twice.map(({ status }) => status), sent.map(([text]) => text)], [['fulfilled', 'rejected'], ['Euro please']]);
   assert.match(sent[0][1], /agrees to no plan, merge, deploy or access[\s\S]*flowie job tell KV-7 --step c1/);
   // The bot has no answer yet: a PM that forgets is called once more. VI: Bot chưa có câu trả lời: PM quên thì được gọi thêm một lần.
   assert.deepEqual([all.at('c1').state, all.at('c1').note.en, all.told.length], ['run', 'Waits for the PM to answer', 0]);
   // It stands still on purpose, so no command of it is offered to be stopped. VI: Bot đứng yên là có lý do, nên không mời ngắt lệnh nào của nó.
   [all.command, all.workers.get(code.id).active] = [{ id: 'run-1', command: 'pnpm dev', since: Date.now() - 9 * 60_000 }, Date.now() - 9 * 60_000];
   assert.deepEqual(all.it.running(all.id), []);
   all.command = undefined;
   await all.it.tick();
   assert.deepEqual(all.woken.map(({ why }) => why), ['question', 'unanswered']);

   // Each way the question ends closes its card. VI: Mỗi cách câu hỏi kết thúc đều đóng thẻ của nó.
   const opened = async (question) => {
      all.it.asksPm(code.id, question);
      await until(() => all.woken.at(-1).text.includes(question) && all.at('c1').note, question);
      await offer(['Yes', 'No']);
      return shown.at(-1).card;
   };
   for (const [question, ends] of [
      ['Told by the PM?', () => all.it.tell(all.id, 'c1', 'Euro', 'pm')],
      ['Written to the bot?', () => all.it.heard(code.chatId ?? 'chat-w1', 'say', 'Euro')],
      ['Asked something else?', () => (all.it.asksPm(code.id, 'And the bank?'), all.it.tell(all.id, 'rc', 'x'))],
      ['Stopped?', () => all.it.stop(all.id)],
   ]) {
      const open = await opened(question);
      assert.equal(all.at('c1').question.card, open);
      await ends();
      assert.equal(all.at('c1').question?.card, undefined, question);
      await refused(pick(open), /closed/);
   }
   assert.equal(sent.length, 1);
});

test('after a restart a bot whose words are lost is given them again, and the person is asked when it stays still (DTD-2423)', async (t) => {
   const all = await begin(small());
   await all.bot('c1');
   all.deaf = true;
   all.open();
   await all.it.ready;
   for (const times of [1, 2]) {
      await all.it.tick();
      await until(() => all.wentOn.length >= times, `told ${times} times`);
   }
   // Heard: nobody tells it again. VI: Đã nghe: không ai nhắc lại nữa.
   all.it.resumed('w1');
   const heard = all.wentOn.length;
   await all.it.tick();
   await new Promise((next) => setTimeout(next, 50));
   assert.deepEqual([all.wentOn.length, all.at('c1').state], [heard, 'run']);

   all.open();
   await all.it.ready;
   await all.it.tick();
   await until(() => all.wentOn.length > heard, 'told after the second restart');
   const now = Date.now();
   t.mock.method(Date, 'now', () => now + 5 * 60_000);
   // Time without the window does not count: only the app can open its chat. VI: Lúc không có cửa sổ thì không tính: chỉ app mới mở được chat của nó.
   all.window = false;
   await all.it.tick();
   await new Promise((next) => setTimeout(next, 50));
   all.window = true;
   await all.it.tick();
   await new Promise((next) => setTimeout(next, 50));
   assert.equal(all.at('c1').state, 'run');
   t.mock.method(Date, 'now', () => now + 10 * 60_000);
   await all.it.tick();
   await until(() => all.ask(), 'the person is asked');
   assert.deepEqual([all.ask().why, all.at('c1').state, all.opened.length], ['stuck', 'ask', 1]);
   // It goes on late after all: the question goes. VI: Rốt cuộc nó chạy tiếp: câu hỏi biến mất.
   all.it.resumed('w1');
   assert.deepEqual([all.view().asks, all.at('c1').state], [[], 'run']);
});

test('a run of 0.59.0 with a lead of its own goes on as it was, and its file is kept once before it is written', async () => {
   const all = await begin(small(), { start: false });
   const { id } = await all.it.start({ flow: small(), task: { identifier: 'KV-1', title: 'old one' }, worktreeId: all.root, lead: 'chat-1' });
   const prepared = await all.it.prepare({ step: 'c1' }, 'chat-1');
   all.workers.set('w1', { id: 'w1', chatId: 'c', worktreeId: all.root, agent: 'claude', status: 'running' });
   await all.it.began(prepared, 'w1', 'do it');
   // As that version writes it: no `v`. VI: Đúng như bản đó ghi: không có `v`.
   const { v, ...old } = JSON.parse(readFileSync(all.file, 'utf8'));
   assert.equal(v, 2);
   const text = JSON.stringify(old);
   writeFileSync(all.file, text);
   all.open();
   await all.it.ready;
   assert.equal(readFileSync(`${all.file}.before-pm`, 'utf8'), text);
   const view = () => all.it.views().find((one) => one.id === id);
   assert.deepEqual([view().led, view().steps[1].state], [undefined, 'run']);
   await refused(all.it.pause(id, 'person'), /can only be stopped|A chat of its own leads/);
   await all.it.tick();
   assert.deepEqual([all.wentOn, all.opened], [[], []], 'Flowie starts nothing in it');
   assert.equal(all.it.leadBy('chat-1')?.id, id);
   writeFileSync(join(all.root, 'x.ts'), 'x');
   git(all.root, 'add', '-A');
   git(all.root, 'commit', '-q', '-m', 'x');
   assert.match(await all.it.finished('w1', { summary: 'ok' }), /--step rc/);
   assert.equal(view().steps[1].state, 'done');
});

/* ---- the merge (DTD-2430) ---- */
const plain = () => ({ name: 'Plain', use: '', steps: [step('in', 'in'), step('code', 'c1'), step('rc', 'rc')], links: [line('in', 'c1'), line('c1', 'rc'), line('rc', 'c1', 'fail')] });
const ships = () => ({ name: 'Ships', use: '', steps: [step('in', 'in'), step('code', 'c1'), step('rc', 'rc'), step('gate', 'g'), step('dep', 'dep')], links: [line('in', 'c1'), line('c1', 'rc'), line('rc', 'g'), line('g', 'dep'), line('rc', 'c1', 'fail')] });
const M = 'flowie:merge';
const work = async (all, file = 'order.ts', words = 'one\n', time = 1) => {
   const bot = await all.bot('c1', time);
   if (file) all.write(bot, file, words);
   await all.it.finished(bot.id, { summary: 'Wrote it' });
   await all.it.finished((await all.bot('rc', time)).id, { summary: 'fine', verdict: 'pass' });
};
const card = async (all, other) => {
   await until(() => (all.ask()?.merge && all.ask().commit !== other), `the merge card; now ${JSON.stringify(all.view().steps.map((at) => [at.id, at.state, at.note?.en]))} ${JSON.stringify(all.view().asks.map(({ title, text }) => [title.en, text.en]))}`);
   return all.ask();
};
const press = async (all) => {
   const ask = all.ask();
   await all.it.merge(all.id, ask.id, ask.commit);
   await all.it.tick();
};

test('where the merge stands: before a deploy and its own gate, or at the end, and it is no yes to the deploy', () => {
   const order = (flow) => flowOf.withMerge(flow).links.filter(({ kind }) => kind !== 'fail').map(({ a, b }) => `${a}>${b}`).sort();
   assert.deepEqual(order(plain()), ['c1>rc', 'in>c1', `rc>${M}`].sort());
   const flow = flowOf.withMerge(ships());
   assert.deepEqual(order(ships()), ['in>c1', 'c1>rc', `rc>${M}`, `${M}>g`, 'g>dep'].sort());
   assert.deepEqual(flowOf.gatesFor(flow, 'dep').map((one) => one.id ?? one), flowOf.gatesFor(ships(), 'dep').map((one) => one.id ?? one));
   const bare = { ...ships(), steps: ships().steps.filter(({ id }) => id !== 'g'), links: [...ships().links.filter(({ a, b }) => a !== 'g' && b !== 'g'), line('rc', 'dep')] };
   assert.deepEqual(order(bare), ['in>c1', 'c1>rc', `rc>${M}`, `${M}>dep`].sort());
   assert.ok('problem' in flowOf.checkFlow(flow), 'nobody can draw a flow with this step');
});

test('only the button merges, for the commit on the card; the deploy is asked about after it', async () => {
   const all = await begin(ships(), { hosted: true });
   assert.equal(all.it.underway(), 1, 'its next step needs the window');
   await work(all);
   const ask = await card(all);
   assert.equal(ask.brief, undefined, 'a merge has no bot');
   assert.deepEqual([ask.step, ask.merge.into, ask.options.map(({ id }) => id)], [M, 'main', ['back', 'stop']]);
   assert.ok(ask.facts.some(({ ok, words }) => ok && words.en === 'No conflict with main'), JSON.stringify(ask.facts));
   assert.ok(!ask.facts.some(({ words }) => /security/.test(words.en)), 'its plan said that already');
   assert.ok(ask.facts.some(({ words }) => words.en === '+1 −0 lines'));
   assert.equal(all.view().rests, true);
   for (const option of ['yes', 'merge']) await refused(all.it.answer(all.id, ask.id, option, ask.commit), /no such answer/);
   await refused(all.it.merge(all.id, ask.id, 'a'.repeat(40)), /nothing was merged/);
   assert.equal(all.landings.length, 0);

   // A commit after the card: the old card merges nothing. VI: Có commit sau khi thẻ hiện: thẻ cũ không gộp gì.
   writeFileSync(join(all.root, 'late.ts'), 'late');
   git(all.root, 'add', '-A');
   git(all.root, 'commit', '-q', '-m', 'late');
   await refused(all.it.merge(all.id, ask.id, ask.commit), /changed after this card|no longer open/);
   assert.equal(all.landings.length, 0);
   await all.it.tick();
   await all.it.finished((await all.bot('rc', 2)).id, { summary: 'fine', verdict: 'pass' });
   const next = await card(all, ask.commit);
   await refused(all.it.merge(all.id, ask.id, ask.commit), /no longer open/);
   await press(all);
   await until(() => all.at(M).state === 'done', 'merged');
   assert.deepEqual(all.landings.map(({ branch, commit, into, title }) => [branch, commit, into, title]), [['kv-7', next.commit, 'main', 'KV-7: cancel an order']]);
   assert.equal(all.view().pull.state, 'merged');
   assert.ok(all.notes.some(({ what }) => what === 'merged'));
   await until(() => all.ask()?.deploy, 'the deploy is asked about by itself');
   assert.equal(all.ask().brief, 'brief of dep', 'and the card says what its bot was told');
   assert.equal(all.it.underway(), 0, 'it stands still until the person answers');
   assert.deepEqual(all.ask().options.map(({ id }) => id).filter((id) => id === 'yes' || id === 'pr'), ['yes'], 'its pull request is merged already');
   assert.equal(all.opened.some((one) => one.step === 'dep'), false);
});

test('what a job changed can be read before the merge and after it; sent back with words, its bot begins at once with them', async () => {
   const all = await begin(plain(), { hosted: true });
   await work(all);
   const ask = await card(all);
   assert.deepEqual(ask.merge, { into: 'main', plus: 1, minus: 0 });
   const shown = await all.it.changes(all.id);
   assert.match(shown.text, /^diff --git a\/order\.ts b\/order\.ts[\s\S]*\+one/);
   assert.equal(shown.cut, undefined);
   // File by file, for a phone, at the commit of the card. VI: Theo từng file, cho điện thoại, ở đúng commit của thẻ.
   const list = await all.it.changedFiles(all.id);
   assert.deepEqual(list, { commit: ask.commit, files: [{ status: 'A', path: 'order.ts', added: 1, removed: 0 }] });
   assert.match(await all.it.changedFile(all.id, ask.commit, 'order.ts'), /^diff --git a\/order\.ts b\/order\.ts[\s\S]*\+one/);
   for (const path of ['.', '', '*', 'README.md', '--stat']) await refused(all.it.changedFile(all.id, ask.commit, path), /did not change that file/);
   const woken = all.woken.length;
   await all.it.answer(all.id, ask.id, 'back', ask.commit, undefined, ' Call it “two” ');
   assert.match((await all.bot('c1', 2)).brief, /They wrote:\nCall it “two”/);
   assert.equal(all.notes.findLast(({ kind }) => kind === 'answer').words, 'Call it “two”', 'the room can show what was sent');
   assert.equal(all.woken.length, woken, 'the PM has nothing to ask');
   await work(all, 'order.ts', 'two\n', 2);
   const next = await card(all, ask.commit);
   await press(all);
   await until(() => all.view().state === 'done', 'the end');
   assert.equal(all.view().pull.into, 'main');
   await refused(all.it.changedFile(all.id, ask.commit, 'order.ts'), /newer commit/);
   assert.match(await all.it.changedFile(all.id, next.commit, 'order.ts'), /\+two/);
   assert.match((await all.it.changes(all.id)).text, /\+two/, 'also once it is in the main branch');
});

test('a conflict with the main branch shows no button: the bot that wrote it settles it, and everything is checked again', async () => {
   const all = await begin(plain(), { hosted: true });
   all.onMain(undefined, { 'order.ts': 'theirs\n' });
   await work(all, 'order.ts', 'ours\n');
   const again = await all.bot('c1', 2);
   assert.equal(all.ask(), undefined);
   assert.match(again.brief, /main changed the same lines[\s\S]*- order\.ts/);
   assert.match(readFileSync(join(all.root, 'order.ts'), 'utf8'), /<<<<<<<[\s\S]*theirs/);
   all.write(again, 'order.ts', 'both\n');
   await all.it.finished(again.id, { summary: 'Settled' });
   await all.it.finished((await all.bot('rc', 2)).id, { summary: 'fine', verdict: 'pass' });
   await card(all);
   assert.equal(git(all.root, 'show', 'HEAD:order.ts'), 'both');
   assert.equal(git(all.root, 'rev-list', '--count', 'HEAD..origin/main'), '0');
   await press(all);
   await until(() => all.view().state === 'done', 'the end');
   assert.match(all.woken.at(-1).text, /merged into main by pull request #7/);
});

test('two jobs ready to merge: one at a time, and the other is brought up to date and checked again before it is asked about', async () => {
   const one = await begin(plain(), { hosted: true });
   const two = await begin(plain(), { hosted: true, beside: one });
   await work(one, 'a.ts');
   await work(two, 'b.ts');
   await card(one);
   const before_ = await card(two);
   let let_;
   one.lands = () => new Promise((done) => (let_ = done));
   await press(one);
   await until(() => let_, 'the first is on its way');
   await refused(one.it.merge(two.id, before_.id, before_.commit), /one job at a time/);
   await refused(one.it.pause(one.id, 'person'), /being merged/);
   one.lands = undefined;
   one.onMain(one.landings[0].commit);
   let_({ state: 'merged' });
   await until(() => one.view().state === 'done', 'the first is in');
   await refused(one.it.merge(two.id, before_.id, before_.commit), /no longer open|changed after this card/);
   await one.it.tick();
   await one.it.finished((await two.bot('rc', 2)).id, { summary: 'fine', verdict: 'pass' });
   const now = await card(two, before_.commit);
   assert.equal(git(two.root, 'show', `${now.commit}:a.ts`), 'one');
   assert.equal(two.opened.filter((at) => at.run === two.id && at.step === 'c1').length, 1, 'nobody writes the code again');
});

test('a merge that does not go through brings the card back with the reason; Flowie closed in the middle goes on with it', async () => {
   const all = await begin(plain(), { hosted: true });
   await work(all);
   const first = await card(all);
   all.lands = () => Promise.reject(new Error('The check “Build” fails.'));
   await press(all);
   await until(() => all.ask()?.merge && all.ask().id !== first.id, 'the card comes back');
   assert.ok(all.ask().facts.some(({ ok, words }) => !ok && /check “Build” fails/.test(words.en)));
   assert.equal(all.at(M).state, 'ask');
   all.lands = () => new Promise(() => {});
   await press(all);
   await until(() => all.landings.length === 2, 'on its way');
   all.lands = undefined;
   all.open();
   await all.it.ready;
   await all.it.tick();
   await until(() => all.view().state === 'done', 'it is merged after the restart');
   assert.equal(new Set(all.landings.map(({ commit }) => commit)).size, 1);
   assert.equal(all.landings.length, 3);
});

test('a service that is slow with the merge: the step says what it waits for, nobody is asked, and Flowie looks again by itself', async (t) => {
   const all = await begin(plain(), { hosted: true });
   await work(all);
   await card(all);
   const why = { vi: 'Chờ pull request nhận commit', en: 'Waits until the pull request has the commit' };
   all.lands = async () => ({ state: 'wait', why });
   await press(all);
   await until(() => all.at(M).note?.en === why.en, 'it says what it waits for');
   assert.deepEqual([all.at(M).state, all.view().asks.length], ['run', 0]);
   all.lands = undefined;
   const now = Date.now();
   t.mock.method(Date, 'now', () => now + 16_000);
   await all.it.tick();
   await until(() => all.view().state === 'done', 'it is merged without another press');
   assert.equal(all.landings.length, 2);
});

test('a service that takes the order and keeps the pull request open: said so, then it waits for the person and for nobody else', async (t) => {
   const one = await begin(plain(), { hosted: true });
   const two = await begin(plain(), { hosted: true, beside: one });
   await work(one, 'a.ts');
   await work(two, 'b.ts');
   const first = await card(one);
   const second = await card(two);
   const why = { vi: 'Chờ GitHub gộp pull request #7', en: 'Waits for GitHub to merge pull request #7' };
   one.lands = async ({ branch }) => (branch === one.view().branch ? { state: 'wait', asked: true, why, pull: { number: 7, url: 'https://github.com/acme/web/pull/7' } } : undefined);
   let now = Date.now();
   t.mock.method(Date, 'now', () => now);
   const later = async (ms) => {
      const before_ = one.landings.length;
      now += ms;
      await one.it.tick();
      await until(() => one.landings.length > before_, 'it is looked at again');
      await one.it.tick();
   };
   await press(one);
   await until(() => one.at(M).note?.en === why.en, 'it says what it waits for');
   await later(16_000);
   assert.deepEqual([one.at(M).state, one.view().asks.length, one.view().pull.state], ['run', 0, 'open']);
   assert.deepEqual(one.landings.map(({ asked }) => asked), [undefined, true], 'the order is given once');
   await refused(one.it.merge(two.id, second.id, second.commit), /one job at a time/);

   await later(10 * 60_000);
   await until(() => one.ask(), 'it waits for the person');
   assert.deepEqual([one.ask().why, one.ask().options.map(({ id }) => id), one.view().rests], ['stuck', ['again', 'stop'], true]);
   assert.match(one.ask().title.en, /#7 is still not merged/);
   await later(16_000);
   assert.equal(one.view().asks.length, 1, 'asked once');
   // The next job is not held up. VI: Việc kế không bị giữ lại.
   await two.it.merge(two.id, second.id, second.commit);
   await two.it.tick();
   await until(() => two.view().state === 'done', 'the second is in');
   assert.equal(one.at(M).state, 'ask', 'the first still waits');

   // The answer merges nothing: only the card comes back. VI: Câu trả lời không gộp gì: chỉ thẻ hiện lại.
   const orders = one.landings.length;
   await one.it.answer(one.id, one.ask().id, 'again');
   await one.it.tick();
   await until(() => one.ask()?.merge, 'the merge card again');
   assert.notEqual(one.ask().id, first.id);
   assert.equal(one.landings.length, orders);
   await press(one);
   await until(() => one.at(M).note?.en === why.en && one.landings.length > orders, 'ordered again by the person');
   assert.equal(one.landings.at(-1).asked, undefined);
   await later(16_000);
   await later(10 * 60_000);
   await until(() => one.ask(), 'it waits for the person again');
   // Merged on the page of the service: Flowie sees it and goes on. VI: Được gộp trên trang của dịch vụ: Flowie nhận ra và đi tiếp.
   one.lands = undefined;
   await later(16_000);
   await until(() => one.view().state === 'done', 'it goes on by itself');
   assert.equal(one.view().pull.state, 'merged');
});

test('stopped while it was being merged: what went in is written down as merged, and the other job is brought up to date', async () => {
   const one = await begin(plain(), { hosted: true });
   const two = await begin(plain(), { hosted: true, beside: one });
   await work(one, 'a.ts');
   await work(two, 'b.ts');
   await card(one);
   const old = await card(two);
   let let_;
   one.lands = () => new Promise((done) => (let_ = done));
   await press(one);
   await until(() => let_, 'it is on its way');
   await one.it.stop(one.id);
   assert.equal(one.view().state, 'stopped');
   await refused(one.it.merge(two.id, old.id, old.commit), /one job at a time/);
   one.lands = undefined;
   one.onMain(one.landings[0].commit);
   let_({ state: 'merged', pull: { number: 7, url: 'https://github.com/acme/web/pull/7' } });
   await until(() => one.at(M).state === 'done', 'it is written down');
   assert.deepEqual([one.view().state, one.view().pull.state], ['stopped', 'merged']);
   assert.equal(one.notes.filter(({ what, job }) => what === 'merged' && job === one.id).length, 1);
   assert.equal(one.view().asks.length, 0);
   await one.it.tick();
   await one.it.finished((await two.bot('rc', 2)).id, { summary: 'fine', verdict: 'pass' });
   const now = await card(two, old.commit);
   assert.equal(git(two.root, 'show', `${now.commit}:a.ts`), 'one');
});

test('two jobs that change the same lines are told of once, and nobody is stopped', async () => {
   const one = await begin(plain(), { hosted: true });
   const two = await begin(plain(), { hosted: true, beside: one });
   const [a, b] = [await one.bot('c1'), await two.bot('c1')];
   one.write(a, 'same.ts', 'one\n');
   one.write(a, 'mine.ts', 'one\n');
   two.write(b, 'same.ts', 'two\n');
   await one.it.finished(a.id, { summary: 'x' });
   await one.it.finished(b.id, { summary: 'x' });
   await one.it.tick();
   assert.deepEqual([one.view().overlaps, two.view().overlaps].map((all) => all.map(({ task, files }) => [task.identifier, files])), [[['KV-8', ['same.ts']]], [['KV-7', ['same.ts']]]]);
   await one.it.tick();
   assert.equal(one.woken.filter(({ why }) => why === 'overlap').length, 1);
   assert.ok([one, two].every((all) => all.view().state === 'run'));
});

// What is merged is what may be deployed, and nothing else (DTD-2453). VI: Chỉ thứ đã gộp mới được deploy, không gì khác (DTD-2453).
const bare = () => ({ ...ships(), steps: ships().steps.filter(({ id }) => id !== 'g'), links: [...ships().links.filter(({ a, b }) => a !== 'g' && b !== 'g'), line('rc', 'dep')] });
const late = (all, ...names) => names.forEach((name) => writeFileSync(join(all.root, name), 'x\n'));
const commits = (all, name) => (late(all, name), git(all.root, 'add', '-A'), git(all.root, 'commit', '-q', '-m', name));
const strays = async (all, words) => {
   await until(() => all.ask()?.why === 'stuck', `the person is asked about what was not merged ${JSON.stringify(all.view().steps.map((at) => [at.id, at.state, at.note?.en]))}`);
   assert.match(all.ask().text.en, words);
   assert.deepEqual(all.ask().options.map(({ id, main }) => [id, !!main]), [['again', false], ['stop', false]], 'two answers, and none is chosen for them');
   assert.equal(all.view().asks.length, 1);
   assert.ok(!all.ask().deploy && !all.ask().commit, 'it is no card of a deploy');
};

for (const [name, flow, at] of [['a gate before the deploy', ships, 'g'], ['a deploy that asks by itself', bare, 'dep']]) {
   test(`the worktree changed while it was merged, with ${name}: no bot is sent there, and no deploy before it is as it was merged`, async () => {
      const all = await begin(flow(), { hosted: true });
      await work(all);
      const { commit } = await card(all);
      all.lands = () => late(all, 'hai ba.ts', 'một.ts', 'x.ts', 'y.ts');
      await press(all);
      await strays(all, /^Not committed: hai ba\.ts, một\.ts, x\.ts and 1 more\. This is not in main\./);
      assert.equal(all.ask().step, at);
      assert.deepEqual([all.at(M).state, all.opened.map(({ step }) => step)], ['done', ['c1', 'rc']]);

      // Still there: asked again, and nothing of it was touched. VI: Vẫn còn: hỏi lại, và không có gì bị đụng tới.
      const first = all.ask().id;
      await all.it.answer(all.id, first, 'again');
      await strays(all, /^Not committed/);
      assert.notEqual(all.ask().id, first);
      assert.equal(git(all.root, 'rev-parse', 'HEAD'), commit);
      assert.ok(existsSync(join(all.root, 'y.ts')));
      // Flowie looking by itself leaves the question as it is. VI: Flowie tự xem lại thì câu hỏi vẫn nguyên.
      const second = all.ask().id;
      await all.it.tick();
      assert.equal(all.ask().id, second);

      // Committed by the person is not merged either. VI: Người dùng tự commit thì cũng vẫn chưa được gộp.
      git(all.root, 'add', '-A');
      git(all.root, 'commit', '-q', '-m', 'late');
      await all.it.answer(all.id, second, 'again');
      await strays(all, /^1 commit is not in main\./);

      git(all.root, 'reset', '-q', '--hard', commit);
      await all.it.answer(all.id, all.ask().id, 'again');
      await until(() => all.ask()?.deploy, 'the deploy is asked about');
      assert.equal(all.ask().commit, commit);
      await all.it.answer(all.id, all.ask().id, 'yes', commit);
      await all.bot('dep');
      assert.equal(git(all.root, 'rev-parse', 'HEAD'), commit);
      assert.deepEqual([all.opened.map(({ step }) => step), all.landings.length], [['c1', 'rc', 'dep'], 1]);
   });
}

test('the worktree changed after the merge and the person ends it: the job counts as merged, and the changes stay', async () => {
   const all = await begin(ships(), { hosted: true });
   await work(all);
   await card(all);
   all.lands = () => (commits(all, 'e.ts'), { state: 'merged', pull: { number: 7, url: 'https://example.com/7' } });
   await press(all);
   await strays(all, /^1 commit is not in main\./);
   await all.it.answer(all.id, all.ask().id, 'stop');
   const view = all.view();
   assert.deepEqual([view.state, !!view.broken, view.pull.state, view.pull.into], ['done', false, 'merged', 'main']);
   assert.ok(!view.steps.some(({ state }) => state === 'fail'));
   assert.equal(all.notes.filter(({ kind }) => kind === 'job').at(-1).what, 'done');
   assert.match(all.woken.at(-1).text, /merged into main by pull request #7\. The person ended it after the merge, so this was not done: /);
   assert.ok(existsSync(join(all.root, 'e.ts')));
});

test('a yes to the deploy holds for the merged commit only, up to the moment it starts', async () => {
   const all = await begin(ships(), { hosted: true });
   await work(all);
   await card(all);
   await press(all);
   await until(() => all.ask()?.deploy, 'the deploy is asked about');
   const { id, commit } = all.ask();
   // Changed while the card stood there. VI: Thay đổi trong lúc thẻ đang hiện.
   late(all, 'f.ts');
   await refused(all.it.answer(all.id, id, 'yes', commit), /changed after this was asked/);
   await strays(all, /^Not committed: f\.ts\./);
   rmSync(join(all.root, 'f.ts'));
   await all.it.answer(all.id, all.ask().id, 'again');
   await until(() => all.ask()?.deploy, 'it is asked about once more');
   // Changed between the yes and the start of the bot. VI: Thay đổi ở giữa lúc đồng ý và lúc bot bắt đầu.
   Object.defineProperty(all, 'fails', { configurable: true, get: () => void late(all, 'g.ts') });
   await all.it.answer(all.id, all.ask().id, 'yes', commit);
   await until(() => existsSync(join(all.root, 'g.ts')), 'the deploy is being opened');
   delete all.fails;
   await all.it.tick();
   await strays(all, /^Not committed: g\.ts\./);
   assert.ok(!all.opened.some(({ step }) => step === 'dep'));
});

test('a deploy that lost the network or its usage never goes on by itself (DTD-2473)', async (t) => {
   const all = await begin(ships(), { hosted: true });
   await work(all);
   await card(all);
   await press(all);
   const yes = async (time) => {
      await until(() => all.ask()?.deploy, 'the deploy is asked about');
      await all.it.answer(all.id, all.ask().id, 'yes', all.ask().commit);
      return all.bot('dep', time);
   };
   all.it.broke((await yes(1)).id, 'fetch failed');
   const again = await yes(2);
   all.resets = Date.now() + 60 * MIN;
   all.it.broke(again.id, 'usage limit reached');
   await until(() => all.ask()?.why === 'limit', 'the question');
   assert.deepEqual([all.ask().until, all.ask().options.map(({ id }) => id).filter((id) => ['wait', 'again', 'stop'].includes(id))], [undefined, ['wait', 'again', 'stop']]);
   clocked(t).later = 120 * MIN;
   await all.it.tick();
   assert.deepEqual([all.at('dep').state, all.wentOn], ['limit', []]);
});

test('a bot that wrote in a worktree of its own left something there after the merge: the person is asked about that branch', async () => {
   const flow = twin();
   const all = await begin({ ...flow, steps: [...flow.steps, step('dep', 'dep')], links: [...flow.links, line('rc', 'dep')] }, { hosted: true });
   const [one, two] = [await all.bot('c1'), await all.bot('c2')];
   writeFileSync(join(one.where, 'one.ts'), 'x\n');
   await all.done(one);
   writeFileSync(join(two.where, 'two.ts'), 'x\n');
   await all.done(two);
   await all.done(await all.bot('rc'), 'fine', 'pass');
   await card(all);
   const apart = [one, two].find(({ where }) => where !== all.root);
   all.lands = () => writeFileSync(join(apart.where, 'late.ts'), 'x\n');
   await press(all);
   await strays(all, /^Not committed: late\.ts\./);
   assert.ok(all.ask().text.en.includes(`the branch ${git(apart.where, 'branch', '--show-current')},`));
   assert.equal(all.opened.length, 3);
});

test('a job that only waits until another one is deployed takes no place, and is asked about its own deploy after that', async () => {
   const one = await begin(ships(), { shared: true });
   const two = await begin(ships(), { shared: true, beside: one });
   await work(one, 'a.ts');
   await until(() => one.ask()?.deploy, 'the first is asked about');
   await work(two, 'b.ts');
   await until(() => /Waits until KV-7/.test(two.at('g').note?.en), 'the second is held');
   assert.deepEqual([one.view().rests, two.view().rests, two.view().asks], [true, true, []]);
   await one.say('yes');
   const ship = await one.bot('dep');
   assert.deepEqual([one.view().rests, two.view().rests], [undefined, true]);
   await one.it.finished(ship.id, { summary: 'out' });
   await one.it.tick();
   await until(() => two.ask()?.deploy, 'now the second is asked about');
   assert.equal(two.view().rests, true);
   await one.it.answer(two.id, two.ask().id, 'yes', two.ask().commit);
   await two.bot('dep');
   assert.equal(two.view().rests, undefined, 'it works, so it takes a place');
});

test('a project on no service ends with its branch: nothing is merged or deployed, and the PM says so', async () => {
   const all = await begin(ships(), { start: false });
   all.none = true;
   await all.start();
   await work(all);
   await until(() => all.view().state === 'done', 'the end');
   assert.deepEqual([all.at('g').state, all.at('dep').state, all.at(M)], ['skip', 'skip', undefined]);
   assert.match(all.woken.at(-1).text, /Nothing was merged or deployed.*with the button on its card, or by hand/);
});

test('a job that is over is merged on this computer by the press alone: once, for the commit on its card, and one at a time', async () => {
   const all = await begin(ships(), { start: false });
   all.none = true;
   await all.start();
   await refused(all.it.mergeHere(all.id, 'x'), /nothing to merge/);
   await work(all);
   await until(() => all.view().state === 'done', 'the end');
   const { here, commit } = all.view();
   assert.deepEqual([here, all.joins], [{ commit }, []], 'nothing is merged by itself');
   await refused(all.it.mergeHere(all.id, all.view().commit.replace(/^./, 'z')), /code changed after this card/);
   // Refused by git: the card keeps its button. VI: Git từ chối: thẻ vẫn còn nút.
   all.joining = () => Promise.reject(Object.assign(new Error('x'), { en: 'Nothing was merged. The folder has changes.' }));
   await refused(all.it.mergeHere(all.id, commit), /The folder has changes/);
   assert.deepEqual(all.view().here, { commit });
   let go;
   all.joining = () => new Promise((done) => (go = done));
   const presses = [all.it.mergeHere(all.id, commit), all.it.mergeHere(all.id, commit)];
   await until(() => go, 'it merges');
   go('main');
   await presses[0];
   await refused(presses[1], /nothing to merge/);
   assert.deepEqual([all.joins.length, all.joins[1].slice(1), all.view().here.done.into, all.notes.at(-1).what], [2, [commit, 'Merge KV-7: cancel an order'], 'main', 'merged']);
});

// A project on no service whose merges here are real. VI: Dự án không nằm trên dịch vụ nào, với lần gộp thật trên máy này.
const forHere = (all) => {
   for (const [name, value] of [['user.name', 't'], ['user.email', 't@t'], ['core.autocrlf', 'false']]) git(all.main, 'config', name, value);
   all.none = true;
   all.joining = (_desk, commit, message) => mergeHere(all.main, 'main', commit, message).then(() => 'main');
};

test('a conflict here goes back to the bot by a press of its own, in the worktree of the job, and the job comes back to its card', async () => {
   const all = await begin(plain(), { start: false });
   forHere(all);
   await all.start();
   await work(all, 'order.ts', 'ours\n');
   await until(() => all.view().state === 'done', 'the end');
   const { commit } = all.view();
   await refused(all.it.redoHere(all.id, commit), /no conflict to settle/);
   writeFileSync(join(all.main, 'order.ts'), 'theirs\n');
   git(all.main, 'add', '-A');
   git(all.main, 'commit', '-q', '-m', 'someone else');
   const before = git(all.main, 'rev-parse', 'main');
   await refused(all.it.mergeHere(all.id, commit), /changed the same lines as this job in order\.ts/);
   assert.deepEqual(all.view().here, { commit, clash: ['order.ts'] });
   await refused(all.it.redoHere(all.id, commit.replace(/^./, 'z')), /code changed after this card/);
   // What lies in the worktree is not touched, and the job stays over. VI: Những gì đang có trong worktree không bị đụng tới, và việc vẫn là đã xong.
   writeFileSync(join(all.root, 'mine.txt'), 'mine');
   await refused(all.it.redoHere(all.id, commit), /changes that are not committed/);
   assert.deepEqual([all.view().state, git(all.root, 'rev-parse', 'HEAD')], ['done', commit]);
   rmSync(join(all.root, 'mine.txt'));

   const presses = await Promise.allSettled([all.it.redoHere(all.id, commit), all.it.redoHere(all.id, commit)]);
   assert.deepEqual(presses.map(({ status }) => status), ['fulfilled', 'rejected']);
   assert.deepEqual([all.view().paused, all.view().here, all.opened.length], ['room', undefined, 2], 'it waits for a place in the room');
   await all.it.resume(all.id);
   const again = await all.bot('c1', 2);
   assert.match(again.brief, /main changed the same lines[\s\S]*- order\.ts/);
   assert.deepEqual([again.where, git(all.main, 'rev-parse', 'main'), git(all.main, 'status', '--porcelain')], [all.root, before, ''], 'the folder of the person is as it was');
   all.write(again, 'order.ts', 'both\n');
   await all.it.finished(again.id, { summary: 'Settled' });
   await all.it.finished((await all.bot('rc', 2)).id, { summary: 'fine', verdict: 'pass' });
   await until(() => all.view().state === 'done', 'the end again');
   const now = all.view().here;
   assert.deepEqual([now.clash, now.commit !== commit, all.joins.length], [undefined, true, 1], 'nothing is merged by itself');
   await all.it.mergeHere(all.id, now.commit);
   assert.deepEqual([readFileSync(join(all.main, 'order.ts'), 'utf8').trim(), git(all.main, 'status', '--porcelain')], ['both', '']);
});

test('a conflict the person settled meanwhile is no longer given back, and one Flowie cannot begin leaves the job over', async () => {
   const all = await begin(plain(), { start: false });
   forHere(all);
   await all.start();
   await work(all, 'order.ts', 'ours\n');
   await until(() => all.view().state === 'done', 'the end');
   const { commit } = all.view();
   writeFileSync(join(all.main, 'order.ts'), 'theirs\n');
   git(all.main, 'add', '-A');
   git(all.main, 'commit', '-q', '-m', 'someone else');
   await refused(all.it.mergeHere(all.id, commit), /changed the same lines/);
   git(all.root, 'checkout', '-q', '-b', 'other');
   await refused(all.it.redoHere(all.id, commit), /could not be given back/);
   git(all.root, 'checkout', '-q', 'kv-7');
   assert.deepEqual([all.view().state, all.view().here.clash, git(all.root, 'status', '--porcelain')], ['done', ['order.ts'], '']);
   git(all.main, 'reset', '-q', '--hard', 'HEAD~1');
   await refused(all.it.redoHere(all.id, commit), /You can merge it now/);
   assert.deepEqual(all.view().here, { commit });
});

test('another job of the project waits while one is merged on this computer, and a job of a service has no such button', async () => {
   const one = await begin(plain(), { start: false, shared: true });
   one.none = true;
   await one.start();
   const two = await begin(plain(), { beside: one, shared: true });
   await work(one, 'a.ts');
   await work(two, 'b.ts');
   await until(() => one.view().state === 'done' && two.view().state === 'done', 'both end');
   let go;
   one.joining = () => new Promise((done) => (go = done));
   const first = one.it.mergeHere(one.id, one.view().here.commit);
   await until(() => go, 'the first merges');
   await refused(one.it.mergeHere(two.id, two.view().here.commit), /Another job of the project is being merged/);
   go('main');
   await first;
   one.joining = undefined;
   await one.it.mergeHere(two.id, two.view().here.commit);
   assert.equal(one.joins.length, 2);

   const hosted = await begin(plain(), { hosted: true });
   await work(hosted);
   await card(hosted);
   await press(hosted);
   await until(() => hosted.view().state === 'done', 'the end');
   assert.equal(hosted.view().here, undefined);
   await refused(hosted.it.mergeHere(hosted.id, hosted.view().commit), /nothing to merge/);
});

// The card as Flowie draws it for a project on no service. VI: Thẻ như Flowie vẽ cho dự án không nằm trên dịch vụ nào.
const unhosted = (flow) => {
   const { plan } = agree(flow);
   const gone = flowOf.deploying(flow);
   return agree(flow, { steps: plan.steps.map((one) => (gone.includes(one.id) ? { ...one, brief: '', skip: plans.UNHOSTED } : one)) });
};
const differs = ({ notes }) => notes.filter(({ kind }) => kind === 'note').map(({ words }) => words.en);

test('the card left the deploy out: the job runs to its end and nothing is said, as nothing differs', async () => {
   const flow = ships();
   const all = await begin(flow, { start: false, agreed: unhosted(flow) });
   all.none = true;
   await all.start();
   assert.equal(all.view().state, 'run', 'steps left out at the end do not end the job');
   await work(all);
   await until(() => all.view().state === 'done', 'the end');
   assert.deepEqual([all.at('dep').state, all.at('dep').note, differs(all)], ['skip', plans.UNHOSTED, []]);
});

test('the person wants no deploy, in the PM’s words: the job is merged on the button and ends there', async () => {
   const flow = ships();
   const given = agree(flow);
   const skip = 'The person deploys it on Friday.';
   const gone = flowOf.deploying(flow);
   const all = await begin(flow, { hosted: true, agreed: agree(flow, { steps: given.plan.steps.map((one) => (gone.includes(one.id) ? { ...one, brief: '', skip } : one)) }) });
   await work(all);
   await card(all);
   await press(all);
   await until(() => all.view().state === 'done', 'the end');
   assert.deepEqual([all.landings.length, all.at('dep').state, all.opened.some(({ step: id }) => id === 'dep')], [1, 'skip', false]);
});

test('the place of the project is not what the card said: the room is told, and a deploy that was left out stays out', async () => {
   const gone = await begin(ships(), { start: false });
   gone.none = true;
   await gone.start();
   assert.match(differs(gone).join(), /^Unlike the card you agreed to: the deploys of “cancel an order” are left out\./);

   const flow = ships();
   const came = await begin(flow, { hosted: true, agreed: unhosted(flow) });
   assert.match(differs(came).join(), /^Unlike when the card was made: the project is on GitHub now/);
   await work(came);
   await until(() => came.ask()?.step === M, 'the merge');
   await came.it.merge(came.id, came.ask().id, came.ask().commit);
   await until(() => came.view().state === 'done', 'the end');
   assert.deepEqual([came.at('g').state, came.at('dep').state, came.landings.length], ['skip', 'skip', 1]);
});

test('only a deploy is left out for want of a service', async () => {
   const flow = small();
   const { plan } = agree(flow);
   await refused(begin(flow, { agreed: agree(flow, { steps: plan.steps.map((one) => (one.id === 'rc' ? { ...one, skip: plans.UNHOSTED } : one)) }) }), /cannot be passed over/);
});

test('a job whose task is made just while it is being opened begins with the id', async () => {
   const all = await begin(flowOf.sampleFlows('en', ['claude', 'codex'])[1], { start: false });
   const starts = all.start();
   await all.it.named(all.id, 'KV-9');
   await starts;
   assert.equal(all.it.views().find(({ id }) => id === all.id).task.identifier, 'KV-9');
});

// A bot whose usage is back was just called, but its turn has not begun. VI: Bot vừa được gọi vì có lại hạn mức, nhưng lượt của nó chưa bắt đầu.
async function called(t) {
   const all = await begin(small());
   const clock = clocked(t);
   all.resets = Date.now() + 90 * MIN;
   const code = await all.bot('c1');
   all.it.broke(code.id, "You've hit your usage limit");
   await until(() => all.ask(), 'the card');
   clock.later = 91 * MIN;
   all.deaf = true;
   await all.it.tick();
   assert.equal(all.wentOn.length, 1);
   all.unread = [{ to: code.id, text: all.wentOn[0][1] }];
   return { all, clock, code };
}

test('another agent takes over just as the bot was called: the old one is stopped, and what it never read is taken back (DTD-2473)', async (t) => {
   const { all, code } = await called(t);
   all.unread.push({ to: code.id, text: 'The person wrote this to you. It approves nothing:\nUse euro' });
   await all.say('agent:codex');
   const next = await all.bot('c1', 2);
   assert.deepEqual([next.agent, next.id !== code.id, all.halted, all.unread], ['codex', true, [code.id], []]);
   assert.match(next.brief, /Use euro/, 'the words of the person are not lost');
   assert.doesNotMatch(next.brief, /usage is available/);
});

test('a job paused or stopped just as its bot was called: nothing is left to wake it, and one that wakes all the same is stopped (DTD-2473)', async (t) => {
   const { all, code } = await called(t);
   all.unread.push({ to: code.id, text: 'The person wrote this to you. It approves nothing:\nUse euro' });
   await all.it.pause(all.id, 'person');
   assert.deepEqual(all.unread.map(({ text }) => text.split('\n').at(-1)), ['Use euro'], 'the words of the person stay');
   assert.deepEqual(all.halted, []);
   // Resumed before it woke: called at the next look, not minutes later. VI: Chạy tiếp trước khi nó dậy: được gọi ở lần xem kế tiếp, không phải vài phút sau.
   await all.it.resume(all.id);
   await all.it.tick();
   assert.equal(all.wentOn.length, 2);
   await all.it.pause(all.id, 'person');
   all.it.resumed(code.id);
   assert.deepEqual([all.halted, all.view().paused], [[code.id], 'person']);
   all.it.broke(code.id, 'interrupted');
   await all.it.resume(all.id);
   assert.match(all.wentOn.at(-1)[1], /^This job was paused/);
   await all.it.stop(all.id);
   assert.deepEqual(all.unread, []);
});

test('a bot that cannot be woken when its usage is back becomes a question to the person (DTD-2473)', async (t) => {
   const { all, clock, code } = await called(t);
   for (let at = 0; at < 6; at += 1) {
      clock.later += 6 * MIN;
      await all.it.tick();
   }
   assert.deepEqual([all.wentOn.length, all.ask().why, all.ask().until, all.opened.length, all.unread], [3, 'stuck', undefined, 1, []]);
   assert.match(all.ask().text.en, /could not be woken/);
   await all.say('again');
   assert.equal((await all.bot('c1', 2)).id, code.id);
});

test('a turn that begins while the time of the limit is looked up is not written over (DTD-2473)', async () => {
   const all = await begin(small());
   const code = await all.bot('c1');
   let tell;
   Object.defineProperty(all, 'resets', { get: () => new Promise((done) => (tell = done)) });
   all.it.broke(code.id, "You've hit your usage limit");
   await until(() => tell, 'the time is asked');
   all.it.resumed(code.id);
   tell(undefined);
   await all.it.tick();
   assert.deepEqual([all.at('c1').state, all.view().asks], ['run', []]);
});

test('a step that is done anew leaves no older call to go on for its bot, and keeps what the person wrote to it (DTD-2473)', async () => {
   const all = await begin(small());
   const code = await all.bot('c1');
   await all.it.pause(all.id, 'person');
   await all.it.resume(all.id);
   const words = 'The person wrote this to you. It approves nothing:\nUse euro';
   all.unread = [{ to: code.id, text: all.wentOn.at(-1)[1] }, { to: code.id, text: words }];
   all.it.broke(code.id, 'the agent crashed');
   assert.equal((await all.bot('c1', 2)).id, code.id, 'the same bot goes again');
   assert.deepEqual(all.unread.map(({ text }) => text), [words]);
});

test('a turn the person began in the chat of a bot goes on while the job is paused, and only that one (DTD-2473)', async (t) => {
   // A picture alone has no words. VI: Chỉ gửi ảnh thì tin không có chữ.
   for (const words of ['Use euro', '']) {
      const { all, code } = await called(t);
      await all.it.pause(all.id, 'person');
      all.it.heard(`chat-${code.id}`, 'say', words);
      all.it.resumed(code.id);
      all.it.resumed(code.id);
      assert.deepEqual([all.halted, all.at('c1').state, all.view().paused], [[], 'run', 'person']);
      // The next turn is not theirs, whatever it says. VI: Lượt sau không phải của họ, dù nó nói gì.
      await all.it.resume(all.id);
      all.it.broke(code.id, 'usage limit reached');
      await until(() => all.at('c1').state === 'limit', 'out again');
      await all.it.pause(all.id, 'person');
      all.it.resumed(code.id);
      assert.deepEqual(all.halted, [code.id]);
      t.mock.restoreAll();
   }
});
