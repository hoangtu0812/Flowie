// "Run the flow for …" written in a chat of the real app (DTD-2326): that chat leads and the run begins at once; what an agent asks
// for by itself begins only after the person said yes on the card; and a task given while another runs waits in the queue.
// VI: Viết "chạy quy trình cho …" trong một chat của app thật (DTD-2326): chat đó dẫn và lần chạy bắt đầu ngay; điều agent tự xin thì chỉ
// VI: bắt đầu khi người dùng đồng ý trên thẻ; và task giao lúc task khác đang chạy thì vào hàng chờ.
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, test } from 'node:test';
import { claudeOnPath, openWorkspaceApp } from './workspace-app.mjs';
import { callDaemon, tabRows, until } from './wait.mjs';

let work, bin, hold, log, wish;
const [first, second] = [randomUUID(), randomUUID()];
const chat = (id) => work.pane.locator(`[data-chat="${id}"]`);
const runs = () => callDaemon(work.profile, work.app, 'flow.runs');
const ran = async () => (await readFile(log, 'utf8').catch(() => '')).split('\n').filter((line) => line.startsWith('ran ')).map((line) => JSON.parse(line.slice(4)));
// The room of the project's PM, and what is open at its right. VI: Phòng PM của dự án, và phần đang mở bên phải.
const room = () => work.pane.locator('[data-pm-room]:visible');
const side = () => room().locator('[data-pm-side]');
const job = (title) => room().locator('[data-pm-jobs] [data-job]').filter({ hasText: title });
let done = 0;
// The person writes `words`, and the agent then runs `command`, whatever they said. VI: Người dùng viết `words`, rồi agent chạy `command`, bất kể họ nói gì.
const write = async (id, words, command) => {
   await writeFile(wish, command);
   if (!(await chat(id).isVisible())) await tabRows(work.pane, 'agent-session').nth(id === first ? 0 : 1).getByRole('button').first().click();
   await chat(id).locator('[data-chat-input]').fill(words);
   await chat(id).locator('[data-chat-input]').press('Enter');
   done += 1;
};
const answered = async () => (await until('the command came back', async () => ((await ran()).length >= done ? ran() : undefined))).at(-1);
const shots = async (name) => {
   if (!process.env.FLOWIE_SHOTS) return;
   for (const [scheme, lang] of [['light', 'vi'], ['dark', 'vi'], ['light', 'en']]) {
      await work.theme(scheme, lang);
      await work.pane.waitForTimeout(500);
      await work.shot(`flow-ask-${name}-${scheme}-${lang}`);
   }
   await work.theme('light');
};

before(async () => {
   bin = await mkdtemp(join(tmpdir(), 'flowie-flow-ask-'));
   [hold, log, wish] = ['hold', 'claude.log', 'wish'].map((name) => join(bin, name));
   await writeFile(hold, '');
   work = await openWorkspaceApp({
      tabs: [first, second].map((chatId, at) => ({ contentType: 'agent-session', chatId, launchAgent: 'claude', label: `Chat ${at + 1}` })),
      env: { ...(await claudeOnPath(bin)), FAKE_FLOW_HOLD: hold, FAKE_FLOW_LOG: join(bin, 'lead.log'), FAKE_FLOW_ASK: wish, FAKE_CLAUDE_LOG: log, FLOWIE_FLOW_TICK_MS: '1000' },
      settings: { defaultAgent: 'claude', agents: { each: { codex: { off: true }, antigravity: { off: true }, opencode: { off: true } } }, usage: { claude: false, codex: false, antigravity: false, show: 'used' } },
      make: async (repository, git) => {
         await writeFile(join(repository, 'readme.md'), '# Read me\n');
         git('add', '-A');
         git('commit', '-q', '-m', 'first');
      },
   });
   work.pane.setDefaultTimeout(20_000);
});
after(async () => {
   await rm(hold, { force: true }).catch(() => {});
   await work?.end();
   await rm(bin, { recursive: true, force: true });
});

test('what an agent asks for by itself begins nothing: the person sees which task, which flow and where, and says no', async () => {
   await write(first, 'tóm tắt giúp tôi quy trình của dự án', 'flowie run start --task KV-999');
   const card = chat(first).locator('[data-approval]');
   await card.getByText('KV-999', { exact: true }).waitFor();
   await card.getByText('could not read the title').waitFor();
   assert.deepEqual([await card.locator('dt').allInnerTexts(), (await card.locator('dd').allInnerTexts())[0]], [['Task', 'Flow', 'Where'], 'KV-999']);
   assert.ok((await card.locator('dd').allInnerTexts()).every((value) => value.trim()));
   await shots('card');
   assert.deepEqual(await runs(), []);
   await card.getByRole('button', { name: 'Do not run' }).click();
   const { failed, content } = await answered();
   assert.ok(failed && /The user does not want this run/.test(content), content);
   assert.deepEqual(await runs(), []);
});

test('written plainly, the run begins at once and this chat leads it', async () => {
   await write(first, 'chạy quy trình cho việc sửa lỗi làm tròn thuế', 'flowie run start --task "sửa lỗi làm tròn thuế"');
   const { failed, content } = await answered();
   assert.ok(!failed && /this chat leads it/.test(content), content);
   const [run, ...others] = await runs();
   assert.deepEqual([run.lead, run.task, others], [first, { title: 'sửa lỗi làm tròn thuế' }, []]);
   assert.equal(await chat(first).locator('[data-approval]').count(), 0);
   // The agent hears how to lead with its next turn. VI: Agent được dặn cách dẫn ở lượt kế tiếp.
   await until('the lead starts its first step', async () => (await runs())[0].steps.some(({ kind, state }) => kind !== 'in' && state === 'run'), 60_000);
   // Flowie's own words to the agent are not shown. VI: Lời Flowie dặn agent không hiện ra.
   assert.equal(await chat(first).getByText('From Flowie:').count(), 0);
   // The PM's room opens by itself, on this task and with its Stop. VI: Phòng PM tự mở, đúng task này và có nút Dừng.
   await side().getByText('sửa lỗi làm tròn thuế').first().waitFor();
   await side().getByRole('button', { name: 'Stop', exact: true }).waitFor();
   await shots('room');
});

test('a second task waits in the queue of the desk, and the agent is told so', async () => {
   // One at a time, as the person sets it. VI: Mỗi lúc một task, như người dùng đặt.
   await callDaemon(work.profile, work.app, 'flow.most', (await runs())[0].desk, 1);
   await write(second, 'chạy quy trình cho việc sắp xếp đơn hàng', 'flowie run start --task "sắp xếp đơn hàng"');
   const { failed, content } = await answered();
   assert.ok(!failed && /waits in the queue of this desk, with 0 before it/.test(content), content);
   assert.equal((await runs()).length, 1);
   const [{ queue }] = await callDaemon(work.profile, work.app, 'flow.rooms');
   assert.deepEqual(queue.map(({ task }) => task.title), ['sắp xếp đơn hàng']);
   // Beside two chats the room is narrow and the task lies over it; the one that waits is among the jobs. VI: Cạnh hai chat thì phòng hẹp và task nằm đè lên; việc đang chờ có trong dải việc.
   await until('the room without the task over it', async () => {
      if (await side().count()) await side().getByRole('button', { name: 'Close', exact: true }).click();
      return !(await side().count());
   });
   await job('sắp xếp đơn hàng').waitFor();
   assert.equal(await job('sắp xếp đơn hàng').getAttribute('data-state'), 'queue');
   await shots('queue');
   // A stop in the room holds the queue, and only the person lets it go on. VI: Dừng trong phòng thì hàng chờ bị giữ, và chỉ người dùng cho nó đi tiếp.
   await job('sửa lỗi làm tròn thuế').getByRole('button').first().click();
   await side().getByRole('button', { name: 'Stop', exact: true }).click();
   await work.pane.getByRole('alertdialog').getByRole('button', { name: 'Give up' }).click();
   await until('it is stopped', async () => (await runs()).some(({ lead, endedAt }) => lead === first && endedAt));
   await side().getByRole('button', { name: 'Close', exact: true }).click();
   await room().locator('[data-queue-held="stopped"]').first().getByRole('button', { name: 'Run the next one' }).click();
   await until('the second chat leads its own', async () => (await runs()).some(({ lead, endedAt }) => lead === second && !endedAt), 60_000);
   await callDaemon(work.profile, work.app, 'flow.stop', (await runs()).find(({ lead }) => lead === second).id);
});
