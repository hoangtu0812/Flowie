// Flows on a phone (DTD-2284), with the real runs in a real Git folder and the real phone server, without the app: what a phone gets of a
// run, and that an answer from it counts once, for the commit it was shown.
// VI: Quy trình trên điện thoại (DTD-2284), với các lần chạy thật trong thư mục Git thật và phần phục vụ điện thoại thật, không cần app: điện
// VI: thoại nhận gì của một lần chạy, và câu trả lời của nó chỉ tính một lần, đúng commit nó đã thấy.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { writeFileSync } from 'node:fs';
import { mkdtemp, readFile, realpath, rm } from 'node:fs/promises';
import { homedir, tmpdir } from 'node:os';
import { join, sep } from 'node:path';
import { after, before, test } from 'node:test';
import { pathToFileURL } from 'node:url';
import { build } from 'esbuild';

let folder;
let flow;
let runs;
let phone;
let MobileServer;
before(async () => {
   folder = await realpath(await mkdtemp(join(tmpdir(), 'flowie-phone-flow-')));
   const load = async (name) => {
      const file = join(folder, `${name.replace('/', '-')}.mjs`);
      await build({ entryPoints: [`src/${name}.ts`], bundle: true, format: 'esm', platform: 'node', outfile: file, logLevel: 'silent', banner: { js: "import { createRequire } from 'node:module'; const require = createRequire(import.meta.url);" } });
      return import(pathToFileURL(file).href);
   };
   [flow, runs, phone, { MobileServer }] = [await load('ai/flow'), await load('ai/flow-runs'), await load('mobile/flows'), await load('mobile/server')];
});
after(() => rm(folder, { recursive: true, force: true, maxRetries: 5 }));

const git = (cwd, ...args) => execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@t', '-c', 'core.autocrlf=false', ...args], { cwd, encoding: 'utf8' }).trim();
const keys = { seal: async (text) => text, open: async (text) => text };

// A run that waits at the gate before its deploy, or without a gate at the deploy itself, and a phone paired with the computer that keeps it.
// VI: Một lần chạy đang chờ ở chốt trước deploy, hoặc ở chính bước deploy khi không có chốt, và một điện thoại đã ghép với máy tính giữ nó.
async function begin(gate = true) {
   const root = await mkdtemp(join(folder, 'project-'));
   git(root, 'init', '-q', '-b', 'main');
   const commit = (name) => (writeFileSync(join(root, name), `${Math.random()}`), git(root, 'add', '-A'), git(root, 'commit', '-q', '-m', name), git(root, 'rev-parse', 'HEAD'));
   commit('a.txt');
   const given = { name: 'Small', use: '', steps: [flow.step('in', 'in', 'vi'), ...(gate ? [flow.step('gate', 'g', 'vi')] : []), flow.step('dep', 'dep', 'vi')], links: gate ? [flow.line('in', 'g'), flow.line('g', 'dep')] : [flow.line('in', 'dep')] };
   const file = `${root}.json`;
   const it = new runs.FlowRuns(file, Promise.resolve('k'.repeat(40)), {
      git: async (at, ...args) => git(at, ...args), folderOf: () => root, worker: () => undefined, stop: () => {}, interrupt: () => {}, tellLead: () => {}, tellWorker: () => {}, changed: () => {},
   });
   const { id } = await it.start({ flow: given, task: { identifier: 'KV-1', title: 'cancel an order' }, worktreeId: `r::${root}`, lead: 'lead' });
   await it.command('run.done', { id: 'in', summary: `Work in ${root}` }, 'lead');
   const home = await mkdtemp(join(folder, 'home-'));
   const server = new MobileServer(home, { call: async (method, args, by) => answers[method](args, by) }, keys);
   const answers = { 'mobile.answerFlow': async (args, by) => void (await it.answer(args[0], args[1], args[2], args[3], by)) };
   const device = { id: 'a', name: 'My phone', key: 'k', pairedAt: 1 };
   server.saved.devices.push(device);
   const send = async (args, once, method = 'mobile.answerFlow') => {
      const got = [];
      const session = { device, socket: { readyState: 1, OPEN: 1, send: (answer) => got.push(answer), close: () => {}, terminate: () => {} }, channel: { seal: (body) => body }, fitted: new Set() };
      server.sessions.add(session);
      await server.call(session, { type: 'call', id: 1, method, args, once });
      return got[0]?.error?.message ?? 'ok';
   };
   const log = async () => (await readFile(join(home, 'mobile-audit.log'), 'utf8')).trim().split('\n').map((one) => JSON.parse(one));
   return { root, commit, it, id, server, answers, send, log, view: () => it.views().find((one) => one.id === id), saved: async () => JSON.parse(JSON.parse(await readFile(file, 'utf8')).runs)[0] };
}

test('an answer from a phone counts once, for the commit it was shown, and says which phone gave it', async () => {
   const { it, id, send, log, view, commit, saved } = await begin();
   const [ask] = view().asks;
   assert.equal(ask.deploy, true);
   const later = commit('b.txt');
   assert.match(await send([id, ask.id, 'yes', ask.commit]), /The code changed/);
   const [next] = view().asks;
   assert.deepEqual([next.commit, next.id === ask.id], [later, false]);
   // The commit of the older question does not open the newer one, which stays. VI: Commit của câu hỏi cũ không mở được câu mới, và câu mới vẫn còn.
   assert.match(await send([id, next.id, 'yes', ask.commit]), /The code changed/);
   const [last] = view().asks;
   assert.equal(last.id, next.id);
   assert.equal(await send([id, last.id, 'yes', later], 'press-1'), 'ok');
   // The same press sent again after a lost connection, and another press. VI: Đúng lần bấm đó gửi lại sau khi mất mạng, và một lần bấm khác.
   assert.equal(await send([id, last.id, 'yes', later], 'press-1'), 'ok');
   // The id of a press is for that answer alone. VI: Mã của một lần bấm chỉ dành cho đúng câu trả lời đó.
   for (const other of [[id, last.id, 'stop', later], [id, last.id, 'yes', ask.commit], [id, 'q', 'yes', later]]) assert.match(await send(other, 'press-1'), /id of another one/);
   assert.match(await send([id, last.id, 'yes', later], 'press-2'), /answered already/);
   await it.ready;
   const { grants } = await saved();
   assert.deepEqual(grants.map(({ ask: asked, option, by, device, commit: at }) => [asked, option, by, device, at]), [[last.id, 'yes', 'phone: My phone', 'a', later]]);
   const results = (await log()).filter(({ event }) => event === 'result');
   assert.deepEqual(results.map(({ name, args, done }) => [name, args[2], args[3], !!done]), [['My phone', 'yes', ask.commit, false], ['My phone', 'yes', ask.commit, false], ['My phone', 'yes', later, true], ['My phone', 'yes', later, true], ['My phone', 'stop', later, false], ['My phone', 'yes', ask.commit, false], ['My phone', 'yes', later, false], ['My phone', 'yes', later, false]]);
});

test('an answer still in line when its phone is taken off the list does not count', async () => {
   const { it, id, server, send, view, saved, log } = await begin();
   const [ask] = view().asks;
   // Other work of the run holds the answer up. VI: Việc khác của lần chạy giữ câu trả lời lại.
   let go;
   const busy = it.alone(it.runOf(id), () => new Promise((done) => (go = done)));
   const sent = send([id, ask.id, 'yes', ask.commit], 'press');
   await new Promise((done) => setTimeout(done, 50));
   server.revoke('a');
   go();
   await Promise.all([busy, sent]);
   assert.equal(view().asks[0].id, ask.id, 'the question stays');
   assert.match((await log()).at(-1).failed, /no longer paired/);
   // The computer still answers it. VI: Máy tính vẫn trả lời được.
   await it.answer(id, ask.id, 'yes', ask.commit);
   assert.deepEqual((await saved()).grants.map(({ by, device }) => [by, device]), [['desktop', undefined]]);
});

test('while the computer lets no phone approve a deploy, that yes is refused however it is sent, and nothing else is', async () => {
   for (const gate of [true, false]) {
      const { it, id, server, send, view, saved, log } = await begin(gate);
      if (!gate) await assert.rejects(it.prepare({ step: 'dep' }, 'lead'));
      const [ask] = view().asks;
      assert.deepEqual([ask.deploy, ask.why], [true, gate ? 'gate' : 'start']);
      const yes = [id, ask.id, 'yes', ask.commit];
      // Turned off while the answer is in line behind other work of the run. VI: Bị tắt khi câu trả lời đang xếp hàng sau việc khác của lần chạy.
      let go;
      const busy = it.alone(it.runOf(id), () => new Promise((done) => (go = done)));
      const sent = send(yes, 'press');
      await new Promise((done) => setTimeout(done, 50));
      server.allowDeploy(false);
      go();
      await busy;
      const refused = /does not let phones approve a deploy/;
      assert.match(await sent, refused);
      // The same press again, and one without an id. VI: Đúng lần bấm đó gửi lại, và một lần không có mã.
      for (const once of ['press', undefined]) assert.match(await send(yes, once), refused);
      assert.deepEqual([view().asks[0].id, (await saved()).grants], [ask.id, []], 'the question stays and nothing is approved');
      assert.match((await log()).at(-1).failed, refused);
      if (gate) {
         // On again, without pairing again, that press counts. VI: Bật lại thì lần bấm đó được tính, không phải ghép lại.
         server.allowDeploy(true);
         assert.equal(await send(yes, 'press'), 'ok');
      } else assert.equal(await send([id, ask.id, 'pr', ask.commit]), 'ok');
      await it.ready;
      assert.deepEqual((await saved()).grants.map(({ option, device }) => [option, device]), [[gate ? 'yes' : 'pr', 'a']]);
   }
   // The computer itself is not asked, and a phone still stops a run. VI: Chính máy tính thì không bị chặn, và điện thoại vẫn dừng được lần chạy.
   const [own, other] = [await begin(), await begin()];
   for (const { server } of [own, other]) server.allowDeploy(false);
   const [asked] = own.view().asks;
   await own.it.answer(own.id, asked.id, 'yes', asked.commit);
   assert.deepEqual((await own.saved()).grants.map(({ by }) => by), ['desktop']);
   assert.equal(await other.send([other.id, other.view().asks[0].id, 'stop', undefined]), 'ok');
   assert.equal(other.view().state, 'stopped');
});

test("a phone's call leaves no typed word of a flow in the log, keeps no long text, and is answered however deep it is", async () => {
   const { server, answers, send, log } = await begin();
   for (const method of ['mobile.saveFlows', 'mobile.buildFlow']) {
      answers[method] = async () => { throw new Error('“PRIVATE step” leads nowhere'); };
      assert.match(await send(['w', [], {}], undefined, method), /PRIVATE step/, 'the phone itself hears why');
      assert.equal((await log()).at(-1).failed, 'not done');
   }
   answers['mobile.saveFlows'] = async () => null;
   assert.equal(await send(['w', [{ use: 'x'.repeat(100_000) }], 1], 'long', 'mobile.saveFlows'), 'ok');
   assert.ok([...server.done.values()].every(({ said }) => said.length < 60));
   const deep = JSON.parse(`${'['.repeat(100_000)}${']'.repeat(100_000)}`);
   answers['mobile.flows'] = async () => null;
   assert.equal(await send([deep, { name: deep }], undefined, 'mobile.flows'), 'ok');
   assert.match(await send([deep], 'deep'), /./);
});

test('a phone gets the runs without the folders of the computer, and only the newest of those that ended', async () => {
   const { root, view } = await begin();
   const run = view();
   run.asks[0].said = `See ${root}\\a.txt, ${root.replaceAll('\\', '/')}/a.txt, ${root}er and ${join(homedir(), 'notes.md')}; GET /api/v1/orders stays.`;
   const [sent] = phone.phoneFlows([run]);
   const name = root.split(/[\\/]/).at(-1);
   // The temporary folder is in the home folder on Windows and outside it on macOS, where only the last name of another path stays.
   // VI: Thư mục tạm nằm trong thư mục nhà trên Windows và nằm ngoài trên macOS, nơi một đường dẫn khác chỉ còn tên cuối.
   const beside = root.startsWith(homedir() + sep) ? root.replace(homedir(), '~') : name;
   assert.equal(sent.asks[0].said, `See ${name}\\a.txt, ${name}/a.txt, ${beside}er and ${join('~', 'notes.md')}; GET /api/v1/orders stays.`);
   for (const [said, told] of [
      ['See D:\\work\\secret\\.env and src/a.ts', 'See .env and src/a.ts'],
      ['Read `D:\\My work\\a b\\.env`, "/srv/my app/x.ts" and it is fine', 'Read `.env`, "x.ts" and it is fine'],
      ['/Users/other/app/x.ts:3, /c/work/y.ts and \\\\server\\share\\z.ts', 'x.ts:3, y.ts and z.ts'],
      ['GET /api/v1/orders and src/a.ts; https://a.b/c/d and/or "it"', 'GET /api/v1/orders and src/a.ts; https://a.b/c/d and/or "it"'],
   ]) {
      run.asks[0].said = said;
      assert.equal(phone.phoneFlows([run])[0].asks[0].said, told);
   }
   assert.equal(sent.steps.find(({ id }) => id === 'in').note.en, `Work in ${name}`);
   assert.ok(!('rev' in sent) && sent.steps.every((step) => !('workerId' in step)));
   assert.equal(sent.worktreeId, run.worktreeId);
   const ended = Array.from({ length: 14 }, (_, at) => ({ ...run, id: `e${at}`, endedAt: at + 1 }));
   assert.deepEqual(phone.phoneFlows([...ended, run]).map(({ id }) => id), [run.id, ...ended.toReversed().slice(0, 10).map(({ id }) => id)]);

   // Those that wait come as runs of one step that says which they are in the queue and why, in words an app from before the rooms shows.
   // VI: Các task phải chờ tới dưới dạng lần chạy có một bước nói nó đứng thứ mấy và vì sao, bằng chữ mà app bản trước khi có phòng cũng hiện.
   const queue = ['Opening', 'Second', 'Third'].map((title, at) => ({ id: `w${at}`, at, task: { title }, flow: 'Small', worktreeId: run.worktreeId, ...(!at && { starting: true }) }));
   const room = { desk: 'desk', most: 1, queue, done: [] };
   const told = (more, open) => phone.phoneFlows([run], [{ ...room, ...more }], open).slice(1).map(({ steps: [{ note }] }) => note.en);
   const [, ...waits] = phone.phoneFlows([...ended, run], [room]).slice(0, 4);
   assert.deepEqual(waits.map(({ id, task, state, waiting, lead, worktreeId, asks }) => [id, task.title, state, waiting, lead, worktreeId, asks.length]), ['Opening', 'Second', 'Third'].map((title, at) => [`w${at}`, title, 'run', true, '', run.worktreeId, 0]));
   assert.deepEqual(waits.toSorted((one, other) => other.startedAt - one.startedAt), waits, 'the phone, newest first, keeps the order of the queue');
   assert.ok(waits.every(({ startedAt }) => startedAt < run.startedAt));
   assert.deepEqual(told(), ['It is being started.', 'Number 1. This desk works on 1 at a time.', 'Number 2. This desk works on 1 at a time.']);
   assert.match(told({}, false)[1], /^Number 1\. The window of Flowie is closed/);
   for (const [held, words] of [['stopped', /was stopped/], ['broken', /failed/], ['problem', /could not be started/]]) assert.match(told({ held })[2], words);
   assert.equal(told({ held: 'problem', queue: [{ ...queue[1], problem: { vi: 'x', en: `No folder ${root}` } }] })[0], `Number 1. It could not be started: No folder ${name}`);
});

test('a phone starts only a saved flow, from the list it was shown', () => {
   const saved = { flows: flow.sampleFlows('en', ['claude']), rev: 3 };
   const start = (given) => phone.phoneStart('r::w', given, saved);
   assert.deepEqual(start({ flow: 1, rev: 3, task: { identifier: 'KV-1', title: ' a\n b ' }, fresh: true }), { flow: saved.flows[1], task: { identifier: 'KV-1', title: 'a b' }, worktreeId: 'r::w', fresh: true });
   for (const given of [undefined, { flow: 1, rev: 2 }, { flow: 9, rev: 3 }, { flow: { steps: [] }, rev: 3 }]) assert.throws(() => start(given), (cause) => /just changed/.test(cause.en));
   assert.throws(() => start({ flow: 0, rev: 3, task: { title: '  ' } }), (cause) => /what is to be done/.test(cause.en));
});
