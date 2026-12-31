// A job that Flowie leads itself after the person agreed to a plan (DTD-2427), against a real Git folder and without the app: it opens the
// steps, commits and joins their work, goes on after a restart, and asks the person only for what is theirs to decide.
// VI: Một việc do chính Flowie dẫn sau khi người dùng đồng ý kế hoạch (DTD-2427), với thư mục Git thật và không cần app: nó mở các bước,
// VI: commit và gộp phần việc của chúng, đi tiếp sau khi mở lại, và chỉ hỏi người dùng điều thuộc quyền họ quyết.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { chmodSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { mkdtemp, realpath, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { after, before, test } from 'node:test';
import { build } from 'esbuild';

let folder;
let flowOf, runs, plans, hash, gits;
let count = 0;
before(async () => {
   folder = await realpath(await mkdtemp(join(tmpdir(), 'flowie-led-unit-')));
   const load = async (name) => {
      const file = join(folder, `${name.replace('/', '-')}.mjs`);
      await build({ entryPoints: [`src/${name}.ts`], bundle: true, format: 'esm', platform: 'node', outfile: file, logLevel: 'silent', external: ['electron'], banner: { js: "import { createRequire } from 'node:module'; const require = createRequire(import.meta.url);" } });
      return import(pathToFileURL(file).href);
   };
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

async function begin(flow, { set = { team: {}, commands: 'ask' }, start = true, agreed = agree(flow) } = {}) {
   const main = join(folder, `p${(count += 1)}`);
   mkdirSync(main);
   git(main, 'init', '-q', '-b', 'main');
   writeFileSync(join(main, 'readme.md'), 'one\n');
   git(main, 'add', '-A');
   git(main, 'commit', '-q', '-m', 'first');
   const root = `${main}-job`;
   git(main, 'worktree', 'add', '-q', '-b', 'kv-7', root);
   const all = { main, root, workers: new Map(), opened: [], told: [], wentOn: [], halted: [], notes: [], woken: [], lowered: [], leads: [], set, window: true, git: NAMED };
   const host = {
      git: async (at, ...args) => all.stays && args.includes('--merge') ? assert.fail('cannot undo') : execFileSync('git', [...all.git, ...args], { cwd: at, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim(),
      work: (at, ...args) => gits.gitWork(at, [...all.git, ...args], all.limit),
      secret: (path) => /(^|\/)\.env$/.test(path),
      folderOf: (id) => id,
      worker: (id) => all.workers.get(id),
      stop: () => {},
      interrupt: (id) => all.halted.push(id),
      tellLead: (chatId, text) => all.leads.push([chatId, text]),
      tellWorker: (id, text) => all.told.push([id, text]),
      changed: () => {},
      window: () => all.window,
      // As openStep does (orchestration.ts). VI: Như openStep làm (orchestration.ts).
      open: async (prepared, brief) => {
         if (all.fails) throw new Error(all.fails);
         const id = prepared.again ?? `w${all.workers.size + 1}`;
         const apart = prepared.options.worktree === 'new-child' && !prepared.again;
         const where = apart ? `${main}-${id}` : (all.workers.get(id)?.worktreeId ?? root);
         if (apart) git(root, 'worktree', 'add', '-q', '-b', id, where, prepared.commit);
         all.workers.set(id, { id, chatId: `chat-${id}`, worktreeId: where, agent: prepared.options.agent, status: 'running' });
         await all.it.began(prepared, id, brief);
         all.opened.push({ step: prepared.step.id, id, where, brief, words: prepared.words, ...prepared.options });
      },
      goOn: (id, text) => all.wentOn.push([id, text]),
      lower: (id, mode) => all.lowered.push([id, mode]),
      team: () => all.set,
      note: (desk, line_) => all.notes.push(line_),
      wake: (desk, why, text, job) => all.woken.push({ why, text, job }),
   };
   const file = join(folder, `led-${count}.json`);
   all.file = file;
   all.open = () => (all.it = new runs.FlowRuns(file, Promise.resolve(KEY), host));
   all.open();
   all.start = (given = agreed, more = {}) => all.it.start({ flow, task: given.plan.task, worktreeId: root, lead: 'pm', desk: main, queued: given.plan.job, agreed: given, ...more });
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
   assert.deepEqual(all.notes.map(({ kind, what }) => what ?? kind), ['began', 'ask', 'answer', 'done']);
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

test('a bot that stops is started again once, then the person is asked; a closed session asks at once', async () => {
   const all = await begin(small());
   const code = await all.bot('c1');
   all.it.broke(code.id, 'API Error: overloaded');
   const again = await all.bot('c1', 2);
   assert.match(again.brief, /You stopped before this was done \(API Error: overloaded\)/);
   all.it.broke(again.id, 'API Error: overloaded');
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
