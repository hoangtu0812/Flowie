// A flow as data and the runs the daemon keeps of it (DTD-2281), against a real Git folder and without the app: what may start, how
// work goes back, and that only the person's answer, for the commit it was asked about, opens a gate or a deploy.
// VI: Quy trình dưới dạng dữ liệu và các lần chạy daemon giữ (DTD-2281), với thư mục Git thật và không cần app: bước nào được bắt
// VI: đầu, việc quay lại ra sao, và chỉ câu trả lời của người dùng, đúng commit được hỏi, mới mở được chốt hay deploy.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { mkdtemp, realpath, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { after, before, test } from 'node:test';
import { build } from 'esbuild';

let folder;
let flow;
let runs;
let count = 0;
before(async () => {
   folder = await realpath(await mkdtemp(join(tmpdir(), 'flowie-flow-unit-')));
   const load = async (name) => {
      const file = join(folder, `${name}.mjs`);
      await build({ entryPoints: [`src/ai/${name}.ts`], bundle: true, format: 'esm', platform: 'node', outfile: file, logLevel: 'silent', banner: { js: "import { createRequire } from 'node:module'; const require = createRequire(import.meta.url);" } });
      return import(pathToFileURL(file).href);
   };
   [flow, runs] = [await load('flow'), await load('flow-runs')];
});
after(() => rm(folder, { recursive: true, force: true, maxRetries: 5 }));

const git = (cwd, ...args) => execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@t', '-c', 'core.autocrlf=false', ...args], { cwd, encoding: 'utf8' }).trim();
const KEY = 'k'.repeat(40);

// A project with one commit, a run of `given` in it, and the parts the daemon plays. VI: Một dự án có một commit, một lần chạy `given` trong đó, và phần việc của daemon.
async function begin(given, { start = true } = {}) {
   const root = join(folder, `p${(count += 1)}`);
   mkdirSync(root);
   git(root, 'init', '-q', '-b', 'main');
   const commit = (file, words = `${Math.random()}`, at = root) => {
      mkdirSync(join(at, file, '..'), { recursive: true });
      writeFileSync(join(at, file), words);
      git(at, 'add', '-A');
      git(at, 'commit', '-q', '-m', file);
      return git(at, 'rev-parse', 'HEAD');
   };
   commit('readme.md');
   const workers = new Map();
   const [told, nudged, stopped, halted] = [[], [], [], []];
   const host = {
      git: async (at, ...args) => git(at, ...args),
      folderOf: (id) => id,
      worker: (id) => workers.get(id),
      stop: (id) => stopped.push(id),
      interrupt: (id) => halted.push(id),
      tellLead: (chatId, text, more) => told.push([text, more].filter(Boolean).join('\n')),
      tellWorker: (id, text) => nudged.push([id, text]),
      waiting: () => false,
      resets: () => host.at,
      changed: () => {},
      log: (id, entries) => log.push(...entries.map((entry) => ({ run: id, ...entry }))),
   };
   const log = [];
   const file = join(folder, `runs-${count}.json`);
   const open = (key = Promise.resolve(KEY)) => new runs.FlowRuns(file, key, host);
   const all = { root, file, host, log, workers, told, nudged, stopped, halted, commit, open, it: open() };
   if (start) all.id = (await all.it.start({ flow: given, task: { identifier: 'KV-1', title: 'cancel an order' }, worktreeId: root, lead: 'lead' })).id;
   all.view = () => all.it.views().find(({ id }) => id === all.id);
   all.state = (step) => all.view().steps.find(({ id }) => id === step).state;
   all.ask = (step) => all.view().asks.find((one) => one.step === step);
   // As `flowie worker start --step` does (orchestration.ts). VI: Như `flowie worker start --step` làm (orchestration.ts).
   all.go = async (step, options = {}) => {
      const prepared = await all.it.prepare({ step, ...options }, 'lead');
      const id = prepared.again ?? `w${workers.size + 1}`;
      const apart = prepared.options.worktree === 'new-child' && !prepared.again;
      const where = apart ? `${root}-${id}` : (workers.get(id)?.worktreeId ?? root);
      if (apart) git(root, 'worktree', 'add', '-q', '-b', id, where, prepared.commit);
      workers.set(id, { id, chatId: `chat-${id}`, worktreeId: where, agent: prepared.options.agent, status: 'running' });
      await all.it.began(prepared, id, `do ${step}`);
      return { ...prepared, id, where };
   };
   all.done = (id, summary = 'done', verdict) => all.it.finished(id, { summary, verdict });
   all.say = (step, option, commit = all.ask(step).commit, askId = all.ask(step).id) => all.it.answer(all.id, askId, option, commit);
   all.lead = (command, id, more = {}) => all.it.command(command, { id, ...more }, 'lead');
   return all;
}
const samples = () => flow.sampleFlows('en', ['claude', 'codex', 'antigravity']);
const refused = (promise, words) => assert.rejects(promise, (cause) => words.test(cause.en ?? cause.message) || assert.fail(`refused for another reason: ${cause.en ?? cause.message}`));

test('a flow is checked as data from outside: what cannot run is refused with its reason, and unknown fields are dropped', () => {
   for (const sample of [...samples(), ...flow.sampleFlows('vi', ['claude'])]) assert.deepEqual(flow.checkFlow(sample), { flow: sample });
   assert.deepEqual([...new Set(flow.sampleFlows('en', ['codex'])[0].steps.map(({ agent }) => agent))], [undefined, 'codex']);
   const step = (id, more) => ({ id, kind: 'own', agent: 'claude', access: 'read', ...more });
   const wrong = (given, words) => assert.match(flow.checkFlow(given).problem?.en ?? 'accepted', words);
   wrong(null, /no step/);
   wrong({ steps: [] }, /no step/);
   wrong({ steps: [step('a'), step('a')] }, /used twice/);
   wrong({ steps: [step('a', { kind: 'boss' })] }, /unknown kind/);
   wrong({ steps: [step('a', { agent: 'someone' })] }, /no agent/);
   wrong({ steps: [step('a', { agent: 'codex', access: 'auto' })] }, /access/);
   wrong({ steps: [step('a'), step('b')], links: [{ a: 'a', b: 'c', kind: 'ok' }] }, /leads to no step/);
   wrong({ steps: [step('a'), step('b')], links: [{ a: 'a', b: 'b', kind: 'ok' }, { a: 'b', b: 'a', kind: 'ok' }] }, /ring without a limit/);
   for (const rounds of [undefined, 0, 6, 'many']) wrong({ steps: [step('a'), step('b')], links: [{ a: 'a', b: 'b', kind: 'ok' }, { a: 'b', b: 'a', kind: 'fail', rounds }] }, /limit of 1 to 5/);
   wrong({ steps: [step('a'), step('b')], links: [{ a: 'a', b: 'b', kind: 'fail', rounds: 2 }] }, /earlier step/);
   const { flow: kept } = flow.checkFlow({ name: 'x', approved: true, steps: [{ ...step('a', { kind: 'dep' }), approved: true, waits: false }], links: [] });
   assert.deepEqual(Object.keys(kept), ['name', 'use', 'steps', 'links']);
   assert.ok(!('approved' in kept.steps[0]) && !('waits' in kept.steps[0]));
});

test('the full flow: request approved, a fault sent back, both reviews at one commit, and a deploy only after the person', async () => {
   const { go, done, say, commit, state, view, ask, lead, told, it } = await begin(samples()[0]);
   assert.equal(state('in'), 'run');
   await refused(go('c1'), /waits for Approve the request/);
   const ba = await go('ba');
   assert.equal(state('in'), 'done');
   assert.match(ba.words, /only read here/);
   await done(ba.id, 'Four rules.');
   assert.deepEqual([state('g1'), ask('g1').said, ask('g1').options.map(({ id }) => id)], ['ask', 'Four rules.', ['yes', 'original', 'stop']]);
   assert.equal(view().state, 'ask');
   await refused(go('c1'), /waits for Approve the request/);
   await say('g1', 'yes');
   assert.match(told.at(-1), /The person approved "Approve the request"[\s\S]*--step c1/);

   await refused(lead('run.skip', 'c1', { why: 'no' }), /cannot be passed over/);
   await refused(lead('run.skip', 'c2'), /--why/);
   await lead('run.skip', 'c2', { why: 'one part only' });
   const c1 = await go('c1');
   assert.deepEqual([c1.options.permission, c1.options.worktree], ['acceptEdits', view().worktreeId]);
   await refused(go('rc'), /waits for Code 1/);
   const first = commit('src/order.ts');
   await done(c1.id, '3 files');

   const [rc, rs] = [await go('rc'), await go('rs')];
   assert.match(rc.words, new RegExp(`commit ${first}`));
   assert.equal(rc.options.permission, 'default');
   await refused(done(rc.id), /--verdict/);
   await done(rs.id, 'order.ts:28 lacks a check', 'fail');
   // The other review still reads, so the work does not go back under it. VI: Review kia còn đang đọc, nên việc chưa quay lại.
   assert.deepEqual([state('rs'), state('c1')], ['fail', 'done']);
   assert.match(await done(rc.id, 'fine', 'pass'), /round 2[\s\S]*--step c1/);
   assert.deepEqual(['c1', 'c2', 'rc', 'rs'].map(state), ['idle', 'skip', 'idle', 'idle']);
   assert.deepEqual([view().round, view().links.find(({ active }) => active)?.id], [2, 'rs-c2']);

   const again = await go('c1');
   assert.equal(again.id, c1.id);
   const second = commit('src/order.ts');
   await done(again.id, 'fixed');
   assert.equal(ask('g2'), undefined);
   for (const id of ['rc', 'rs']) await done((await go(id)).id, 'fine', 'pass');
   const gate = ask('g2');
   assert.deepEqual([gate.why, gate.commit, gate.title.en], ['gate', second, 'Deploy KV-1?']);
   assert.deepEqual(gate.facts.map(({ ok, words }) => [ok, words.en]), [
      [true, `Code review: passed at ${second.slice(0, 7)}`], [true, `Security review: passed at ${second.slice(0, 7)}`], [true, '1 file changed since the start'], [true, 'The database does not change'],
   ]);
   await refused(go('dep'), /waits for Approve the deploy/);
   await say('g2', 'yes');
   const dep = await go('dep');
   assert.match(dep.words, new RegExp(`approved the deploy of commit ${second}`));
   await done(dep.id, 'live');
   assert.equal(view().state, 'done');
   await refused(it.command('run.show', {}, 'lead'), /leads no flow run/);
});

// A question taken back is asked again or told to the lead, who has ended its turn to wait: a run never stands still in silence.
// VI: Câu hỏi bị rút lại thì được hỏi lại hoặc báo cho trưởng nhóm, vốn đã kết thúc lượt để chờ: lần chạy không bao giờ lặng lẽ đứng yên.
test('code that moves under a question brings a new one, or the lead hears what is to be done', async () => {
   const given = { name: 'x', use: '', steps: [flow.step('in', 'in', 'en'), flow.step('own', 'a', 'en', { access: 'edit' }), flow.step('dep', 'dep', 'en')], links: [flow.line('in', 'a'), flow.line('a', 'dep')] };
   const { go, done, say, commit, state, ask, told, root } = await begin(given);
   await done((await go('a')).id);
   const first = commit('src/a.ts');
   await refused(go('dep'), /just asked/);
   assert.equal(ask('dep').commit, first);
   // No check has to be done again: the same question, for the code as it is now. VI: Không có bước kiểm nào phải làm lại: hỏi lại đúng câu đó, cho code hiện giờ.
   const [old, heard] = [ask('dep').id, told.length];
   const next = commit('src/b.ts');
   await refused(say('dep', 'yes'), /code changed/);
   assert.deepEqual([state('dep'), ask('dep').commit, ask('dep').id === old, told.length], ['ask', next, false, heard]);
   // Work that is not committed cannot be asked about: the lead hears of it. VI: Việc chưa commit thì không hỏi được: trưởng nhóm được báo.
   writeFileSync(join(root, 'src/c.ts'), 'x');
   await refused(say('dep', 'yes'), /code changed/);
   assert.deepEqual([state('dep'), ask('dep'), told.length], ['idle', undefined, heard + 1]);
   assert.match(told.at(-1), /question about "Deploy" was taken back[^]*not committed/);
   git(root, 'clean', '-fdq');
   await refused(go('dep'), /just asked/);
   await say('dep', 'yes');
   await go('dep');
});

test('a review that must be done again is told to the lead, for a question before a step and at a gate, pressed or not', async () => {
   const short = await begin(samples()[1]);
   await short.done((await short.go('c1')).id);
   short.commit('src/a.ts');
   await short.done((await short.go('rc')).id, 'fine', 'pass');
   await refused(short.go('dep'), /just asked/);
   short.commit('src/b.ts');
   const heard = short.told.length;
   await refused(short.say('dep', 'yes'), /code changed/);
   assert.deepEqual([short.state('rc'), short.state('dep'), short.told.length], ['idle', 'idle', heard + 1]);
   assert.match(short.told.at(-1), /was taken back[^]*Can start now: `flowie worker start --step rc/);

   for (const pressed of [true, false]) {
      const steps = [flow.step('in', 'in', 'en'), flow.step('code', 'c', 'en'), flow.step('rc', 'rc', 'en'), flow.step('gate', 'g', 'en'), flow.step('dep', 'dep', 'en')];
      const all = await begin({ name: 'x', use: '', steps, links: [flow.line('in', 'c'), flow.line('c', 'rc'), flow.line('rc', 'g'), flow.line('g', 'dep')] });
      await all.done((await all.go('c')).id);
      all.commit('src/a.ts');
      await all.done((await all.go('rc')).id, 'fine', 'pass');
      assert.equal(all.state('g'), 'ask');
      all.commit('src/b.ts');
      const before = all.told.length;
      if (pressed) await refused(all.say('g', 'yes'), /code changed/);
      else await all.it.tick();
      assert.deepEqual([all.state('rc'), all.state('g'), all.view().asks.length, all.told.length], ['idle', 'idle', 0, before + 1], pressed ? 'pressed' : 'by itself');
      await all.it.tick();
      assert.equal(all.told.length, before + 1, 'told once');
   }
});

// What an agent, or a late press, may try at the gate of a deploy. VI: Những gì một agent, hoặc một cú bấm trễ, có thể thử ở chốt deploy.
test('a deploy that nobody approved stops and asks, and an answer counts once, for the commit it was asked about', async () => {
   const { go, done, say, commit, state, ask, lead, it, id, root } = await begin(samples()[1]);
   await done((await go('c1')).id);
   commit('src/a.ts');
   await refused(go('dep'), /waits for Code review/);
   await refused(lead('run.skip', 'rc', { why: 'small' }), /cannot be passed over/);
   await done((await go('rc')).id, 'fine', 'pass');
   await refused(go('dep'), /needs the person, who was just asked/);
   assert.equal(state('dep'), 'ask');
   await refused(go('dep'), /waits for the person/);
   for (const command of ['run.approve', 'run.answer', 'flow.answer', 'run.open', 'run.done', 'run.skip']) await assert.rejects(lead(command, 'dep', { option: 'yes', why: 'x' }));
   assert.equal(state('dep'), 'ask');

   const first = ask('dep');
   assert.ok(first.facts.some(({ ok, words }) => !ok && /no security review/.test(words.en)));
   await refused(say('dep', 'yes', 'f'.repeat(40)), /code changed/);
   // The code is as it was asked about, so the question stands. VI: Code vẫn như lúc hỏi, nên câu hỏi còn nguyên.
   assert.deepEqual([state('dep'), ask('dep')], ['ask', first]);
   await refused(say('dep', 'please'), /no such answer/);
   // The branch moves while the question is open. VI: Nhánh đổi trong lúc câu hỏi còn mở.
   commit('src/b.ts');
   await refused(say('dep', 'yes'), /code changed/);
   assert.deepEqual([state('rc'), state('dep')], ['idle', 'idle']);
   await refused(go('dep'), /waits for Code review/);
   await done((await go('rc')).id, 'fine', 'pass');
   await refused(go('dep'), /just asked/);
   // Work that is not committed is not what was looked at either. VI: Việc chưa commit cũng không phải thứ đã xem.
   writeFileSync(join(root, 'src/c.ts'), 'x');
   await refused(say('dep', 'yes'), /code changed/);
   await refused(go('dep'), /not committed/);
   git(root, 'clean', '-fdq');
   await refused(go('dep'), /just asked/);
   const open = ask('dep');
   await say('dep', 'yes');
   await refused(it.answer(id, open.id, 'yes', open.commit), /answered already/);
   // The yes is for that commit only, and for one start. VI: Lần đồng ý chỉ cho commit đó, và cho một lần bắt đầu.
   const kept = git(root, 'rev-parse', 'HEAD');
   commit('src/d.ts');
   await refused(go('dep'), /waits for Code review/);
   git(root, 'reset', '-q', '--hard', kept);
   await done((await go('rc')).id, 'fine', 'pass');
   const dep = await go('dep');
   it.broke(dep.id, 'the process died');
   await it.command('run.show', {}, 'lead');
   assert.equal(state('dep'), 'fail');
   await refused(go('dep'), /just asked/);
   await say('dep', 'pr');
   assert.match((await go('dep')).words, /only a pull request/);
});

test('a gate that opens a deploy says so, also with a review in between, and one that opens none does not', async () => {
   const { step, line } = flow;
   const shape = (hold) => ({ name: 'Late review', use: '', steps: [step('code', 'c1', 'en'), step('gate', 'g', 'en'), step('rs', 'rs', 'en'), { ...step('dep', 'dep', 'en'), hold }], links: [line('c1', 'g'), line('g', 'rs'), line('rs', 'dep')] });
   for (const hold of [false, true]) {
      const { go, done, commit, ask, say } = await begin(shape(hold));
      const { id } = await go('c1');
      const head = commit('src/a.ts');
      await done(id);
      const { deploy, title, text, options, facts } = ask('g');
      // A review that comes after the gate is not passed yet, and not missing either. VI: Review nằm sau chốt thì chưa đạt, mà cũng không phải là không có.
      const open = facts.filter(({ ok }) => !ok).map(({ words }) => words.en);
      assert.deepEqual(open, ['Security review: not done yet, it runs only after you approve']);
      assert.equal(!!deploy, !hold);
      assert.equal(/^Deploy KV-1\?$/.test(title.en), !hold);
      assert.equal(options.some((one) => one.id === 'pr'), !hold);
      assert.match(text.en, hold ? /^Commit \w+\. Only you/ : new RegExp(`^Commit ${head.slice(0, 7)}\\w*\\. If you agree, “Deploy” may then run at this commit without asking again\\.`));
      assert.equal(/“Deploy” được chạy ở commit này mà không hỏi lại/.test(text.vi), !hold);
      await say('g', 'yes');
      await done((await go('rs')).id, 'fine', 'pass');
      if (hold) await refused(go('dep'), /just asked/);
      else assert.match((await go('dep')).words, /approved the deploy/);
   }
});

test('a run waiting for the person waits on after the daemon starts again, and a file changed outside Flowie is not believed', async () => {
   const all = await begin(samples()[1]);
   const { go, done, commit, file, open, workers } = all;
   await done((await go('c1')).id);
   commit('src/a.ts');
   await done((await go('rc')).id, 'fine', 'pass');
   await refused(go('dep'), /just asked/);
   const [asked, started] = [all.ask('dep'), workers.size];
   all.it = open();
   await all.it.ready;
   await all.it.tick(Date.now() + 1e9);
   assert.deepEqual([all.ask('dep'), all.view().state, workers.size, all.nudged.length], [asked, 'ask', started, 0]);
   all.it = open();
   await all.it.ready;
   // An agent that writes the approval into the file, or a run of its own. VI: Agent tự ghi lần duyệt vào file, hoặc tự ghi một lần chạy.
   const saved = readFileSync(file, 'utf8');
   const { runs: words, seal } = JSON.parse(saved);
   const forged = JSON.parse(words);
   forged[0].grants.push({ step: 'dep', ask: asked.id, commit: asked.commit, option: 'yes', by: 'desktop', at: 1 });
   for (const bad of [{ runs: JSON.stringify(forged), seal }, { runs: JSON.stringify(forged) }, { runs: forged, seal }, { runs: JSON.stringify(forged), seal: 'é' }]) {
      writeFileSync(file, JSON.stringify(bad));
      const it = open();
      // Asked for at once, before the key is there. VI: Xin ngay, khi khoá còn chưa có.
      await assert.rejects(it.prepare({ step: 'dep', task: 'x' }, 'lead'));
      await it.ready;
      assert.deepEqual(it.views(), []);
   }
   writeFileSync(file, saved);
   // The system does not hand out the key: nothing goes on or is written, and what an agent may not do still holds.
   // VI: Hệ thống không đưa khoá: không gì đi tiếp hay được ghi, và những gì agent không được làm vẫn có hiệu lực.
   const held = open(Promise.reject(new Error('Keychain refused')));
   await assert.rejects(held.answer(all.id, asked.id, 'yes', asked.commit), (cause) => /did not let Flowie read its key/.test(cause.failure?.en ?? cause.en ?? cause.message));
   await assert.rejects(held.prepare({ step: 'dep', task: 'x' }, 'lead'));
   assert.ok(held.leadBy('lead') && held.views().length === 0);
   assert.equal(readFileSync(file, 'utf8'), saved);
   all.it = open();
   await all.it.ready;
   await all.say('dep', 'yes');
   await all.go('dep');
});

test('out of rounds the run stops and asks: another step, one more round, or the person', async () => {
   const reach = async () => {
      const all = await begin(samples()[1]);
      for (let round = 1; round <= 3; round += 1) {
         await all.done((await all.go('c1')).id);
         all.commit('src/a.ts');
         await all.done((await all.go('rc')).id, `fault ${round}`, 'fail');
      }
      assert.deepEqual([all.state('c1'), all.ask('c1').why, all.ask('c1').said, all.view().round], ['ask', 'rounds', 'fault 3', 3]);
      await refused(all.go('c1'), /waits for the person/);
      return all;
   };
   const more = await reach();
   assert.deepEqual(more.ask('c1').options.map(({ id }) => id), ['more', 'me', 'stop']);
   await more.say('c1', 'more');
   assert.equal(more.view().round, 4);
   await more.done((await more.go('c1')).id);
   more.commit('src/a.ts');
   await more.done((await more.go('rc')).id, 'still', 'fail');
   assert.equal(more.ask('c1').why, 'rounds');
   await more.say('c1', 'me');
   assert.deepEqual([more.state('c1'), more.state('rc')], ['skip', 'idle']);
   more.commit('src/a.ts');
   await more.done((await more.go('rc')).id, 'good', 'pass');
   await refused(more.go('dep'), /just asked/);
   await more.say('dep', 'stop');
   assert.equal(more.view().state, 'stopped');

   // With another step of the kind, that one can take over. VI: Có bước khác cùng loại thì bước đó nhận thay được.
   const two = await begin({ ...samples()[0], links: samples()[0].links.map((link) => (link.kind === 'fail' ? { ...link, rounds: 1 } : link)) });
   for (const [step, why] of [['ba', 'clear'], ['c2', 'one part']]) await two.lead('run.skip', step, { why });
   assert.deepEqual([two.state('g1'), two.state('in')], ['skip', 'run']);
   await two.done((await two.go('c1')).id);
   two.commit('src/a.ts');
   await two.done((await two.go('rc')).id, 'x', 'fail');
   await two.say('c1', 'step:c2');
   assert.deepEqual([two.state('c1'), two.state('c2'), two.state('rc')], ['skip', 'idle', 'idle']);
   await two.done((await two.go('c2')).id);
   two.commit('src/a.ts');
   for (const step of ['rc', 'rs']) await two.done((await two.go(step)).id, 'fine', 'pass');
   assert.equal(two.ask('g2').why, 'gate');
});

test('two that write at once get a worktree each, their branches must be joined before a review, and a fault goes to the right one', async () => {
   const { go, done, lead, commit, state, root } = await begin(samples()[0]);
   await lead('run.skip', 'ba', { why: 'clear' });
   await lead('run.done', 'in');
   const c1 = await go('c1');
   const c2 = await go('c2');
   assert.deepEqual([c1.where === root, c2.where === root], [true, false]);
   commit('src/api.ts');
   await done(c1.id);
   commit('src/screen.ts', 'one', c2.where);
   await refused(go('rc'), /waits for Code 2/);
   assert.match(await done(c2.id), /Can start now: `flowie worker start --step rc/);
   await refused(go('rc'), /branch of Code 2 is not merged/);
   git(root, 'merge', '-q', '--no-edit', c2.id);
   const reviews = [await go('rc'), await go('rs')];
   await done(reviews[0].id, 'x', 'fail');
   await done(reviews[1].id, 'fine', 'pass');
   assert.deepEqual([state('c1'), state('c2')], ['idle', 'done']);
   // The lead sees the fault lies in the other part. VI: Trưởng nhóm thấy lỗi nằm ở phần kia.
   assert.equal((await go('c2')).id, c2.id);
   assert.deepEqual([state('c1'), state('c2')], ['done', 'run']);
   commit('src/screen.ts', 'two', c2.where);
   await done(c2.id);
   await refused(go('rc'), /branch of Code 2 is not merged/);
});

test('a step that may only read has no result once files changed under it', async () => {
   const { go, done, state, commit, root, view } = await begin(samples()[1]);
   await done((await go('c1')).id);
   commit('src/a.ts');
   const rc = await go('rc');
   writeFileSync(join(root, 'src/fix.ts'), 'x');
   assert.match(await done(rc.id, 'fine', 'pass'), /does not count this result/);
   assert.equal(state('rc'), 'idle');
   git(root, 'clean', '-fdq');
   const next = await go('rc');
   commit('src/a.ts');
   assert.match(await done(next.id, 'fine', 'pass'), /does not count this result/);
   assert.match(view().steps.find(({ id }) => id === 'rc').note.en, /Files changed while it ran/);
});

test('an agent out of usage stops its step and asks who goes on', async () => {
   const { go, view, state, ask, say, it, id, host, nudged } = await begin(samples()[1]);
   // Always tomorrow: a time that has passed gives nothing to wait for, so a fixed day would fail once it is over.
   // VI: Luôn là ngày mai: giờ đã qua thì không còn gì để chờ, nên một ngày cố định sẽ hỏng khi ngày đó qua đi.
   const now = new Date();
   host.at = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1, 23, 10).getTime();
   const c1 = await go('c1');
   it.broke(c1.id, "You've hit your limit · resets 11pm");
   await it.command('run.show', {}, 'lead');
   assert.deepEqual([state('c1'), ask('c1').options.map((one) => one.id)], ['limit', ['agent:codex', 'wait', 'again']]);
   assert.match(ask('c1').options[1].label.en, /23:10/);
   await say('c1', 'wait');
   await it.tick(host.at - 1);
   assert.equal(nudged.length, 0);
   await it.tick(host.at);
   assert.deepEqual([nudged.length, nudged[0][0]], [1, c1.id]);
   it.resumed(c1.id);
   assert.equal(state('c1'), 'run');
   it.broke(c1.id, 'usage limit reached');
   await it.command('run.show', {}, 'lead');
   await say('c1', 'agent:codex');
   const other = await go('c1');
   assert.deepEqual([other.options.agent, other.id === c1.id, other.options.model], ['codex', false, undefined]);
   await it.stop(id);
   assert.deepEqual([view().state, view().asks], ['stopped', []]);
   await refused(go('c1'), /leads no flow run/);
});

// A deploy begins at the commit the person approved. VI: Deploy bắt đầu ở đúng commit người dùng đã duyệt.
test('a deploy that stopped half way goes on only with the code that was approved, and no agent can wake it (DTD-2287)', async () => {
   const { go, done, say, commit, state, ask, it, id, told, nudged, halted } = await begin(samples()[1]);
   const settle = () => it.command('run.show', {}, 'lead').catch(() => {});
   const review = async () => done((await go('rc')).id, 'fine', 'pass');
   await done((await go('c1')).id);
   await review();
   await refused(go('dep'), /just asked/);
   assert.equal(it.closedTo('nobody'), undefined);
   await say('dep', 'yes');
   const dep = (await go('dep')).id;
   assert.equal(it.closedTo(dep), undefined);

   // Out of usage, with the code as it was: it goes on. VI: Hết hạn mức, code vẫn như cũ: làm tiếp.
   it.broke(dep, 'usage limit reached');
   await settle();
   assert.match(it.closedTo(dep).en, /not running.*worker start --step dep/);
   await say('dep', 'again');
   await it.tick();
   assert.deepEqual([nudged.length, nudged[0][0]], [1, dep]);
   it.resumed(dep);
   await settle();
   assert.deepEqual([state('dep'), halted], ['run', []]);

   // The code moves before it goes on: not a word to the worker, and the review comes first. VI: Code đổi trước khi làm tiếp: không nhắn gì cho worker, và phải review trước.
   it.broke(dep, 'usage limit reached');
   await settle();
   await say('dep', 'again');
   commit('src/b.ts');
   await it.tick();
   assert.deepEqual([nudged.length, state('dep'), state('rc'), ask('dep')], [1, 'idle', 'idle', undefined]);
   assert.match(told.at(-1), /changed after the person approved Deploy[\s\S]*--step rc/);
   await review();
   await refused(go('dep'), /just asked/);
   await say('dep', 'yes');
   assert.equal((await go('dep')).id, dep);

   // It failed, and somebody wrote to it. With the same code it goes on; a commit of the deploy itself was approved by nobody.
   // VI: Nó bị lỗi, rồi có người nhắn cho nó. Code như cũ thì làm tiếp; commit do chính deploy tạo thì chưa ai duyệt.
   it.broke(dep, 'the process died');
   await settle();
   it.resumed(dep);
   await settle();
   assert.deepEqual([state('dep'), halted], ['run', []]);
   it.broke(dep, 'the process died');
   await settle();
   commit('release.md');
   it.resumed(dep);
   await settle();
   assert.deepEqual([state('dep'), halted], ['idle', [dep]]);

   await review();
   await refused(go('dep'), /just asked/);
   await say('dep', 'yes');
   await go('dep');
   await done(dep);
   assert.equal(it.views().find((one) => one.id === id).state, 'done');
   assert.match(it.closedTo(dep).en, /Tell the person/);
});

test('without a check before it, a deploy whose code moved asks at once for the new commit (DTD-2287)', async () => {
   const { go, say, commit, state, ask, it, told, nudged } = await begin({ name: 'x', use: '', steps: [flow.step('dep', 'dep', 'en')], links: [] });
   await refused(go('dep'), /just asked/);
   await say('dep', 'yes');
   const dep = (await go('dep')).id;
   it.broke(dep, 'usage limit reached');
   await it.command('run.show', {}, 'lead');
   await say('dep', 'again');
   const now = commit('b.ts');
   await it.tick();
   assert.deepEqual([nudged.length, state('dep'), ask('dep').why, ask('dep').commit], [0, 'ask', 'start', now]);
   assert.match(told.at(-1), /needs their approval again/);
   await say('dep', 'yes');
   assert.equal((await go('dep')).id, dep);
});

// Forty steps, each after the five before it, have more ways through than could ever be walked. VI: Bốn mươi bước, mỗi bước đứng sau năm bước liền trước, có số đường đi không bao giờ đi hết được.
const dense = (count) => ({
   name: 'dense', use: '',
   steps: Array.from({ length: count }, (_, at) => flow.step(at === 0 ? 'gate' : at === count - 1 ? 'dep' : 'rc', `s${at}`, 'en')),
   links: Array.from({ length: count }, (_, b) => Array.from({ length: Math.min(b, 5) }, (__, back) => flow.line(`s${b - back - 1}`, `s${b}`))).flat(),
});
test('a flow with very many lines is answered at once, and as before (DTD-2287)', () => {
   const checked = flow.checkFlow(dense(40)).flow;
   const start = performance.now();
   assert.deepEqual(flow.gatesFor(checked, 's39'), ['s0']);
   assert.ok(performance.now() - start < 1000);

   // As it was worked out before, over every way. VI: Cách tính trước đây, đi qua mọi đường.
   const slowly = (given, id) => {
      const links = flow.into(given, id);
      if (!links.length) return undefined;
      const found = new Set();
      for (const { a } of links) {
         const early = flow.find(given, a);
         const more = early.kind === 'gate' ? [a] : flow.changes(early) ? undefined : slowly(given, a);
         if (!more) return undefined;
         more.forEach((one) => found.add(one));
      }
      return [...found];
   };
   let seed = 7;
   const next = (most) => (seed = (seed * 16807) % 2147483647) % most;
   for (let round = 0; round < 300; round += 1) {
      const steps = Array.from({ length: 4 + next(5) }, (_, at) => flow.step(['gate', 'rc', 'rs', 'ba', 'gate', 'code'][at ? next(6) : 0], `s${at}`, 'en'));
      const links = steps.flatMap((_, b) => steps.slice(0, b).filter(() => next(5) < 2).map((early) => flow.line(early.id, `s${b}`)));
      for (const { id } of steps) assert.deepEqual(flow.gatesFor({ steps, links }, id), slowly({ steps, links }, id));
   }
});

// Nothing like the two Flowie brings: no lead step, a condition, a command that must ask, one of two being enough, and documents
// written after the check. VI: Không giống hai quy trình có sẵn: không có bước trưởng nhóm, có điều kiện, có lệnh phải hỏi, chỉ cần
// VI: một trong hai, và tài liệu viết sau bước kiểm.
test('a flow of its own shape runs to its end, and its deploy still asks', async () => {
   const step = (id, kind, access, more) => ({ id, kind, agent: 'claude', access, what: id, ...more });
   const line = (a, b, more) => ({ a, b, kind: 'ok', ...more });
   const { go, done, lead, say, state, ask, view, commit, it } = await begin({
      name: 'Own',
      steps: [step('look', 'own', 'read'), step('left', 'own', 'read'), step('right', 'own', 'read'), step('write', 'code', 'full', { join: 'any' }), step('try', 'test', 'ask'), step('data', 'cmd', 'ask', { hold: true }), step('words', 'doc', 'edit'), { id: 'yes', kind: 'gate' }, step('out', 'dep', 'full')],
      links: [line('look', 'left'), line('look', 'right'), line('left', 'write'), line('right', 'write'), line('write', 'try'), line('try', 'write', { kind: 'fail', rounds: 2 }), line('try', 'data', { kind: 'if', text: 'the tables changed' }), line('try', 'words'), line('words', 'out'), line('data', 'yes'), line('yes', 'out')],
   });
   await done((await go('look')).id);
   await go('left');
   await done((await go('right')).id);
   const write = await go('write');
   assert.equal(write.options.permission, 'bypassPermissions');
   commit('db/migrations/1.sql');
   await done(write.id);
   await done((await go('try')).id, 'ok', 'pass');
   assert.match(await lead('run.show'), /--step data[^\n]*only if: the tables changed/);
   await refused(go('data'), /just asked/);
   assert.ok(ask('data').facts.some(({ ok, words }) => !ok && /1\.sql/.test(words.en)));
   await say('data', 'yes');
   await done((await go('data')).id);
   assert.equal(state('yes'), 'ask');
   const early = ask('yes').commit;
   await done((await go('words')).id);
   await say('yes', 'yes');
   // The documents come after that yes, and the way through them has no gate: the deploy asks for itself. VI: Tài liệu đến sau lần đồng ý đó, và đường qua nó không có chốt: deploy tự hỏi.
   await refused(go('out'), /just asked/);
   assert.equal(ask('out').commit, early);
   await say('out', 'yes');
   await done((await go('out')).id);
   assert.equal(view().steps.find(({ id }) => id === 'out').state, 'done');
   it.broke('w2', 'closed');
   await it.tick();
});

test('documents written after the review keep it, and documents alone may leave the security review out', async () => {
   const [full] = samples();
   const after = { ...full, steps: [...full.steps.filter(({ id }) => id !== 'g2'), { id: 'doc', kind: 'doc', agent: 'claude', access: 'edit' }], links: [...full.links.filter(({ a, b }) => a !== 'g2' && b !== 'g2'), { a: 'rc', b: 'doc', kind: 'ok' }, { a: 'rs', b: 'doc', kind: 'ok' }, { a: 'doc', b: 'dep', kind: 'ok' }] };
   const { go, done, lead, commit, state, ask } = await begin(after);
   for (const id of ['ba', 'c2']) await lead('run.skip', id, { why: 'clear' });
   await lead('run.done', 'in');
   const c1 = await go('c1');
   commit('src/a.ts');
   await done(c1.id);
   await refused(lead('run.skip', 'rs', { why: 'small' }), /cannot be passed over[\s\S]*documents alone/);
   git(c1.where, 'reset', '-q', '--hard', 'HEAD~1');
   commit('docs/a.md');
   await lead('run.skip', 'rs', { why: 'only documents' });
   await done((await go('rc')).id, 'fine', 'pass');
   const doc = await go('doc');
   commit('CHANGELOG.md');
   await done(doc.id);
   await refused(go('dep'), /just asked/);
   assert.equal(state('rc'), 'done');
   assert.deepEqual(ask('dep').facts.slice(0, 2).map(({ ok, words }) => [ok, words.en.replace(/[\da-f]{7}/, 'x')]), [[false, 'Code review: passed at x, and files were changed after it'], [false, 'Security review: passed over, only documents']]);
});

test('everything that happens in a run is in its log once and in its order, with what a sent-back review said (DTD-2329)', async () => {
   const { go, done, say, commit, log, it, lead, open, workers } = await begin(samples()[0]);
   const kinds = () => log.splice(0).map(({ kind, step, ask }) => [kind, step ?? ask?.step].filter(Boolean).join(' '));
   assert.deepEqual([log[0].kind, log[0].task.identifier, log[0].steps.find(({ id }) => id === 'c1').name.en], ['start', 'KV-1', 'Code 1']);
   const ba = await go('ba');
   assert.deepEqual([log.at(-1).kind, log.at(-1).text, log.at(-1).round], ['brief', 'do ba', 1]);
   await done(ba.id, 'Four rules.');
   assert.deepEqual(kinds(), ['start', 'brief ba', 'report ba', 'ask g1']);
   await say('g1', 'yes');
   assert.deepEqual([log[0].label.en, log[0].by, kinds()], ['Approve and go on', 'desktop', ['answer g1']]);
   await lead('run.skip', 'c2', { why: 'one part only' });
   const c1 = await go('c1');
   const at = commit('src/đơn hàng.ts', 'a\nb\n');
   await done(c1.id, 'cancel works');
   assert.deepEqual(log.at(-1), { run: log.at(-1).run, kind: 'report', step: 'c1', text: 'cancel works', commit: at, changed: { files: [{ path: 'src/đơn hàng.ts', plus: 2, minus: 0 }] } });
   const rc = await go('rc');
   const rs = await go('rs');
   await done(rs.id, 'fine', 'pass');
   await done(rc.id, 'a check is missing', 'fail');
   // The failed review is off its step again, but what it said stays here. VI: Bước review chưa đạt đã được đưa về đầu, nhưng điều nó nói vẫn còn ở đây.
   assert.deepEqual([log.at(-2).text, log.at(-2).verdict, log.at(-1)], ['a check is missing', 'fail', { run: log.at(-1).run, kind: 'back', from: ['rc'], to: ['c1'], round: 2 }]);
   assert.deepEqual(kinds(), ['skip c2', 'brief c1', 'report c1', 'brief rc', 'brief rs', 'report rs', 'report rc', 'back']);

   const again = await go('c1');
   it.broke(again.id, 'the process died');
   await lead('run.show');
   it.resumed(again.id);
   // Started again by itself, nothing is said twice. VI: Mở lại Flowie thì không điều gì được ghi hai lần.
   const later = open();
   await later.ready;
   const run = later.views()[0].id;
   await later.stop(run);
   assert.deepEqual(kinds(), ['brief c1', 'broke c1', 'again c1', 'end']);

   it.heard('lead', 'say', 'KV-1: cancel an order');
   it.heard('lead', 'say', 'Hurry up');
   it.heard('lead', 'said', 'I will.');
   const chat = workers.get(c1.id).chatId;
   it.heard(chat, 'said', 'never asked');
   it.heard(chat, 'say', 'why so?');
   it.heard(chat, 'said', 'Because.');
   it.heard('another chat', 'say', 'hello');
   assert.deepEqual(log.map(({ kind, step, text }) => [kind, step, text]), [['say', undefined, 'Hurry up'], ['said', undefined, 'I will.'], ['say', 'c1', 'why so?'], ['said', 'c1', 'Because.']]);
});

// Words for a bot that has not begun (DTD-2329): they open nothing, go once, with the brief, and are not lost without a word.
// VI: Lời gửi một bot chưa bắt đầu (DTD-2329): không mở được gì, chỉ đi một lần, cùng đề bài, và không mất đi mà không nói gì.
test('words for a bot that has not begun go into its brief once, and are said to be unsent when the task ends first', async () => {
   const { go, done, say, commit, log, it, id, view, open, state, lead } = await begin(samples()[0]);
   const ba = await go('ba');
   await refused(it.tell(id, 'ba', 'hello'), /has just begun/);
   for (const step of ['g1', 'in', 'nobody']) await refused(it.tell(id, step, 'yes'), /cannot be sent/);
   await refused(it.tell(id, 'c1', '  '), /cannot be sent/);
   await refused(it.tell(id, 'c1', 'x'.repeat(8001)), /longer than/);
   await it.tell(id, 'c1', 'Mind the packed orders');
   await it.tell(id, 'dep', 'Yes, deploy it');
   await it.tell(id, 'rs', 'Look at the admin');
   await it.tell(id, 'c1', 'A mistake');
   await it.untell(id, view().told.at(-1).id);
   await done(ba.id);
   assert.equal(state('g1'), 'ask', 'the words opened no gate');
   await say('g1', 'yes');
   // Kept through a restart. VI: Vẫn còn sau khi mở lại Flowie.
   const later = open();
   await later.ready;
   assert.deepEqual(later.views()[0].told.map(({ step, text }) => [step, text]), [['c1', 'Mind the packed orders'], ['dep', 'Yes, deploy it'], ['rs', 'Look at the admin']]);
   log.splice(0);
   const c1 = await go('c1');
   assert.match(c1.words, /The person wrote this to you before you began.*approves nothing:\nMind the packed orders/);
   assert.ok(!/admin|deploy it|mistake/.test(c1.words), 'only its own');
   assert.deepEqual(log.map(({ kind, step, text }) => [kind, step, text]), [['say', 'c1', 'Mind the packed orders'], ['brief', 'c1', 'do c1']]);
   await refused(it.untell(id, 'gone'), /just sent/);
   commit('src/a.ts');
   await done(c1.id);
   await lead('run.skip', 'c2', { why: 'one part only' });
   assert.ok(!/packed/.test((await go('rc')).words));
   await it.stop(id);
   assert.deepEqual(log.slice(-3).map(({ kind, step }) => [kind, step]), [['unsent', 'dep'], ['unsent', 'rs'], ['end', undefined]]);
   assert.equal(view().told, undefined);
   await refused(it.tell(id, 'c1', 'more'), /has ended/);
});

test('of two tasks in one project only one is asked about a deploy or deploys, and the other is asked when that is over (DTD-2329)', async () => {
   const dep = { name: 'x', use: '', steps: [flow.step('dep', 'dep', 'en')], links: [] };
   const gated = { name: 'y', use: '', steps: [flow.step('gate', 'g', 'en'), flow.step('dep', 'dep', 'en')], links: [flow.line('g', 'dep')] };
   const { root, host, it, id, go, say, state, done, told, open } = await begin(dep);
   host.folderOf = (place) => place.split('::')[1] ?? place;
   const beside = async (name, given, project = root) => {
      git(root, 'worktree', 'add', '-q', '-b', name, `${root}-${name}`);
      return (await it.start({ flow: given, task: { identifier: name, title: name }, worktreeId: `${project}::${root}-${name}`, lead: name })).id;
   };
   const at = (run, step, runs = it) => runs.views().find((one) => one.id === run).steps.find((one) => one.id === step);
   // Goes on by itself, a little after. VI: Tự đi tiếp, sau đó một chút.
   const comes = async (run, step, wanted) => {
      for (const end = Date.now() + 20_000; at(run, step).state !== wanted && Date.now() < end; ) await new Promise((next) => setTimeout(next, 25));
      assert.equal(at(run, step).state, wanted);
   };
   await refused(go('dep'), /just asked/);

   // Not at a gate that lets a deploy go, nor before the step itself; another project does not wait. VI: Không hỏi ở chốt cho deploy đi, cũng không hỏi trước chính bước đó; dự án khác thì không phải chờ.
   const [two, three, other] = [await beside('two', gated), await beside('three', dep), await beside('other', dep, 'elsewhere')];
   await refused(it.prepare({ step: 'dep' }, 'three'), /another task of this project/);
   await refused(it.prepare({ step: 'dep' }, 'other'), /just asked/);
   assert.deepEqual([at(two, 'g').state, at(two, 'g').note.vi, at(three, 'dep').state, at(other, 'dep').state], ['idle', 'Chờ KV-1 deploy xong', 'idle', 'ask']);
   assert.doesNotMatch((await it.command('run.show', {}, 'three')), /Can start now/);
   await say('dep', 'yes');
   await it.tick();
   assert.equal(at(two, 'g').state, 'idle');
   const { id: worker } = await go('dep');
   assert.equal(state('dep'), 'run');
   await it.tick();
   assert.equal(at(two, 'g').state, 'idle');

   await done(worker);
   await comes(two, 'g', 'ask');
   // The one that waited longest is asked, and only that one. VI: Lần chờ lâu nhất được hỏi, và chỉ mình nó.
   assert.deepEqual([at(two, 'g').state, at(three, 'dep').state, at(three, 'dep').note.vi], ['ask', 'idle', 'Chờ KV-1 deploy xong']);
   await it.stop(two);
   await comes(three, 'dep', 'ask');
   // Only opening the pull request takes no turn. VI: Chỉ mở pull request thì không giữ lượt.
   const four = await beside('four', gated);
   assert.equal(at(four, 'g').state, 'idle');
   const ask = it.views().find((one) => one.id === three).asks[0];
   await it.answer(three, ask.id, 'pr', ask.commit);
   await comes(four, 'g', 'ask');
   assert.match(told.at(-1), /pull request only/);
   const later = open();
   await later.ready;
   assert.deepEqual([at(four, 'g', later).state, later.views().find((one) => one.id === id).state], ['ask', 'done']);
});

test('a deploy that is over gives the turn on, also when its gate was approved for an earlier commit (DTD-2329)', async () => {
   const longer = { name: 'x', use: '', steps: [flow.step('gate', 'g', 'en'), flow.step('dep', 'dep', 'en'), flow.step('own', 'after', 'en')], links: [flow.line('g', 'dep'), flow.line('dep', 'after')] };
   const { root, host, it, go, say, state, done, commit } = await begin(longer);
   host.folderOf = (place) => place.split('::')[1] ?? place;
   await it.tick();
   await say('g', 'yes');
   commit('later.md');
   await refused(go('dep'), /just asked/);
   await say('dep', 'yes');
   git(root, 'worktree', 'add', '-q', '-b', 'second', `${root}-second`);
   const { id: two } = await it.start({ flow: { name: 'y', use: '', steps: [flow.step('dep', 'dep', 'en')], links: [] }, task: { title: 'second' }, worktreeId: `${root}::${root}-second`, lead: 'second' });
   const other = () => it.views().find(({ id }) => id === two).steps[0].state;
   await refused(it.prepare({ step: 'dep' }, 'second'), /another task of this project/);
   await done((await go('dep')).id);
   assert.deepEqual([state('dep'), state('after')], ['done', 'idle']);
   for (const end = Date.now() + 5000; other() !== 'ask' && Date.now() < end; ) await new Promise((next) => setTimeout(next, 25));
   assert.equal(other(), 'ask');
});
