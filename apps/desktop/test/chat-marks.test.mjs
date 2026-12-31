// The marks on a chat's scrollbar (DTD-2268), in the real app with a chat of 200 messages: where they stand against where the
// messages are, also for turns never seen, going to a message by mouse and by keys, and scrolling.
// VI: Các vạch trên thanh cuộn của chat (DTD-2268), trong app thật với cuộc 200 tin: vạch đứng đâu so với chỗ của tin, kể cả lượt chưa
// VI: từng xem, tới một tin bằng chuột và bằng phím, và việc cuộn.
import assert from 'node:assert/strict';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { after, before, test } from 'node:test';
import { showTab, until } from './wait.mjs';
import { openWorkspaceApp } from './workspace-app.mjs';

const LONG = '20000000-0000-4000-8000-000000000011';
const FEW = '20000000-0000-4000-8000-000000000012';
const ONE = '20000000-0000-4000-8000-000000000013';
const MANY = '20000000-0000-4000-8000-000000000014';
const TURNS = 200;
const turn = (n, lines, joined) => [
   { kind: 'user', id: `u${n}`, text: `Question ${n + 1}`, at: 1_790_000_000_000 + n * 60_000 },
   { kind: 'thinking', id: `t${n}`, text: 'A thought.\n\n'.repeat(12), done: true, startedAt: 1, endedAt: 2001 },
   ...(joined ? [{ kind: 'user', id: `j${n}`, text: `And also ${n + 1}`, at: 1_790_000_000_000 + n * 60_000 + 9, joined: true }] : []),
   { kind: 'text', id: `a${n}`, text: `${'A line of the answer.\n\n'.repeat(lines)}End of turn ${n + 1}.`, done: true },
   { kind: 'turn', id: `e${n}`, ms: 4200, isError: false, at: 1_790_000_000_000 + n * 60_000 + 99, use: { input: 1200, cacheRead: 3400, cacheWrite: 10, output: 560 }, costUsd: 0.02 },
];
let work, pane;
const chat = (id) => pane.locator(`[data-chat="${id}"]`);
const box = (id) => chat(id).locator('[data-find]');
const rail = (id) => chat(id).locator('[data-sent-marks]');
const tip = () => pane.locator('[data-sent-tip]:not(.leaving *)');
const send = (channel, ...values) =>
   work.app.evaluate(({ webContents }, { channel, values }) => webContents.getAllWebContents().find((one) => one.getURL().endsWith('ai.html')).send(channel, ...values), { channel, values });
const drawn = (id) => rail(id).locator('i').evaluateAll((all) => all.map((one) => Math.round(new DOMMatrix(one.style.transform).f * 10) / 10));
// Where the marks belong, with every turn drawn at once. VI: Các vạch phải ở đâu, khi mọi lượt được vẽ cùng lúc.
const wanted = (id) =>
   box(id).evaluate((view) => {
      const turns = [...view.querySelectorAll('[data-turn]')];
      const before = view.scrollTop;
      for (const one of turns) one.style.contentVisibility = 'visible';
      const high = view.parentElement.querySelector('[data-sent-marks]').clientHeight;
      const top = view.getBoundingClientRect().top - view.scrollTop;
      const at = [...view.querySelectorAll('[data-said]')].map((one) => ((one.getBoundingClientRect().top + one.offsetHeight / 2 - top) / view.scrollHeight) * high);
      for (const one of turns) one.style.contentVisibility = '';
      view.scrollTop = before;
      return at.reduce((marks, y) => (marks.length && y - marks.at(-1) < 4 ? marks : [...marks, y]), []).map((y) => y - 1);
   });
const right = async (id, what) => {
   const [marks, truth] = [await drawn(id), await wanted(id)];
   assert.equal(marks.length, truth.length, `${what}: as many marks`);
   const most = Math.max(...marks.map((y, index) => Math.abs(y - truth[index])));
   assert.ok(most < 1.5, `${what}: a mark is ${most.toFixed(1)} px off`);
};
const steady = async (id) => {
   let last = '';
   await until('the marks stand still', async () => {
      const now = JSON.stringify(await drawn(id));
      const same = now.length > 2 && now === last;
      last = now;
      return same;
   }, 30_000, 250);
};
// How far below the top of the view a message is. VI: Một tin nằm dưới mép trên của vùng nhìn bao xa.
const below = (id, message) => box(id).evaluate((view, message) => view.querySelector(`[data-said="${message}"]`).getBoundingClientRect().top - view.getBoundingClientRect().top, message);
const landed = (id, message) => until(`message ${message} at the top`, async () => Math.abs((await below(id, message)) - 16) < 2);

before(async () => {
   work = await openWorkspaceApp({
      make: (repository, git) => {
         writeFileSync(join(repository, 'a.txt'), 'x\n');
         git('add', '.');
         git('commit', '-qm', 'one');
      },
      tabs: [LONG, FEW, ONE, MANY].map((chatId, index) => ({ contentType: 'agent-session', chatId, launchAgent: ['claude', 'codex', 'claude', 'claude'][index], label: ['Long', 'Few', 'One', 'Many'][index], customLabel: ['Long', 'Few', 'One', 'Many'][index] })),
      seed: (profile, worktreeId) => {
         mkdirSync(join(profile, 'ai-chats'), { recursive: true });
         const write = (chatId, agent, records) => writeFileSync(join(profile, 'ai-chats', `${chatId}.json`), JSON.stringify({ chatId, worktreeId, agent, permissionMode: 'default', started: false, records }));
         write(LONG, 'claude', Array.from({ length: TURNS }, (_, n) => turn(n, 1 + ((n * 7) % 23), n % 40 === 5)).flat());
         write(FEW, 'codex', Array.from({ length: 8 }, (_, n) => turn(n, 14)).flat());
         write(ONE, 'claude', turn(0, 60));
         write(MANY, 'claude', Array.from({ length: 300 }, (_, n) => turn(n, 1 + ((n * 7) % 23))).flat());
      },
   });
   ({ pane } = work);
   await showTab(pane, 'agent-session', 'Long');
   await chat(LONG).getByText(`End of turn ${TURNS}.`).waitFor();
});
after(() => work?.end());

test('the marks stand where the messages are, also those never seen, and stay there when the chat is read', async () => {
   await steady(LONG);
   await work.shot('marks-long');
   const first = await drawn(LONG);
   await right(LONG, 'as opened');
   await box(LONG).hover();
   await until('the top', async () => {
      await pane.mouse.wheel(0, -3000);
      return box(LONG).evaluate((one) => one.scrollTop === 0);
   });
   const read = await drawn(LONG);
   assert.ok(first.every((y, index) => Math.abs(y - read[index]) < 0.6), 'no mark moved');
   await box(LONG).evaluate((one) => (one.scrollTop = one.scrollHeight));
});

test('pointing at crowded marks lists the messages around, and a press goes to the one named', async () => {
   const place = await rail(LONG).boundingBox();
   for (const share of [0.31, 0.72]) {
      await pane.mouse.move(place.x + 10, place.y + place.height * share);
      await tip().waitFor();
      const named = await tip().locator('[data-on]').innerText();
      assert.equal(await tip().locator('.truncate').count(), 5);
      if (share === 0.31) await work.shot('marks-pointed');
      const id = await box(LONG).evaluate((view, text) => [...view.querySelectorAll('[data-said]')].find((one) => one.textContent === text).dataset.said, named.split('\n').at(-1).trim());
      await pane.mouse.down();
      await pane.mouse.up();
      await landed(LONG, id);
      assert.equal(await rail(LONG).locator('i[data-now]').count(), 1);
   }
   await pane.mouse.move(5, 5);
   await until('the tip is gone', async () => (await tip().count()) === 0);
});

test('Alt and the arrows go from message to message, also from the message box, and to the end', async () => {
   await chat(LONG).locator('[data-chat-input]').click();
   await pane.keyboard.type('a draft');
   await box(LONG).evaluate((one) => (one.scrollTop = one.scrollHeight));
   for (const n of [199, 198, 197]) {
      await pane.keyboard.press('Alt+ArrowUp');
      await landed(LONG, `u${n}`);
   }
   await pane.keyboard.press('Alt+ArrowDown');
   await landed(LONG, 'u198');
   for (let step = 0; step < 2; step++) {
      await pane.keyboard.press('Alt+ArrowDown');
      await pane.waitForTimeout(500);
   }
   assert.ok(await box(LONG).evaluate((one) => one.scrollHeight - one.scrollTop - one.clientHeight < 4));
   assert.equal(await chat(LONG).locator('[data-chat-input]').inputValue(), 'a draft');
   await chat(LONG).locator('[data-chat-input]').fill('');
});

test('the marks are read out, and used with the keyboard alone', async () => {
   await chat(LONG).locator('[data-chat-input]').focus();
   await until('Tab reaches the marks', async () => {
      await pane.keyboard.press('Shift+Tab');
      return pane.evaluate(() => document.activeElement.hasAttribute('data-sent-marks'));
   });
   assert.equal(await rail(LONG).getAttribute('role'), 'slider');
   assert.equal(await rail(LONG).getAttribute('aria-label'), 'Messages you sent');
   const says = () => rail(LONG).getAttribute('aria-valuetext');
   const total = TURNS + 5;
   assert.equal(await says(), `Message ${total} of ${total}: Question 200`);
   await pane.keyboard.press('PageUp');
   assert.equal(await says(), `Message ${total - 10} of ${total}: Question 190`);
   await pane.keyboard.press('ArrowUp');
   assert.equal(await says(), `Message ${total - 11} of ${total}: Question 189`);
   await pane.keyboard.press('Enter');
   await landed(LONG, 'u188');
   await pane.keyboard.press('Home');
   assert.equal(await says(), `Message 1 of ${total}: Question 1`);
   await pane.keyboard.press('Escape');
   assert.equal(await pane.evaluate(() => document.activeElement.hasAttribute('data-chat-input')), true);
});

test('they stay right when an old turn is opened and folded, when one is sent, and when the tile gets narrower', async () => {
   await box(LONG).evaluate((one) => (one.scrollTop = 0));
   const fold = chat(LONG).getByRole('button', { name: /^Worked for/ }).first();
   for (const what of ['opened', 'folded']) {
      await fold.click();
      await steady(LONG);
      await right(LONG, what);
   }
   const before = await box(LONG).evaluate((one) => one.scrollTop);
   for (const record of turn(TURNS, 9)) await send('ai:chat:record', LONG, record);
   await until('the new message has its mark', async () => (await rail(LONG).getAttribute('aria-valuemax')) === String(TURNS + 6));
   await steady(LONG);
   await right(LONG, 'sent');
   assert.equal(await box(LONG).evaluate((one) => one.scrollTop), before, 'the place read is kept');
   const tile = pane.locator('[data-tile][data-front]');
   const own = await tile.evaluate((node) => node.style.width);
   await tile.evaluate((node) => (node.style.width = '330px'));
   await pane.waitForTimeout(400);
   await steady(LONG);
   await right(LONG, 'narrow');
   await work.shot('marks-narrow');
   await tile.evaluate((node, own) => (node.style.width = own), own);
   await pane.waitForTimeout(400);
   await steady(LONG);
   await right(LONG, 'wide again');
});

test('dragging scrolls, a press beside the marks turns a page, and no frame is long while scrolling', async () => {
   await showTab(pane, 'agent-session', 'Few');
   await chat(FEW).getByText('End of turn 8.').waitFor();
   await steady(FEW);
   await right(FEW, 'eight messages of another agent');
   const top = () => box(FEW).evaluate((one) => one.scrollTop);
   const place = await rail(FEW).boundingBox();
   const x = place.x + 10;
   const marks = await drawn(FEW);
   // The message box unfolding can put a chat that is at its end there again. VI: Ô nhập mở ra có thể đưa chat đang ở cuối về lại cuối.
   const toStart = () =>
      until('the marks say the first message', async () => {
         // A turned page may still be moving; the wheel ends that. VI: Trang vừa lật có thể còn đang trượt; bánh xe chuột làm nó dừng.
         await box(FEW).evaluate((one) => (one.dispatchEvent(new WheelEvent('wheel')), (one.scrollTop = 0)));
         return (await rail(FEW).getAttribute('aria-valuenow')) === '1';
      });
   await toStart();
   // Between two marks, far below the part in view. VI: Giữa hai vạch, xa phía dưới phần đang xem.
   await pane.mouse.click(x, place.y + (marks[5] + marks[6]) / 2);
   const page = await box(FEW).evaluate((one) => one.clientHeight * 0.9);
   await until('one page down', async () => Math.abs((await top()) - page) < 3);
   await toStart();
   await pane.mouse.move(x, place.y + 5);
   await pane.mouse.down();
   await pane.mouse.move(x, place.y + 5 + place.height / 2, { steps: 6 });
   const half = await box(FEW).evaluate((one) => one.scrollHeight / 2);
   assert.ok(Math.abs((await top()) - half) < half * 0.05, 'half the marks is half the chat');
   await pane.mouse.up();
   assert.ok(Math.abs((await top()) - half) < half * 0.05, 'letting go of a drag goes nowhere else');

   await showTab(pane, 'agent-session', 'Long');
   const scroll = () => box(LONG).evaluate(async (one) => {
      const frames = [];
      let last = performance.now();
      const most = one.scrollHeight - one.clientHeight;
      for (let step = 0; step <= 120; step++) {
         one.scrollTop = most * (1 - step / 120);
         await new Promise(requestAnimationFrame);
         frames.push(performance.now() - last);
         last = performance.now();
      }
      return frames.sort((a, b) => b - a).slice(0, 6);
   });
   // The apps of other tests can take the machine for a while, and then every frame is late. A page that is slow itself is slow each time.
   // VI: App của các bài thử khác có thể chiếm máy một lúc, và khi đó khung hình nào cũng trễ. Trang chậm thật thì lần nào cũng chậm.
   let longest;
   for (let time = 0; time < 3 && !(longest?.[5] < 100); time++) {
      longest = await scroll();
      console.log(`longest frames over 200 turns: ${longest.map((ms) => ms.toFixed(0)).join(', ')} ms`);
   }
   assert.ok(longest[5] < 100, `frames of ${longest.map(Math.round)} ms`);
});

test('a chat of one message keeps its own scrollbar, and with reduced motion a jump is at once', async () => {
   await showTab(pane, 'agent-session', 'One');
   await chat(ONE).getByText('End of turn 1.').waitFor();
   assert.equal(await rail(ONE).count(), 0);
   assert.equal(await box(ONE).evaluate((one) => getComputedStyle(one).scrollbarWidth), 'thin');
   await showTab(pane, 'agent-session', 'Few');
   await pane.emulateMedia({ reducedMotion: 'reduce' });
   await box(FEW).evaluate((one) => (one.scrollTop = 0));
   await rail(FEW).focus();
   await pane.keyboard.press('End');
   await pane.keyboard.press('PageUp');
   await pane.keyboard.press('ArrowDown');
   await pane.keyboard.press('ArrowDown');
   await pane.keyboard.press('Enter');
   assert.ok(Math.abs((await below(FEW, 'u2')) - 16) < 2);
   assert.equal(await chat(FEW).locator('[data-reached]').count(), 1);
   await until('the light goes', async () => (await chat(FEW).locator('[data-reached]').count()) === 0);
   await pane.emulateMedia({ reducedMotion: 'no-preference' });
});

// A frame that measures draws at least one turn out of view, which its style shows; the app's own calls cannot be counted from here,
// since its code runs apart from the page's.
// VI: Khung hình nào có đo thì vẽ ít nhất một lượt ngoài khung nhìn, và style của lượt cho thấy điều đó; từ đây không đếm được lời gọi của
// VI: chính app, vì mã của nó chạy tách khỏi mã của trang.
test('a chat that stands still is not measured, and a turn that never keeps its height is not measured for ever', async () => {
   await showTab(pane, 'agent-session', 'Many');
   await chat(MANY).getByText('End of turn 300.').waitFor();
   await box(MANY).evaluate((view) => {
      globalThis.measured = 0;
      new MutationObserver((changes) => (measured += changes.some(({ target }) => target.style.contentVisibility === 'visible') ? 1 : 0)).observe(view, { subtree: true, attributes: true, attributeFilter: ['style'] });
   });
   const count = async (ms) => {
      await pane.evaluate(() => (globalThis.measured = 0));
      await pane.waitForTimeout(ms);
      return pane.evaluate(() => measured);
   };
   const tile = pane.locator('[data-tile][data-front]');
   await tile.evaluate((node) => (node.style.width = '330px'));
   assert.ok((await count(2000)) > 0, 'another width is measured');
   await until('it is measured', async () => !(await count(1000)));
   const idle = await count(3000);
   console.log(`300 turns at rest: ${idle} frames measuring`);
   assert.equal(idle, 0);
   await box(MANY).evaluate((view) => {
      const one = view.querySelectorAll('[data-turn]')[20];
      let high = 1000;
      globalThis.restless = setInterval(() => (one.style.minHeight = `${(high += 20)}px`), 50);
   });
   const first = await count(3000);
   const later = await count(3000);
   console.log(`a turn that grows 20 times a second: ${first} frames measuring, then ${later}`);
   assert.ok(first > 0, 'it was measured again');
   assert.equal(later, 0, 'and then left alone');
   await pane.evaluate(() => clearInterval(restless));
   await steady(MANY);
   await right(MANY, 'after it came to rest');
});
