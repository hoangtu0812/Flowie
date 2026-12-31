// A turn longer than what the window keeps of a chat (DTD-2390): the oldest steps go, and the person who reads above does not see it.
// VI: Lượt dài hơn phần cửa sổ giữ của một chat (DTD-2390): các bước cũ nhất bị bỏ, và người đang đọc ở trên không thấy gì đổi.
import assert from 'node:assert/strict';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { after, before, test } from 'node:test';
import { until } from './wait.mjs';
import { openWorkspaceApp } from './workspace-app.mjs';

const chatId = '20000000-0000-4000-8000-000000000062';
const THERE = 2990;
// What the person said meanwhile is among the steps that go, and with it the marks beside the scrollbar would have gone too.
// VI: Lời người dùng nói giữa chừng nằm trong các bước bị bỏ, và các vạch cạnh thanh cuộn suýt mất theo nó.
const record = (n) =>
   n === 130 ? { kind: 'user', id: 'meanwhile', text: 'Said meanwhile', joined: true, at: n }
   : { kind: 'tool', id: `s${n}`, name: 'Read', input: { file_path: `src/step-${n}-.ts` }, result: `result of ${n}`, done: true };
let work, chat, box;

const step = (n) => chat.locator('[data-tool-card]').filter({ hasText: `step-${n}-` });
// The window draws once for each, so it is waited for before more are sent. VI: Cửa sổ vẽ lại một lần cho mỗi mục, nên phải chờ nó rồi mới gửi tiếp.
const send = async (from, to) => {
   for (let at = from; at < to; at += 40) {
      const records = Array.from({ length: Math.min(40, to - at) }, (_none, n) => record(at + n));
      await work.app.evaluate(({ webContents }, { chatId, records }) => {
         const pane = webContents.getAllWebContents().find((one) => one.getURL().endsWith('ai.html'));
         for (const one of records) pane.send('ai:chat:record', chatId, one);
      }, { chatId, records });
      await step(at + records.length - 1).waitFor({ state: 'attached' });
   }
};

before(async () => {
   work = await openWorkspaceApp({
      make: (repository, git) => {
         writeFileSync(join(repository, 'a.txt'), 'x\n');
         git('add', '.');
         git('commit', '-qm', 'one');
      },
      tabs: [{ contentType: 'agent-session', chatId, launchAgent: 'claude', label: 'Chat' }],
      seed: (profile, worktreeId) => {
         mkdirSync(join(profile, 'ai-chats'), { recursive: true });
         const records = [{ kind: 'user', id: 'u', text: 'A long job', at: 1 }, ...Array.from({ length: THERE }, (_none, n) => record(n))];
         writeFileSync(join(profile, 'ai-chats', `${chatId}.json`), JSON.stringify({ chatId, worktreeId, agent: 'claude', permissionMode: 'default', started: false, records }));
      },
   });
   chat = work.pane.locator(`[data-chat="${chatId}"]`);
   box = chat.locator('[data-find]');
   await step(THERE - 1).waitFor();
});
after(() => work?.end());

test('the oldest steps go without moving a person who reads above, and an open step stays open', async () => {
   // One short of what the window keeps, the first message counted. VI: Kém một mục so với số cửa sổ giữ, tính cả tin đầu tiên.
   await send(THERE, 3299);
   await box.hover();
   await until('the middle', async () => {
      if (await box.evaluate((one) => one.scrollTop < one.scrollHeight * 0.6)) return true;
      await work.pane.mouse.wheel(0, -3000);
      return false;
   });
   const read = await until('a step in the middle', () => box.evaluate((one) => {
      const { top, height } = one.getBoundingClientRect();
      const card = [...one.querySelectorAll('[data-tool-card]')].find((card) => card.getBoundingClientRect().top > top + height / 3);
      return card && Number(/step-(\d+)-/.exec(card.textContent)[1]);
   }));
   await step(read).getByRole('button').first().click();
   await chat.getByText(`result of ${read}`, { exact: true }).waitFor();
   const top = () => step(read).evaluate((one) => one.getBoundingClientRect().top);
   const high = () => box.evaluate((one) => one.scrollHeight);
   await until('it stands still', async () => {
      const was = await top();
      await work.pane.waitForTimeout(300);
      return (await top()) === was;
   });
   const [place, before] = [await top(), await high()];
   await work.app.evaluate(({ webContents }, { chatId, records }) => {
      const pane = webContents.getAllWebContents().find((one) => one.getURL().endsWith('ai.html'));
      for (const one of records) pane.send('ai:chat:record', chatId, one);
   }, { chatId, records: [3299, 3300, 3301].map(record) });
   await until('the oldest went', async () => (await high()) < before - 5000);
   assert.ok(Math.abs((await top()) - place) < 4, `step ${read} went from ${place} to ${await top()} px`);
   assert.equal(await step(read).getByRole('button').first().getAttribute('aria-expanded'), 'true');
   assert.equal(await chat.getByText('A long job', { exact: true }).count(), 1);
   await box.evaluate((one) => (one.scrollTop = 0));
   await until('the first step kept', async () => (await step(303).count()) === 1);
   assert.equal(await step(100).count(), 0);
});
