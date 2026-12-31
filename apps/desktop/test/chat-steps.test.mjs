// A turn that runs for hours (DTD-2361): steps far from view leave the page, which must not show. The place, the words, Find, copying,
// an open step and a screen reader all have every step, and the page does not grow with the turn.
// VI: Lượt chạy hàng giờ (DTD-2361): bước ở xa khung nhìn rời khỏi trang, và điều đó không được lộ ra. Vị trí, chữ, Tìm, sao chép, bước đang
// VI: mở và trình đọc màn hình đều có đủ mọi bước, còn trang không dài thêm theo lượt.
import assert from 'node:assert/strict';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { after, before, test } from 'node:test';
import { pressTile, until } from './wait.mjs';
import { openWorkspaceApp } from './workspace-app.mjs';

const chatId = '20000000-0000-4000-8000-000000000061';
const STEPS = 300;
// Seven parts of 40: the last two, those near view, and the one with the person's words. VI: Bảy cụm 40: hai cụm cuối, các cụm gần khung nhìn, và cụm có lời người dùng.
const MOST = 280;
// Every 25th thing is what the agent says, and one is what the person said meanwhile. VI: Cứ thứ 25 là lời của agent, và có một lời người dùng nói giữa chừng.
const record = (n) =>
   n === 130 ? { kind: 'user', id: 'meanwhile', text: 'Said meanwhile', joined: true, at: n }
   : n % 25 === 24 ? { kind: 'text', id: `t${n}`, text: `Words ${n}.\n\nMore words.`, done: true }
   : { kind: 'tool', id: `s${n}`, name: 'Read', input: { file_path: `src/step-${n}-.ts` }, result: `result of ${n}`, done: true };
let work, chat, box;

const reader = (on) => work.app.evaluate(({ app }, on) => app.setAccessibilitySupportEnabled(on), on);
const cards = () => chat.locator('[data-tool-card]').count();
const step = (n) => chat.locator('[data-tool-card]').filter({ hasText: `step-${n}-` });
const fromEnd = () => box.evaluate((one) => Math.round(one.scrollHeight - one.scrollTop - one.clientHeight));
const high = () => box.evaluate((one) => one.scrollHeight);
const send = (channel, ...values) =>
   work.app.evaluate(({ webContents }, { channel, values }) => webContents.getAllWebContents().find((one) => one.getURL().endsWith('ai.html')).send(channel, ...values), { channel, values });
const inView = (one) =>
   one.evaluate((element) => {
      const { top, bottom } = element.getBoundingClientRect();
      const view = element.closest('[data-find]').getBoundingClientRect();
      return top >= view.top - 1 && bottom <= view.bottom + 1;
   }).catch(() => false);
// Turns the wheel as soon as the turn before it has moved the chat, or brought it to its end. The time to wait is for one turn, not for the
// whole way, whose length is for the machine to set.
// VI: Lăn tiếp ngay khi lần lăn trước đã làm chat di chuyển, hoặc đưa nó tới đầu hay cuối. Thời gian chờ tính cho một lần lăn, không cho cả
// VI: đoạn đường, vì đi hết bao lâu là tuỳ máy.
const wheelTo = async (what, there, by) => {
   await box.hover();
   while (!(await there())) {
      const from = await box.evaluate((one) => one.scrollTop);
      await work.pane.mouse.wheel(0, by);
      await until(`${what}, from ${from} px`, () => box.evaluate((one, [from, by]) => {
         const left = by < 0 ? one.scrollTop : one.scrollHeight - one.scrollTop - one.clientHeight;
         return left < 2 || Math.abs(one.scrollTop - from) > Math.abs(by) * 0.9;
      }, [from, by]), undefined, 10);
   }
};
const atTop = () => box.evaluate((one) => one.scrollTop === 0);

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
         const records = [{ kind: 'user', id: 'u', text: 'A long job', at: 1 }, ...Array.from({ length: STEPS }, (_none, n) => record(n))];
         writeFileSync(join(profile, 'ai-chats', `${chatId}.json`), JSON.stringify({ chatId, worktreeId, agent: 'claude', permissionMode: 'default', started: false, records }));
      },
   });
   chat = work.pane.locator(`[data-chat="${chatId}"]`);
   box = chat.locator('[data-find]');
   // The machine may have something that reads windows. VI: Máy chạy test có thể có chương trình đọc cửa sổ.
   await reader(false);
   await step(STEPS - 2).waitFor();
});
after(() => work?.end());

test('the page holds the steps near view, and no more of them as the turn goes on', async () => {
   await until('few cards', async () => (await cards()) < MOST);
   await until('the end', async () => (await fromEnd()) < 2);
   for (let n = STEPS; n < STEPS + 300; n++) await send('ai:chat:record', chatId, record(n));
   await step(STEPS + 298).waitFor();
   await until('still few cards', async () => (await cards()) < MOST);
   await until('still at the end', async () => (await fromEnd()) < 2);
   console.log(`steps on the page: ${await cards()} of ${STEPS + 300}`);
   assert.equal(await chat.locator('[data-said="meanwhile"]').count(), 1);
});

test('a chat that comes back from the shelf, and grows on its way, is as long as before', async () => {
   const before = await high();
   await pressTile(work.pane.locator('[data-tile]').filter({ has: chat }), /^Put on the shelf/);
   await chat.waitFor({ state: 'hidden' });
   await work.pane.locator('[data-shelf]:visible [data-shelved]').getByRole('button').first().click();
   await step(STEPS + 298).waitFor();
   await until('few cards', async () => (await cards()) < MOST);
   await until('it stands still', () => work.pane.evaluate(() => !document.getAnimations().some(({ playState }) => playState === 'running')));
   assert.ok(Math.abs((await high()) - before) < 2, `the chat went from ${before} to ${await high()} px`);
});

test('scrolling to the first step shows every one of them in order, and the place does not jump', async () => {
   const before = await high();
   const seen = new Set();
   // Less than what is in view each time, so no step can be passed unseen. VI: Mỗi lần cuộn ít hơn phần đang thấy, nên không bước nào trôi qua mà không được thấy.
   const turn = await box.evaluate((one) => one.clientHeight * 0.75);
   await wheelTo('the top', async () => {
      const now = await box.evaluate(async (one) => {
         // The turn of the wheel before ends first. VI: Chờ lần cuộn trước dừng hẳn.
         for (let was; was !== one.scrollTop; ) {
            was = one.scrollTop;
            await new Promise(requestAnimationFrame);
         }
         const view = one.getBoundingClientRect();
         return [...one.querySelectorAll('[data-tool-card]')].filter((card) => { const { top, bottom } = card.getBoundingClientRect(); return bottom > view.top && top < view.bottom; }).map((card) => Number(/step-(\d+)-/.exec(card.textContent)[1]));
      });
      assert.deepEqual(now, now.toSorted((a, b) => a - b));
      for (const n of now) seen.add(n);
      return atTop();
   }, -turn);
   for (let n = 0; n < STEPS + 300; n++) if (n % 25 !== 24 && n !== 130) assert.ok(seen.has(n), `step ${n} was passed without being seen`);
   assert.ok(Math.abs((await high()) - before) < 4, `the chat went from ${before} to ${await high()} px`);
   assert.ok(await cards() < MOST);
   // Only what came at the end while it was watched has slid in. VI: Chỉ thứ tới ở cuối trong lúc đang xem mới trượt vào.
   assert.equal(await step(310).count(), 0);
   assert.equal(await step(45).evaluate((one) => one.matches('.chat-card-in')), false);
});

test('an answer coming in does not move a person who reads above, and an open step stays open', async () => {
   await step(3).getByRole('button').click();
   await chat.getByText('result of 3', { exact: true }).waitFor();
   const place = await box.evaluate((one) => (one.scrollTop = 40));
   await send('ai:chat:record', chatId, record(STEPS + 300));
   await until('the new step is known', async () => (await high()) > 0);
   assert.equal(await box.evaluate((one) => one.scrollTop), place);
   await wheelTo('the end', async () => (await fromEnd()) < 2, 4000);
   await step(60).waitFor({ state: 'detached' });
   assert.equal(await step(3).getByRole('button').first().getAttribute('aria-expanded'), 'true');
});

test('copying has every step, and Find goes to one that had left the page', async () => {
   assert.equal(await step(300).count(), 0);
   await box.evaluate((one) => getSelection().selectAllChildren(one));
   await step(300).waitFor({ state: 'attached' });
   const text = await work.pane.evaluate(() => getSelection().toString());
   // The one line of a step is a button, whose words are never copied. VI: Dòng của một bước là nút bấm, chữ của nó không bao giờ được chép.
   for (const n of [24, 224, 324, 574]) assert.ok(text.includes(`Words ${n}.`), `words ${n} are not in what is copied`);
   await work.pane.evaluate(() => getSelection().removeAllRanges());
   await wheelTo('the top', atTop, -4000);
   await step(400).waitFor({ state: 'detached' });
   await box.click({ position: { x: 5, y: 5 } });
   await work.pane.keyboard.press(process.platform === 'darwin' ? 'Meta+f' : 'Control+f');
   await work.pane.keyboard.type('step-400-');
   await until('step 400 in view', () => inView(step(400)));
   await work.pane.keyboard.press('Escape');
   await until('few cards again', async () => (await cards()) < MOST);
   assert.ok(await inView(step(400)));
});

test('with a screen reader every step is on the page', async () => {
   await reader(true);
   await until('all steps', async () => (await cards()) === Array.from({ length: STEPS + 301 }, (_none, n) => n).filter((n) => n % 25 !== 24 && n !== 130).length);
   await reader(false);
   await until('few cards', async () => (await cards()) < MOST);
});

test('the turn folds as before when the next one begins', async () => {
   await send('ai:chat:record', chatId, { kind: 'turn', id: 'over', ms: 4200, isError: false, at: 2 });
   await send('ai:chat:record', chatId, { kind: 'user', id: 'next', text: 'And now?', at: 3 });
   await until('it folds', async () => (await chat.locator('[data-part]').count()) === 0 && (await cards()) === 0);
   assert.ok(await chat.getByText(/^(Worked for|Interrupted after|Failed after)/).first().isVisible());
});
