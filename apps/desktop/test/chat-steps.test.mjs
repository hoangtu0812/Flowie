// A turn that runs for hours (DTD-2361): steps far from view leave the page, which must not show. The place, the words, Find, copying,
// an open step and a screen reader all have every step, and the page does not grow with the turn.
// VI: Lượt chạy hàng giờ (DTD-2361): bước ở xa khung nhìn rời khỏi trang, và điều đó không được lộ ra. Vị trí, chữ, Tìm, sao chép, bước đang
// VI: mở và trình đọc màn hình đều có đủ mọi bước, còn trang không dài thêm theo lượt.
import assert from 'node:assert/strict';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { after, before, test } from 'node:test';
import { until } from './wait.mjs';
import { openWorkspaceApp } from './workspace-app.mjs';

const chatId = '20000000-0000-4000-8000-000000000061';
const STEPS = 600;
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
const wheelTo = async (what, there, by) => {
   await box.hover();
   await until(what, async () => {
      if (await there()) return true;
      await work.pane.mouse.wheel(0, by);
      return false;
   });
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

test('scrolling to the first step shows every one of them in order, and the place does not jump', async () => {
   const before = await high();
   const seen = new Set();
   await wheelTo('the top', async () => {
      const now = await box.evaluate((one) => {
         const view = one.getBoundingClientRect();
         return [...one.querySelectorAll('[data-tool-card]')].filter((card) => { const { top, bottom } = card.getBoundingClientRect(); return bottom > view.top && top < view.bottom; }).map((card) => Number(/step-(\d+)-/.exec(card.textContent)[1]));
      });
      assert.deepEqual(now, now.toSorted((a, b) => a - b));
      for (const n of now) seen.add(n);
      return atTop();
   }, -300);
   for (let n = 0; n < STEPS + 300; n++) if (n % 25 !== 24 && n !== 130) assert.ok(seen.has(n), `step ${n} was passed without being seen`);
   assert.ok(Math.abs((await high()) - before) < 4, `the chat went from ${before} to ${await high()} px`);
   assert.ok(await cards() < MOST);
   // Only what came at the end while it was watched has slid in. VI: Chỉ thứ tới ở cuối trong lúc đang xem mới trượt vào.
   assert.equal(await step(610).count(), 0);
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
   for (const n of [24, 324, 549, 874]) assert.ok(text.includes(`Words ${n}.`), `words ${n} are not in what is copied`);
   await work.pane.evaluate(() => getSelection().removeAllRanges());
   await wheelTo('the top', atTop, -4000);
   await step(700).waitFor({ state: 'detached' });
   await box.click({ position: { x: 5, y: 5 } });
   await work.pane.keyboard.press(process.platform === 'darwin' ? 'Meta+f' : 'Control+f');
   await work.pane.keyboard.type('step-700-');
   await until('step 700 in view', () => inView(step(700)));
   await work.pane.keyboard.press('Escape');
   await until('few cards again', async () => (await cards()) < MOST);
   assert.ok(await inView(step(700)));
});

test('with a screen reader every step is on the page', async () => {
   await reader(true);
   await until('all steps', async () => (await cards()) === Array.from({ length: STEPS + 301 }, (_none, n) => n).filter((n) => n % 25 !== 24 && n !== 130).length);
   await reader(false);
   await until('few cards', async () => (await cards()) < MOST);
});

test('the oldest steps of a very long turn go without moving a person who reads above, and an open step stays open (DTD-2390)', async () => {
   const more = (from, to) => work.app.evaluate(({ webContents }, { chatId, records }) => {
      const pane = webContents.getAllWebContents().find((one) => one.getURL().endsWith('ai.html'));
      for (const one of records) pane.send('ai:chat:record', chatId, one);
   }, { chatId, records: Array.from({ length: to - from }, (_none, at) => record(from + at)) });
   // One short of what the window keeps, the first message counted. VI: Kém một mục so với số cửa sổ giữ, tính cả tin đầu tiên.
   await more(STEPS + 301, 3299);
   await wheelTo('the end', async () => (await fromEnd()) < 2, 4000);
   await step(3297).waitFor();
   await wheelTo('the middle', () => box.evaluate((one) => one.scrollTop < one.scrollHeight * 0.6), -3000);
   const middle = () => box.evaluate((one) => {
      const { top, height } = one.getBoundingClientRect();
      const card = [...one.querySelectorAll('[data-tool-card]')].find((card) => card.getBoundingClientRect().top > top + height / 3);
      return card && Number(/step-(\d+)-/.exec(card.textContent)[1]);
   });
   const read = await until('a step in the middle', middle);
   await step(read).getByRole('button').first().click();
   await chat.getByText(`result of ${read}`, { exact: true }).waitFor();
   const top = () => step(read).evaluate((one) => one.getBoundingClientRect().top);
   await work.pane.waitForTimeout(500);
   const [place, before] = [await top(), await high()];
   await more(3299, 3305);
   await until('the oldest went', async () => (await high()) < before - 5000);
   assert.ok(Math.abs((await top()) - place) < 4, `step ${read} went from ${place} to ${await top()} px`);
   assert.equal(await step(read).getByRole('button').first().getAttribute('aria-expanded'), 'true');
   assert.equal(await chat.getByText('A long job', { exact: true }).count(), 1);
   await box.evaluate((one) => (one.scrollTop = 0));
   await until('the first step kept', async () => (await step(303).count()) === 1);
   assert.equal(await step(100).count(), 0);
});

test('the turn folds as before when the next one begins', async () => {
   await send('ai:chat:record', chatId, { kind: 'turn', id: 'over', ms: 4200, isError: false, at: 2 });
   await send('ai:chat:record', chatId, { kind: 'user', id: 'next', text: 'And now?', at: 3 });
   await until('it folds', async () => (await chat.locator('[data-part]').count()) === 0 && (await cards()) === 0);
   assert.ok(await chat.getByText(/^(Worked for|Interrupted after|Failed after)/).first().isVisible());
});
