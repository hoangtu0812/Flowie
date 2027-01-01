// The PM of a room in the real app (DTD-2428), with a played agent: its turn carries the state from Flowie, it runs its own commands without
// a question and nothing else, it cannot write, and a chat of it that is gone is made again from the book.
// VI: PM của phòng trong app thật (DTD-2428), với agent đóng giả: lượt của nó mang tình trạng do Flowie đọc, nó chạy lệnh của mình mà không phải
// VI: hỏi và không chạy được lệnh khác, không ghi được file, và chat của nó mất đi thì được mở lại từ sổ.
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, test } from 'node:test';
import { claudeOnPath, openWorkspaceApp } from './workspace-app.mjs';
import { callDaemon, daemonInfo, until } from './wait.mjs';

let work, bin, log, wish, hold;
const call = (method, ...args) => callDaemon(work.profile, work.app, method, ...args);
const lines = (kind) => call('pm.log', work.worktreeId, 0).then((all) => all.filter((line) => line.kind === kind));
const ran = async () => (await readFile(log, 'utf8').catch(() => '')).split('\n').filter((line) => line.startsWith('ran ')).map((line) => JSON.parse(line.slice(4)));
// The turns of the played PM that came to their end, with the messages each was given. VI: Các lượt đã xong của PM đóng giả, kèm những tin mỗi lượt nhận.
const answers = async () => (await readFile(log, 'utf8').catch(() => '')).split('\n').filter((line) => line.startsWith('pm ')).map((line) => JSON.parse(line.slice(3)));
// Every answer stands in the room and no turn runs. VI: Mọi câu trả lời đã có trong phòng và không lượt nào đang chạy.
const rests = () => until('the PM rests', async () => (await call('pm.rooms')).find(({ pm }) => pm.chatId).pm.state === 'rest' && JSON.stringify((await lines('said')).map(({ text }) => text)) === JSON.stringify((await answers()).map(({ reply }) => reply)), 60_000);
// The person writes `words`; the played PM then does each line of `does` and answers. The answer is that of the turn that was given these words:
// the PM may say something of its own in between. VI: Người dùng viết `words`; PM đóng giả làm từng dòng của `does` rồi trả lời. Câu trả lời là của đúng lượt đã nhận
// VI: tin này: PM có thể tự nói thêm điều khác xen vào.
const write = async (words, does = [], shown, files = []) => {
   await writeFile(wish, does.join('\n'));
   const earlier = (await answers()).length;
   await call('pm.send', work.worktreeId, words, files, shown);
   const { reply } = await until(`the PM answers "${words}"`, async () => (await answers()).slice(earlier).find(({ wrote }) => wrote.includes(words)), 60_000);
   await rests();
   return reply;
};

before(async () => {
   bin = await mkdtemp(join(tmpdir(), 'flowie-flow-pm-'));
   [log, wish, hold] = ['claude.log', 'wish', 'hold'].map((name) => join(bin, name));
   work = await openWorkspaceApp({
      env: { ...(await claudeOnPath(bin)), FAKE_FLOW_PM: wish, FAKE_FLOW_HOLD: hold, FAKE_CLAUDE_LOG: log, FLOWIE_FLOW_TICK_MS: '1000', FAKE_CLAUDE_ASKED: join(bin, 'asked') },
      settings: { defaultAgent: 'claude', agents: { each: { codex: { off: true }, antigravity: { off: true }, opencode: { off: true } } }, usage: { claude: false, codex: false, antigravity: false, show: 'used' } },
      make: async (repository, git) => {
         await writeFile(join(repository, 'readme.md'), '# Read me\n');
         git('add', '-A');
         git('commit', '-q', '-m', 'first');
      },
   });
});
after(async () => {
   await work?.end();
   await rm(bin, { recursive: true, force: true });
});

// The window reads the room with every change, so what it shows would come late. VI: Cửa sổ đọc phòng sau mỗi thay đổi, nên những gì nó hiện sẽ tới muộn.
test('reading the room runs no agent', async () => {
   const times = async () => (await readFile(join(bin, 'asked'), 'utf8')).length;
   await call('pm.rooms');
   const before_ = await times();
   for (let turn = 0; turn < 6; turn += 1) await call('pm.rooms');
   // One look behind it may fall in between. VI: Có thể xen vào một lần xem lại ở phía sau.
   assert.ok((await times()) - before_ <= 1, `${(await times()) - before_} times`);
});

test('the PM answers from the state Flowie gives it, runs only its own commands, and writes nothing', async () => {
   const { chatId } = await call('pm.open', work.worktreeId);
   assert.equal(await write('KV-1 tới đâu rồi?', ['flowie room show', 'flowie worker start --agent claude --task "Do it"', 'flowie run start --task "Do it"', 'flowie automations list', 'Write']), 'PM: You are the PM; state given.');
   const [shown, ...others] = await ran();
   assert.ok(!shown.failed && /State of the room at/.test(shown.content), JSON.stringify(shown));
   assert.deepEqual(others.map(({ failed }) => failed), [true, true, true], JSON.stringify(others));
   assert.ok(!existsSync(join(work.repository, 'pm.md')));
   assert.deepEqual([await call('orch.workers'), await call('flow.runs')], [[], []]);
   // A second message goes on in the same chat, without the words of the start. VI: Tin thứ hai nối tiếp cùng chat, không kèm lời dặn lúc đầu.
   assert.equal(await write('làm đi', [], { id: 'plan-1', rev: 1, hash: 'x' }), 'PM: state given.');
   assert.equal((await call('pm.open', work.worktreeId)).chatId, chatId);
   assert.deepEqual(await lines('plan-end'), []);
});

test('a plan the person agrees to runs step by step to its end, without its PM', async () => {
   const room = async () => (await call('pm.rooms')).find(({ pm }) => pm.chatId);
   await write('làm giúp mình phần ghi chú', ['flowie plan propose --task "Write the notes" --goal "Notes for readers" --do "Do it" --flow "Đường ngắn" --brief "c1: Write them" --brief "rc: Read them" --brief "dep: Open the pull request"']);
   const [proposed] = (await ran()).slice(-1);
   assert.ok(!proposed.failed, JSON.stringify(proposed));
   const { plans: [plan] } = await room();
   const shown = { id: plan.id, rev: plan.rev, hash: plan.hash };
   assert.deepEqual([plan.steps[0].access, plan.steps[0].alone], ['edit', 'auto']);
   // The project has not chosen how commands run, so words are not enough. VI: Dự án chưa chọn cách chạy lệnh, nên nhắn là chưa đủ.
   await write('làm đi', [], shown);
   assert.deepEqual((await room()).jobs, []);
   await call('pm.agree', work.worktreeId, shown, 'alone');
   await call('chat.close', (await room()).pm.chatId);
   // This project is on no service, so its job ends with the branch (DTD-2430). VI: Dự án này không có dịch vụ nào, nên việc dừng ở nhánh đã xong (DTD-2430).
   const job = await until('the job ends with its branch', async () => (await room()).jobs.find(({ state }) => state === 'done'), 90_000);
   assert.equal(job.steps.find(({ kind }) => kind === 'dep').state, 'skip');
   assert.deepEqual(job.steps.filter(({ kind }) => kind === 'code' || kind === 'rc').map(({ state }) => state), ['done', 'done']);
   assert.deepEqual([(await room()).commands, (await room()).plans, (await call('flow.runs')).length], ['alone', [], 1]);
   assert.equal((await lines('plan-end')).at(-1).how, 'agreed');
   // The end of a job wakes the PM, in a chat made anew as the other was closed. VI: Việc kết thúc thì PM được gọi, trong chat mở mới vì chat kia đã đóng.
   assert.equal((await until('the PM is told of the end', async () => (await answers()).find(({ wrote }) => !wrote.length), 60_000)).reply, 'PM: You are the PM; the conversation so far; state given.');
   await rests();
});

test('the chat of the PM only reads, and one that was closed is made again from the book', async () => {
   const { chatId } = await call('pm.open', work.worktreeId);
   await assert.rejects(call('chat.configure', chatId, { permissionMode: 'bypassPermissions' }), /may only read|chỉ được đọc/);
   await call('chat.close', chatId);
   assert.equal(await write('còn nhớ không?'), 'PM: You are the PM; the conversation so far; state given.');
   assert.notEqual((await call('pm.open', work.worktreeId)).chatId, chatId);
   assert.deepEqual((await lines('say')).map(({ text }) => text), ['KV-1 tới đâu rồi?', 'làm đi', 'làm giúp mình phần ghi chú', 'làm đi', 'còn nhớ không?']);
});

test('the PM reads a file the person attached, and not the one beside it', async () => {
   // Where the window keeps what was picked. VI: Nơi cửa sổ giữ file đã chọn.
   const kept = join(work.profile, 'ai-attachments', 'pm');
   await mkdir(kept, { recursive: true });
   const [need, beside] = ['1a2b3c4d-need.md', '1a2b3c4d-beside.md'].map((name) => join(kept, name));
   for (const path of [need, beside]) await writeFile(path, 'Orders are filtered by day');
   await write(`đọc giúp mình, đừng đọc ${beside}`, [`Read ${need}`, `Read ${beside}`], undefined, [need]);
   const reads = (await readFile(log, 'utf8')).split('\n').filter((line) => line.startsWith('read [')).map((line) => JSON.parse(line.slice(5)));
   assert.deepEqual(reads, [[need, 'allow'], [beside, 'deny']]);
});

test('a job that waits in the queue begins after Flowie and its daemon were closed, before anyone opens the room', async () => {
   const room = async () => (await call('pm.rooms')).find(({ pm }) => pm.chatId);
   const jobOf = async (title) => (await room()).jobs.find(({ task }) => task.title === title);
   const plans = (title) => `flowie plan propose --task "${title}" --goal "${title}" --do "Do it" --flow "Đường ngắn" --brief "c1: Write" --brief "rc: Read" --brief "dep: Open the pull request"`;
   const agreed = async (title, does = []) => {
      await write(`làm ${title}`, [plans(title), ...does]);
      const [{ id, rev, hash }] = (await room()).plans;
      await write('làm đi', [], { id, rev, hash });
      return until(`the job ${title}`, () => jobOf(title));
   };
   // Were its deploy still to wait for a yes, the first job would wait for it and keep its place. VI: Nếu deploy của nó còn đợi đồng ý thì việc đầu phải đợi theo và giữ chỗ.
   await call('flow.stop', (await jobOf('Write the notes')).id);
   await writeFile(hold, '');
   await call('flow.most', work.worktreeId, 1);
   const first = await agreed('Task A');
   await until('the first job runs', async () => (await jobOf('Task A')).state === 'run', 60_000);
   assert.equal((await agreed('Task B', [`flowie job show ${first.id}`])).state, 'queue');
   const shown = (await ran()).findLast(({ command }) => command.startsWith('flowie job show'));
   assert.ok(!shown.failed, JSON.stringify(shown));
   // As in flow.test.mjs: the system key has to be on the disk before the daemon is ended. VI: Như trong flow.test.mjs: khoá hệ thống phải nằm trên đĩa trước khi tắt daemon.
   if (process.platform === 'win32') await until('the system key is on the disk', async () => /os_crypt/.test(await readFile(join(work.profile, 'daemon', 'Local State'), 'utf8').catch(() => '')), 60_000);
   await work.reopen(async () => {
      const { pid } = await daemonInfo(work.profile);
      process.kill(pid);
      await until('the daemon is gone', () => {
         try {
            return !process.kill(pid, 0);
         } catch {
            return true;
         }
      });
   });
   assert.equal((await until('the queue is read', () => jobOf('Task B').catch(() => undefined))).state, 'queue');
   await rm(hold);
   // The second begins once the first has done all it can without the person. VI: Việc thứ hai bắt đầu khi việc đầu đã làm hết phần không cần người dùng.
   for (const title of ['Task A', 'Task B']) await until(`${title} is reviewed`, async () => (await jobOf(title)).steps.find(({ id }) => id === 'rc').state === 'done', 90_000);
   assert.equal((await call('flow.runs')).length, 3, 'none was begun twice');
});
