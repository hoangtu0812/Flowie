// A task through a flow from a phone (DTD-2284), in the real app with its daemon: a phone reads the saved flows, gives a task to one, reads the
// run with no folder of the computer in it, and approves the deploy at the commit it was shown.
// VI: Một task đi qua quy trình từ điện thoại (DTD-2284), trong app thật cùng daemon: điện thoại đọc các quy trình đã lưu, giao task cho một quy
// VI: trình, đọc lần chạy mà không thấy thư mục nào của máy tính, và duyệt deploy đúng commit nó đã thấy.
import assert from 'node:assert/strict';
import { mkdtemp, readFile, realpath, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, test } from 'node:test';
import { freePort } from './free-port.mjs';
import { P, phone as pair } from './phone.mjs';
import { callDaemon, until } from './wait.mjs';
import { claudeOnPath, openWorkspaceApp } from './workspace-app.mjs';

let work, bin, phone, main;
const home = () => phone.call('mobile.home', undefined, { desks: true, flows: true });
const asked = (why) => until(why, async () => (await home()).flows.runs[0]?.asks[0], 90_000);
const daemon = (method, ...args) => callDaemon(work.profile, work.app, method, ...args);

before(async () => {
   bin = await mkdtemp(join(tmpdir(), 'flowie-phone-flows-'));
   const port = await freePort();
   work = await openWorkspaceApp({
      env: { ...(await claudeOnPath(bin)), FLOWIE_FLOW_TICK_MS: '1000', FLOWIE_MOBILE_PORT: String(port) },
      settings: { defaultAgent: 'claude', agents: { permission: 'acceptEdits', each: { codex: { off: true }, antigravity: { off: true }, opencode: { off: true } } }, usage: { claude: false, codex: false, antigravity: false } },
      make: async (repository, git) => {
         await writeFile(join(repository, 'readme.md'), '# Read me\n');
         git('add', '-A');
         git('commit', '-q', '-m', 'first');
      },
   });
   await daemon('mobile.enable', true);
   phone = await pair(port, P.decodeOffer((await daemon('mobile.offer')).url));
   main = (await home()).worktrees[0];
});
after(async () => {
   phone?.socket.close();
   await work?.end();
   await rm(bin, { recursive: true, force: true });
});

test('a phone gives a task to a saved flow, and approves its deploy at the commit it was shown', async () => {
   assert.equal((await phone.call('mobile.home', undefined, { desks: true })).flows, undefined, 'only a phone that asks gets the flows');
   assert.deepEqual((await home()).flows, { runs: [] });
   const saved = await phone.call('mobile.flows', main.id, 'en');
   const short = saved.flows.findIndex(({ name }) => /^Short/.test(name));
   await assert.rejects(phone.call('mobile.flows', 'x::C:/elsewhere', 'en'), /no such worktree/);
   await assert.rejects(phone.call('mobile.startFlow', main.id, { flow: short, rev: saved.rev + 1, task: { title: 'x' }, fresh: false }), /just changed/);
   for (const method of ['flow.start', 'flow.answer']) await assert.rejects(phone.call(method), /Not allowed/);
   const made = await phone.call('mobile.startFlow', main.id, { flow: short, rev: saved.rev, task: { identifier: 'KV-7', title: 'Fix the total' }, fresh: true });
   const ask = await asked('a question of the flow');
   const { flows, worktrees } = await home();
   const [run] = flows.runs;
   assert.deepEqual([run.id, run.worktreeId, run.task], [made.runId, made.worktreeId, { identifier: 'KV-7', title: 'Fix the total' }]);
   assert.ok(run.worktreeId !== main.id && worktrees.some(({ id }) => id === run.worktreeId), 'in a worktree of its own');
   assert.ok(phone.events.some(({ channel }) => channel === 'flow:changed'));
   // Only the id of a worktree, which every phone has had, names a folder. VI: Chỉ id của worktree, thứ điện thoại nào cũng đã có, là nêu thư mục.
   const words = JSON.stringify(run, (key, value) => (key === 'worktreeId' ? undefined : value)).replaceAll('\\\\', '/').toLowerCase();
   const folder = run.worktreeId.split('::')[1];
   for (const place of [folder, await realpath(folder)]) assert.ok(!words.includes(place.replaceAll('\\', '/').toLowerCase()), 'a folder of the computer');

   assert.deepEqual([ask.deploy, /^[0-9a-f]{40}$/.test(ask.commit)], [true, true]);
   await assert.rejects(phone.call('mobile.answerFlow', run.id, ask.id, 'yes', '0'.repeat(40)), /The code changed/);
   assert.equal((await home()).flows.runs[0].asks[0].id, ask.id, 'the question stays');
   await phone.call('mobile.answerFlow', run.id, ask.id, 'yes', ask.commit);
   await assert.rejects(phone.call('mobile.answerFlow', run.id, ask.id, 'yes', ask.commit), /answered already/);
   await until('the run ended', async () => (await home()).flows.runs[0].state === 'done', 90_000);
   const log = (await readFile(join(work.profile, 'mobile-audit.log'), 'utf8')).trim().split('\n').map((line) => JSON.parse(line));
   const answers = log.filter(({ event, method }) => event === 'result' && method === 'mobile.answerFlow');
   assert.deepEqual(answers.map(({ name, args, done }) => [name, args[2], !!done]), [['Test phone', 'yes', false], ['Test phone', 'yes', true], ['Test phone', 'yes', false]]);
   assert.ok(!JSON.stringify(log).includes('Fix the total'), 'the words of a task stay out of the log');
});
