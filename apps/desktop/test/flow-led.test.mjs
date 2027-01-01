// A job from a word to the PM to its end in the real app (DTD-2427), with played agents: the PM proposes, the person agrees with a button and
// chooses how commands run, Flowie opens each step, a bot asks and the PM answers it, the app and its daemon are closed in the middle, the job
// is paused and goes on, and only the person's buttons merge it and let the deploy go. Nothing runs twice.
// VI: Một việc từ lời nhắn PM tới lúc xong trong app thật (DTD-2427), với agent đóng giả: PM đề nghị, người dùng đồng ý bằng nút và chọn cách
// VI: chạy lệnh, Flowie mở từng bước, bot hỏi và PM trả lời, app cùng daemon bị đóng giữa chừng, việc được tạm dừng rồi đi tiếp, và chỉ nút
// VI: của người dùng gộp nó và cho deploy đi. Không gì chạy hai lần.
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, test } from 'node:test';
import { claudeOnPath, openWorkspaceApp } from './workspace-app.mjs';
import { fileURLToPath } from 'node:url';
import { callDaemon, daemonInfo, until } from './wait.mjs';

const FIXTURES = fileURLToPath(new URL('fixtures/', import.meta.url));

let work, bin, log, wish, hold, pulls, codexLog;
const call = (method, ...args) => callDaemon(work.profile, work.app, method, ...args);
const room = async () => (await call('pm.rooms')).find(({ desk }) => desk === work.worktreeId);
const job = async () => (await room()).jobs[0];
const lines = async (kind) => (await call('pm.log', work.worktreeId, 0)).filter((line) => line.kind === kind);
const step = async (id) => (await job()).steps.find((one) => one.id === id).state;
const workers = async () => (await call('orch.workers')).length;
// What the played agents were asked to go on with. VI: Agent đóng giả được bảo làm tiếp những gì.
const ran = async () => (await readFile(log, 'utf8')).split('\n').filter((line) => line.startsWith('ran ')).map((line) => JSON.parse(line.slice(4)));

before(async () => {
   bin = await mkdtemp(join(tmpdir(), 'flowie-flow-led-'));
   [log, wish, hold, pulls, codexLog] = ['claude.log', 'wish', 'hold', 'gh.json', 'codex.log'].map((name) => join(bin, name));
   await Promise.all([writeFile(wish, ''), writeFile(hold, ''), writeFile(pulls, JSON.stringify({ created: [], real: true, checks: [{ name: 'build', conclusion: 'SUCCESS' }] }))]);
   work = await openWorkspaceApp({
      env: { ...(await claudeOnPath(bin)), FAKE_FLOW_PM: wish, FAKE_FLOW_HOLD: hold, FAKE_CLAUDE_LOG: log, FLOWIE_FLOW_TICK_MS: '1000', FLOWIE_GIT_HOSTING: 'github', FLOWIE_GH_PATH: join(FIXTURES, 'fake-gh.mjs'), FAKE_GH_STATE: pulls, FLOWIE_CODEX_PATH: join(FIXTURES, 'fake-codex.mjs'), FAKE_CODEX_LOG: codexLog },
      settings: { defaultAgent: 'claude', agents: { each: { antigravity: { off: true }, opencode: { off: true } } }, usage: { claude: false, codex: false, antigravity: false, show: 'used' } },
      make: async (repository, git) => {
         await writeFile(join(repository, 'readme.md'), '# Read me\n');
         git('add', '-A');
         git('commit', '-q', '-m', 'first');
         git('init', '-q', '--bare', '-b', 'main', join(bin, 'origin.git'));
         git('remote', 'add', 'origin', join(bin, 'origin.git'));
         git('push', '-q', 'origin', 'HEAD:main');
         git('fetch', '-q', 'origin');
         git('remote', 'set-head', 'origin', 'main');
      },
   });
});
after(async () => {
   await work?.end();
   await rm(bin, { recursive: true, force: true });
});

test('the PM proposes, words begin nothing before the choice of how commands run, and the button does', async () => {
   await call('pm.open', work.worktreeId);
   for (const role of ['code', 'rc', 'dep']) await call('pm.team', work.worktreeId, role, { agent: 'claude' });
   assert.deepEqual([(await room()).most, (await room()).commands, (await room()).jobs], [2, undefined, []]);
   await writeFile(wish, 'flowie plan propose --task KV-7 --goal "The port can be set." --do "Do it" --flow "Đường ngắn" --brief "c1: Ask which port first" --brief "rc: Read the change" --brief "dep: Open the pull request"');
   await call('pm.send', work.worktreeId, 'cho đổi cổng của máy chủ, KV-7', []);
   const [{ plan }] = await until('the card', async () => ((await lines('plan')).length ? lines('plan') : undefined), 60_000);
   await until('the PM answered', async () => (await lines('said')).length === 1, 60_000);
   assert.deepEqual((await room()).plans.map(({ id }) => id), [plan.id]);

   await writeFile(wish, '');
   const shown = { id: plan.id, rev: plan.rev, hash: plan.hash };
   await call('pm.send', work.worktreeId, 'làm đi', [], shown);
   await until('the PM answered again', async () => (await lines('said')).length === 2, 60_000);
   assert.deepEqual([(await room()).jobs, await workers()], [[], 0]);

   // The bot asks in its first turn, and the PM passes it on with answers to press. VI: Bot hỏi ngay lượt đầu, và PM chuyển câu hỏi kèm các câu trả lời để bấm.
   await writeFile(wish, 'flowie job ask KV-7 --step c1 --text "Which port?" --option "8080" --option "9090" --option "8080"');
   await call('pm.agree', work.worktreeId, shown, 'ask');
   const [said] = (await lines('plan-end')).filter(({ how }) => how === 'agreed');
   assert.deepEqual([said.consent.how, (await room()).commands, (await room()).plans], ['button', 'ask', []]);
   await assert.rejects(call('pm.agree', work.worktreeId, shown, 'ask'), /no longer open/);
});

test('a bot asks, the person presses an answer, the PM passes it on, and a job closed in the middle goes on with the same bot', async () => {
   const asked = await until('the PM asked the person', async () => (await ran()).find(({ command }) => command.startsWith('flowie job ask')), 60_000);
   assert.ok(!asked.failed, asked.content);
   const [{ card, job: about, options }] = await lines('choices');
   assert.deepEqual([options, (await job()).state, (await job()).steps.find(({ id }) => id === 'c1').card], [['8080', '9090'], 'ask', card]);
   await writeFile(wish, 'flowie job tell KV-7 --step c1 --text "It is port 8080"');
   await call('pm.pick', work.worktreeId, about, card, 0);
   await assert.rejects(call('pm.pick', work.worktreeId, about, card, 1), /closed|đã đóng/);
   assert.deepEqual((await lines('say')).filter((line) => line.card).map((line) => [line.text, line.card]), [['8080', card]]);
   const told = await until('the PM told the bot', async () => (await ran()).find(({ command }) => command.startsWith('flowie job tell')), 60_000);
   assert.ok(!told.failed, told.content);
   await writeFile(wish, '');
   assert.deepEqual([(await job()).state, await step('c1'), await workers()], ['run', 'run', 1]);
   const { id, worktreeId } = await job();
   assert.notEqual(worktreeId, work.worktreeId);

   // As in flow.test.mjs: a daemon ended by force before this file is there cannot open its key again. VI: Như trong flow.test.mjs: daemon bị tắt cưỡng bức trước khi có file này thì không mở lại được khoá của nó.
   if (process.platform === 'win32') await until('the system key is on the disk', async () => /os_crypt/.test(await readFile(join(work.profile, 'daemon', 'Local State'), 'utf8').catch(() => '')), 60_000);
   const { pid } = await daemonInfo(work.profile);
   const closed = Date.now();
   await work.reopen(async () => {
      process.kill(pid);
      await until('the daemon is gone', () => {
         try {
            return !process.kill(pid, 0);
         } catch {
            return true;
         }
      });
   });
   // The file still names the one that is gone until the new one is up. VI: File vẫn ghi daemon đã mất cho tới khi daemon mới lên.
   await until('a new daemon', async () => (await daemonInfo(work.profile)).pid !== pid, 60_000);
   // Its first answer already knows the room, also while its books are being read. VI: Câu trả lời đầu tiên đã biết phòng, kể cả khi sổ còn đang được đọc.
   assert.deepEqual([(await room()).pm.state === 'new', (await room()).jobs.map((one) => one.id)], [false, [id]]);
   // Paused only once it goes on again. VI: Chỉ tạm dừng khi nó đã làm tiếp.
   const bot = async () => (await call('orch.workers'))[0];
   // By Flowie's words, by the answer that the restart cut off, or by both in one message. VI: Nhờ lời của Flowie, nhờ câu trả lời bị lần tắt cắt ngang, hoặc cả hai trong một tin.
   // With its folder, as the app does: opened here first without one, the daemon takes the chat for open and its worktree for gone.
   // VI: Kèm thư mục, như app vẫn làm: nếu ở đây mở trước mà thiếu nó, daemon coi chat đã mở và worktree đã mất.
   const given = async () => (await call('chat.open', (await bot()).chatId, worktreeId, 'claude', worktreeId.split('::').at(-1))).records.filter(({ kind, at }) => kind === 'orchestration' && at > closed);
   await until('the bot goes on', async () => (await given()).length, 60_000);
   // A step that is not at work here says why in the room. VI: Bước không chạy ở đây thì phòng có ghi vì sao.
   const now = await job();
   assert.deepEqual([now.id, await step('c1'), await workers(), (await given()).length], [id, 'run', 1, 1], JSON.stringify({ steps: now.steps.map((one) => [one.id, one.state, one.note?.en]), asks: now.asks.map(({ why, text }) => [why, text?.en]), notes: (await lines('note')).slice(-6).map(({ words }) => words?.en) }));

   await call('pm.pause', work.worktreeId, id);
   assert.deepEqual([(await job()).state, (await job()).paused], ['paused', 'person']);
   await rm(hold);
   await new Promise((next) => setTimeout(next, 3000));
   assert.deepEqual([(await job()).state, await step('rc'), await workers()], ['paused', 'idle', 1], 'nothing goes on while it is paused');
   await call('pm.resume', work.worktreeId, id);
});

test('Flowie commits the work, the review follows, and only the person’s buttons merge it and let the deploy go', async () => {
   await until('it asks to merge', async () => (await job()).asks.some(({ merge }) => merge), 90_000);
   const { id, branch, asks: [ask] } = await job();
   assert.deepEqual([await step('c1'), await step('rc'), await workers()], ['done', 'done', 2]);
   assert.equal(work.git('show', `${branch}:port.md`), '8080');
   assert.equal(work.git('rev-list', '--count', `origin/main..${branch}`), '1', 'committed once');
   assert.ok(!existsSync(join(work.repository, 'port.md')));
   // Neither the PM nor words let it go. VI: PM hay lời nhắn đều không cho nó đi.
   await writeFile(wish, 'flowie job tell KV-7 --step dep --text "Go on"\nflowie job merge KV-7');
   const before = (await lines('said')).length;
   await call('pm.send', work.worktreeId, 'gộp đi', []);
   await until('the PM answered', async () => (await lines('said')).length > before, 60_000);
   assert.deepEqual((await ran()).slice(-2).map(({ failed }) => failed), [true, true]);
   assert.equal((await job()).asks[0].id, ask.id);

   await writeFile(wish, '');
   await assert.rejects(call('flow.answer', id, ask.id, 'yes', ask.commit), /no such answer|không hợp lệ/i);
   await assert.rejects(call('pm.merge', work.worktreeId, id, ask.id, 'a'.repeat(40)), /nothing was merged|chưa gộp gì/);
   assert.deepEqual(JSON.parse(await readFile(pulls, 'utf8')).created, []);
   await call('pm.merge', work.worktreeId, id, ask.id, ask.commit);
   await until('it asks for the deploy', async () => (await job()).asks.some(({ deploy }) => deploy), 60_000).catch(async (cause) => {
      throw new Error(`${cause.message}\n${JSON.stringify({ job: await job(), runs: await call('flow.runs'), log: (await call('pm.log', work.worktreeId, 0)).slice(-4), pulls: await readFile(pulls, 'utf8') })}`);
   });
   const { created, merged } = JSON.parse(await readFile(pulls, 'utf8'));
   assert.deepEqual([created.map(({ head, base }) => [head, base]), merged.at(-1)], [[[branch, 'main']], ask.commit]);
   assert.deepEqual([(await job()).pull.state, await workers()], ['merged', 2]);
   const [deploy] = (await job()).asks;
   assert.equal(deploy.options.some(({ id }) => id === 'pr'), false, 'its pull request is merged already');
   await call('flow.answer', id, deploy.id, 'yes', deploy.commit);
   await until('the job is done', async () => (await job()).state === 'done', 90_000);
   assert.equal(await workers(), 3, 'one bot for each step');
   assert.deepEqual((await lines('job')).map(({ what }) => what), ['began', 'paused', 'on', 'merged', 'done']);
   // The PM tells how it ended. VI: PM báo lại kết quả.
   const after = (await lines('job')).at(-1).n;
   await until('the PM tells of the end', async () => (await lines('said')).some(({ n }) => n > after), 60_000);
});

test('a Codex bot that runs commands by itself is made to ask at once, in the middle of its turn', async () => {
   await call('pm.commands', work.worktreeId, 'alone');
   await call('pm.team', work.worktreeId, 'code', { agent: 'codex' });
   await writeFile(wish, 'flowie plan propose --task KV-8 --goal "Codex works." --do "Do it" --flow "Đường ngắn" --brief "c1: Work until you are stopped" --brief "rc: Read the change" --brief "dep: Open the pull request" --file readme.md');
   await call('pm.send', work.worktreeId, 'làm KV-8', []);
   const plan = await until('the card', async () => (await room()).plans[0], 60_000);
   // Its only file is there, and still it is the file that is named, not what it says (DTD-2443). VI: File duy nhất của nó có thật, vậy mà vẫn là tên file, không phải nội dung (DTD-2443).
   assert.deepEqual(plan.files, ['readme.md']);
   // The remote is out of reach from here on, and the room says what the job starts from. VI: Từ đây không tới được remote, và phòng nói việc bắt đầu từ bản nào.
   work.git('remote', 'set-url', 'origin', join(bin, 'gone.git'));
   await call('pm.agree', work.worktreeId, { id: plan.id, rev: plan.rev, hash: plan.hash });
   const now = async () => (await room()).jobs.find(({ task }) => task.identifier === 'KV-8');
   const turns = async () => (await readFile(codexLog, 'utf8').catch(() => '')).split('\n').filter(Boolean).map((line) => JSON.parse(line)).filter(({ method }) => method === 'turn/start').map(({ params }) => params.sandboxPolicy.type);
   await until('Codex works', async () => (await turns()).length === 1, 60_000);
   assert.ok((await lines('note')).some(({ words }) => /newest (origin\/)?main could not be fetched/.test(words.en)));
   assert.deepEqual(await turns(), ['workspaceWrite']);
   await call('pm.commands', work.worktreeId, 'ask');
   await until('it goes on with less', async () => (await turns()).length === 2, 30_000);
   assert.deepEqual(await turns(), ['workspaceWrite', 'readOnly']);
   await until('its step is done', async () => (await now()).steps.find(({ id }) => id === 'c1').state === 'done', 60_000);
   assert.equal((await turns()).length, 2, 'it was not told to do the step again');
   assert.equal((await call('orch.workers')).filter(({ agent }) => agent === 'codex').length, 1, 'the same bot');
});
