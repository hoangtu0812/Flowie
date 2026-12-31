// The PM of a room in the real app (DTD-2428), with a played agent: its turn carries the state from Flowie, it runs its own commands without
// a question and nothing else, it cannot write, and a chat of it that is gone is made again from the book.
// VI: PM của phòng trong app thật (DTD-2428), với agent đóng giả: lượt của nó mang tình trạng do Flowie đọc, nó chạy lệnh của mình mà không phải
// VI: hỏi và không chạy được lệnh khác, không ghi được file, và chat của nó mất đi thì được mở lại từ sổ.
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, test } from 'node:test';
import { claudeOnPath, openWorkspaceApp } from './workspace-app.mjs';
import { callDaemon, until } from './wait.mjs';

let work, bin, log, wish;
const call = (method, ...args) => callDaemon(work.profile, work.app, method, ...args);
const lines = (kind) => call('pm.log', work.worktreeId, 0).then((all) => all.filter((line) => line.kind === kind));
const ran = async () => (await readFile(log, 'utf8').catch(() => '')).split('\n').filter((line) => line.startsWith('ran ')).map((line) => JSON.parse(line.slice(4)));
let turns = 0;
// The person writes `words`; the played PM then does each line of `does` and answers. VI: Người dùng viết `words`; PM đóng giả làm từng dòng của `does` rồi trả lời.
const write = async (words, does = [], shown) => {
   await writeFile(wish, does.join('\n'));
   await call('pm.send', work.worktreeId, words, [], shown);
   turns += 1;
   return until(`answer ${turns} of the PM`, async () => (await lines('said'))[turns - 1]?.text, 60_000);
};

before(async () => {
   bin = await mkdtemp(join(tmpdir(), 'flowie-flow-pm-'));
   [log, wish] = ['claude.log', 'wish'].map((name) => join(bin, name));
   work = await openWorkspaceApp({
      env: { ...(await claudeOnPath(bin)), FAKE_FLOW_PM: wish, FAKE_CLAUDE_LOG: log, FLOWIE_FLOW_TICK_MS: '1000' },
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

test('the PM answers from the state Flowie gives it, runs only its own commands, and writes nothing', async () => {
   const { chatId } = await call('pm.open', work.worktreeId);
   assert.equal(await write('KV-1 tới đâu rồi?', ['flowie room show', 'flowie worker start --agent claude --task "Do it"', 'flowie run start --task "Do it"', 'flowie automations list', 'Write']), 'PM: You are the PM; state given.');
   const [shown, ...others] = await ran();
   assert.ok(!shown.failed && /State of the room at/.test(shown.content), shown.content);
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
   await write('làm giúp mình phần ghi chú', ['flowie plan propose --task "Write the notes" --goal "Notes for readers" --flow "Đường ngắn" --brief "c1: Write them" --brief "rc: Read them" --brief "dep: Open the pull request"']);
   const [proposed] = (await ran()).slice(-1);
   assert.ok(!proposed.failed, proposed.content);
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
});

test('the chat of the PM only reads, and one that was closed is made again from the book', async () => {
   const { chatId } = await call('pm.open', work.worktreeId);
   await assert.rejects(call('chat.configure', chatId, { permissionMode: 'bypassPermissions' }), /may only read|chỉ được đọc/);
   await call('chat.close', chatId);
   assert.equal(await write('còn nhớ không?'), 'PM: You are the PM; the conversation so far; state given.');
   assert.notEqual((await call('pm.open', work.worktreeId)).chatId, chatId);
   assert.deepEqual((await lines('say')).map(({ text }) => text), ['KV-1 tới đâu rồi?', 'làm đi', 'làm giúp mình phần ghi chú', 'làm đi', 'còn nhớ không?']);
});
