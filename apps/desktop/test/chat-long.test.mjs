// A long chat (DTD-2043): turns out of view are not drawn, which must not show. It opens at its end and stays there while
// an answer comes in, Find reaches every turn, all of it can be copied, and a box opened in an old turn is seen whole.
// VI: Chat dài (DTD-2043): lượt ngoài khung nhìn không được vẽ, và điều đó không được lộ ra. Chat mở ở cuối và ở yên đó khi câu trả
// VI: lời đang về, Tìm tới được mọi lượt, chép được toàn bộ, và hộp mở ở một lượt cũ được thấy trọn vẹn.
import assert from 'node:assert/strict';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { after, before, test } from 'node:test';
import { pressTile, until } from './wait.mjs';
import { openWorkspaceApp } from './workspace-app.mjs';

const chatId = '20000000-0000-4000-8000-000000000009';
const TURNS = 200;
let work, chat, box;

before(async () => {
   work = await openWorkspaceApp({
      make: (repository, git) => {
         writeFileSync(join(repository, 'a.txt'), 'x\n');
         git('add', '.');
         git('commit', '-qm', 'one');
      },
      tabs: [{ contentType: 'agent-session', chatId, launchAgent: 'claude', label: 'Chat' }, { contentType: 'git', label: 'Git' }],
      seed: (profile, worktreeId) => {
         mkdirSync(join(profile, 'ai-chats'), { recursive: true });
         const records = Array.from({ length: TURNS }, (_, n) => [
            { kind: 'user', id: `u${n}`, text: `Question ${n}`, at: n + 1 },
            // Turns of very different heights. VI: Các lượt cao thấp rất khác nhau.
            { kind: 'text', id: `a${n}`, text: `${'A line of the answer.\n\n'.repeat(1 + ((n * 7) % 23))}End of turn ${n}.`, done: true },
            { kind: 'turn', id: `e${n}`, ms: 4200, isError: false, at: n + 1, use: { input: 1200, cacheRead: 3400, cacheWrite: 10, output: 560 }, costUsd: 0.02 },
         ]).flat();
         writeFileSync(join(profile, 'ai-chats', `${chatId}.json`), JSON.stringify({ chatId, worktreeId, agent: 'claude', permissionMode: 'default', started: false, records }));
      },
   });
   chat = work.pane.locator(`[data-chat="${chatId}"]`);
   box = chat.locator('[data-find]');
   await chat.getByText(`End of turn ${TURNS - 1}.`).waitFor();
});
after(() => work?.end());

const fromEnd = () => box.evaluate((one) => Math.round(one.scrollHeight - one.scrollTop - one.clientHeight));
const send = (channel, ...values) =>
   work.app.evaluate(({ webContents }, { channel, values }) => webContents.getAllWebContents().find((one) => one.getURL().endsWith('ai.html')).send(channel, ...values), { channel, values });

test('it opens at its end and follows an answer', async () => {
   await until('the end', async () => (await fromEnd()) < 2);
   for (let step = 1; step <= 20; step += 1) await send('ai:chat:record', chatId, { kind: 'text', id: 'live', text: 'More of the answer.\n\n'.repeat(step), done: false });
   await until('the new words', async () => (await chat.getByText('More of the answer.').count()) === 20);
   await until('still at the end', async () => (await fromEnd()) < 2);
});

test('a chat out of sight is not laid out, and comes back at its newest words', async () => {
   const git = work.pane.locator('[data-tile="tab-1"]:visible');
   await pressTile(git, 'Zoom tile');
   await until('the chat out of sight', () => box.evaluate((one) => !one.clientWidth));
   await send('ai:chat:record', chatId, { kind: 'text', id: 'live', text: 'Said out of sight.\n\n'.repeat(30), done: false });
   await until('the words', async () => (await chat.getByText('Said out of sight.').count()) === 30);
   assert.equal(await box.evaluate((one) => one.scrollHeight), 0);
   await pressTile(git, 'Leave zoom');
   await until('the end', () => box.evaluate((one) => one.clientHeight > 0 && one.scrollHeight - one.scrollTop - one.clientHeight < 2));
});

// Such a rule has the browser match every element again at each change anywhere: one took a whole core with two long chats open (DTD-2303).
// VI: Quy tắc như vậy khiến trình duyệt xét lại mọi phần tử ở mỗi thay đổi bất kỳ đâu: một quy tắc từng tốn cả một nhân CPU khi mở hai chat dài (DTD-2303).
test('no style rule has :has() reach every element under it', async () => {
   const [seen, wide] = await work.pane.evaluate(() => {
      const found = [];
      const walk = ({ cssRules }) => { for (const rule of cssRules) { if (rule.selectorText?.includes(':has(')) found.push(rule.selectorText); if (rule.cssRules?.length) walk(rule); } };
      for (const sheet of document.styleSheets) walk(sheet);
      return [found.length, found.filter((one) => /:has\(.*\s\*\)*$/.test(one))];
   });
   assert.ok(seen > 5, `only ${seen} rules with :has() were read`);
   assert.deepEqual(wide, []);
});

test('scrolling up to the first turn holds the place, and an answer coming in does not move it', async () => {
   await box.hover();
   await until('the top', async () => {
      await work.pane.mouse.wheel(0, -4000);
      return box.evaluate((one) => one.scrollTop === 0);
   });
   assert.ok(await chat.getByText('Question 0', { exact: true }).isVisible());
   await send('ai:chat:record', chatId, { kind: 'text', id: 'live', text: 'Even more.\n\n'.repeat(40), done: false });
   await until('the last words', async () => (await chat.getByText('Even more.').count()) === 40);
   assert.equal(await box.evaluate((one) => one.scrollTop), 0);
});

test('a box opened in an old turn is seen whole', async () => {
   const use = chat.locator('[data-turn-use]').first();
   await use.getByRole('button').first().click();
   const seen = await use.locator('dl').first().evaluate((one) => {
      const { left, top, width, height } = one.getBoundingClientRect();
      return [[2, 2], [width - 2, height - 2]].every(([x, y]) => one.contains(document.elementFromPoint(left + x, top + y)));
   });
   await work.shot('old-turn-use');
   assert.ok(seen);
   await work.pane.keyboard.press('Escape');
});

test('Find and copying reach the turns that are not drawn', async () => {
   assert.ok(await box.evaluate((one) => {
      getSelection().selectAllChildren(one);
      const text = getSelection().toString();
      getSelection().removeAllRanges();
      return ['Question 0', 'End of turn 100.', 'End of turn 199.'].every((words) => text.includes(words));
   }));
   await box.click({ position: { x: 5, y: 5 } });
   await work.pane.keyboard.press(process.platform === 'darwin' ? 'Meta+f' : 'Control+f');
   await work.pane.keyboard.type('End of turn 120.');
   await until('turn 120 in view', () =>
      chat.getByText('End of turn 120.').evaluate((one) => {
         const { top, bottom } = one.getBoundingClientRect();
         return top > 0 && bottom < innerHeight;
      })
   );
});

test('the running turn counts its seconds', async () => {
   const turnStartedAt = Date.now();
   const running = () =>
      send('ai:chat:state', chatId, {
         chatId, agent: 'claude', worktreeId: work.worktreeId, status: 'working', turnStartedAt, model: '', permissionMode: 'default',
         effort: 'medium', models: [], others: [], canFork: false, commands: [], queued: [],
      });
   const clock = chat.locator('[data-working-for]');
   // The chat's own idle state can come in late and take the clock away: the running one is then sent again.
   // VI: Trạng thái rảnh thật của chat có thể tới trễ và làm mất đồng hồ: khi đó gửi lại trạng thái đang chạy.
   const read = () =>
      until('the clock', async () => {
         if (await clock.count()) return clock.textContent();
         await running();
      });
   const first = await read();
   await until('it counts', async () => (await read()) !== first);
});
