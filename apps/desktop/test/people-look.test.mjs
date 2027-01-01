// How Chat looks and where its parts stand (DTD-2437): groups of messages, the start of a conversation, the column of details in a wide, a usual and a
// narrow window, and colours that can be read in every theme. The server and its people are made up.
// VI: Giao diện của Chat và chỗ đứng của từng phần (DTD-2437): cụm tin, phần mở đầu cuộc trò chuyện, cột thông tin ở cửa sổ rộng, vừa và hẹp, cùng màu
// VI: đọc được ở mọi theme. Máy chủ và người trong đó đều là giả.
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { after, before, test } from 'node:test';
import { fakePeople, PEOPLE } from './fixtures/fake-people.mjs';
import { openWorkspaceApp } from './workspace-app.mjs';
import { contentSize, until } from './wait.mjs';

const { PRESETS, themeVars } = createRequire(import.meta.url)('../dist/ai/theme-format.js');
let work, fake;
const page = () => work.pane.locator('[data-people="open"]');
const details = () => work.pane.locator('[data-people-details]');
const message = (id) => page().locator(`[data-message="${id}"]`);
const size = (width) => contentSize(work.app, work.pane, width, 900);
const box = (place) => place.boundingBox();
const chat = () => work.pane.locator('[data-desk-list]').getByRole('button', { name: /^Chat(,|$)/ }).last().click();
const open = async (id) => {
   await work.pane.locator(`[data-conversation="${id}"]`).first().click();
   await page().locator('[data-people-stream] [data-people-start]').waitFor();
};
const shownTime = (id) => message(id).locator('time').evaluateAll((all) => all.filter((one) => getComputedStyle(one).opacity === '1').length);

before(async () => {
   fake = await fakePeople();
   for (let at = 1; at <= 9; at += 1) PEOPLE[`p${at}`] = { id: `p${at}`, name: `Person ${at}` };
   fake.site.online = ['binh', 'p9'];
   fake.add('crowd', 'group', ['me', 'binh', 'chi', ...Array.from({ length: 9 }, (_, at) => `p${at + 1}`)], 'Crowd');
   const today = (time) => new Date(`${new Date().toLocaleDateString('sv')}T${time}:00`).toISOString();
   fake.say('crowd', 'chi', 'first', { createdAt: today('00:01') });
   fake.say('crowd', 'chi', 'second', { createdAt: today('00:02') });
   fake.say('crowd', 'chi', 'much later', { createdAt: today('00:20') });
   fake.say('crowd', 'me', 'mine, with a https://example.com/page', { createdAt: today('00:21') });
   fake.say('crowd', 'me', 'mine too', { createdAt: today('00:22'), reactions: [{ emoji: '👍', count: 1, reacted: false, userIds: ['chi'] }] });
   fake.say('crowd', 'binh', '🎉', { createdAt: today('00:23') });
   fake.say('crowd', 'binh', 'see @Lê An and https://example.com/other', { createdAt: today('00:24'), mentions: ['me'] });
   work = await openWorkspaceApp({
      settings: { people: { address: fake.url } },
      env: { FLOWIE_PEOPLE_RETRY_MS: '300', FLOWIE_PEOPLE_BEAT_MS: '1000' },
      make: async (_repository, git) => void git('commit', '-q', '--allow-empty', '-m', 'first'),
   });
   work.pane.setDefaultTimeout(20_000);
   await size(1300);
   await chat();
   await work.pane.locator('[data-people]').getByRole('button', { name: 'Sign in', exact: true }).click();
   const inWindow = (code) => work.app.evaluate(({ BrowserWindow }, code) => BrowserWindow.getAllWindows()[0]?.webContents.executeJavaScript(code, true), code);
   await until('the sign-in page', () => inWindow('!!document.querySelector("#microsoft")').catch(() => false));
   await inWindow('document.querySelector("#microsoft").click()').catch(() => {});
   await page().waitFor();
});
after(async () => {
   await work?.end();
   fake?.close();
});

test('messages of one person stand as a group, with the time beside the last of one’s own', async () => {
   await open('crowd');
   const names = await page().locator('[data-message]').evaluateAll((all) => all.map((one) => !!one.querySelector('b.font-semibold')));
   assert.deepEqual(names, [true, false, true, false, false, true, false]);
   const [first, second, later] = [await box(message('crowd-m1').locator('[data-bubble]')), await box(message('crowd-m2').locator('[data-bubble]')), await box(message('crowd-m3').locator('b').first())];
   assert.ok(second.y - first.y - first.height <= 4, 'close within a group');
   const room = later.y - second.y - second.height;
   assert.ok(room > 15, `room between groups: ${room}`);
   await work.pane.mouse.move(5, 5);
   await until('the time of the last of a group only', async () => (await shownTime('crowd-m5')) === 1 && (await shownTime('crowd-m4')) === 0 && (await shownTime('crowd-m2')) === 0);
   const [words, time] = [await box(message('crowd-m5').locator('[data-bubble]')), await box(message('crowd-m5').locator('time'))];
   assert.ok(time.x + time.width <= words.x, 'beside the words, not under them');
   await message('crowd-m2').hover();
   await until('the time under the mouse', async () => (await shownTime('crowd-m2')) === 1);
   assert.equal(await message('crowd-m6').locator('[data-bubble]').count(), 0, 'emoji alone has no bubble');
   assert.ok((await box(message('crowd-m6').getByText('🎉'))).height > 30);
});

test('a conversation says how it began, with what is usually done first', async () => {
   const start = page().locator('[data-people-start]');
   await start.getByText('12 members · owned by Lê An').waitFor();
   await start.getByRole('button', { name: 'Rename' }).click();
   const dialog = work.pane.getByRole('dialog');
   await dialog.getByRole('textbox').waitFor();
   await dialog.getByRole('button', { name: 'Cancel' }).click();
   await dialog.waitFor({ state: 'detached' });
   await work.pane.locator('[data-conversation="direct"]').click();
   // This one has older messages than the page that is read. VI: Cuộc này có tin cũ hơn trang đầu đã đọc.
   if (fake.conversations.get('direct').messages.length > fake.site.page) assert.equal(await start.count(), 0);
});

test('the details stand beside in a wide window until they are closed, and that is kept', async () => {
   await size(1800);
   await open('crowd');
   await details().waitFor();
   assert.equal(await details().evaluate((one) => one.classList.contains('people-slide')), false, 'nothing moves that nobody asked for');
   const [column, stream] = [await box(details()), await box(page().locator('[data-people-stream]'))];
   assert.ok(Math.round(column.width) === 372 && stream.x + stream.width <= column.x, 'beside the conversation');
   assert.equal(await page().locator('[data-people-start]').getByRole('button', { name: 'Rename' }).count(), 0);
   // Who is here comes first, and the rest of many people is asked for. VI: Người đang online đứng trước, và phần còn lại của nhóm đông thì bấm mới hiện.
   const people = () => details().locator('[data-member]');
   assert.match(await people().nth(1).innerText(), /Person 9/);
   assert.equal(await people().count(), 8);
   await details().getByRole('button', { name: 'Show all 12 people' }).click();
   assert.equal(await people().count(), 12);
   await page().getByRole('button', { name: 'Details' }).first().click();
   await details().waitFor({ state: 'detached' });
   await open('crowd');
   assert.equal(await details().count(), 0);
   await work.reopen();
   work.pane.setDefaultTimeout(20_000);
   await size(1800);
   await chat();
   await open('crowd');
   assert.equal(await details().count(), 0, 'closed stays closed');
   await page().getByRole('button', { name: 'Details' }).first().click();
   await details().waitFor();
   assert.equal(await details().evaluate((one) => one.classList.contains('people-slide')), true);
});

test('in a smaller window the details lie over the conversation and Escape closes them', async () => {
   await size(1000);
   await details().waitFor({ state: 'detached' });
   const stream = page().locator('[data-people-stream]');
   const edges = async (place) => { const { x, width } = await box(place); return [Math.round(x), Math.round(x + width)]; };
   assert.deepEqual(await edges(stream.locator('[role=log]')), await edges(page().locator('[data-people-box]')), 'the messages and the box are in line');
   const before = await box(stream);
   await page().getByRole('button', { name: 'Details' }).first().click();
   await details().waitFor();
   assert.equal((await box(stream)).width, before.width, 'the conversation keeps its width');
   assert.doesNotMatch(await details().evaluate((one) => getComputedStyle(one).backgroundColor), /rgba|\//, 'nothing shows through');
   assert.equal(await details().getByRole('button', { name: 'Back' }).count(), 0, 'one button closes it');
   await work.pane.keyboard.press('Escape');
   await details().waitFor({ state: 'detached' });
   await size(1300);
});

test('words, links, times and counts can be read on both kinds of bubble in every theme', async () => {
   fake.say('group', 'chi', 'one more');
   const looks = [{ id: 'light', dark: false, vars: {} }, { id: 'dark', dark: true, vars: {} }, ...PRESETS.map((theme) => ({ id: theme.id, dark: theme.base === 'dark', vars: themeVars(theme) }))];
   await open('crowd');
   const bad = await work.pane.evaluate((looks) => {
      const canvas = new OffscreenCanvas(1, 1).getContext('2d', { willReadFrequently: true });
      const light = (layers) => {
         canvas.clearRect(0, 0, 1, 1);
         for (const layer of layers) {
            canvas.fillStyle = layer;
            canvas.fillRect(0, 0, 1, 1);
         }
         const [r, g, b] = [...canvas.getImageData(0, 0, 1, 1).data].map((one) => ((one /= 255) <= 0.04045 ? one / 12.92 : ((one + 0.055) / 1.055) ** 2.4));
         return 0.2126 * r + 0.7152 * g + 0.0722 * b;
      };
      const root = document.documentElement;
      const was = [root.className, root.style.cssText];
      const still = document.head.appendChild(document.createElement('style'));
      still.textContent = '*{transition:none!important}';
      const found = [];
      for (const { id, dark, vars } of looks) {
         root.classList.toggle('dark', dark);
         root.classList.toggle('light', !dark);
         root.style.cssText = was[1];
         for (const [name, value] of Object.entries(vars)) root.style.setProperty(name, value);
         const ground = getComputedStyle(root).getPropertyValue('--background').trim();
         const check = (what, element, under, least = 4.5) => {
            const back = [ground, ...under.map((one) => getComputedStyle(one).backgroundColor)];
            const pair = [light(back), light([...back, getComputedStyle(element).color])].sort((one, other) => other - one);
            const ratio = (pair[0] + 0.05) / (pair[1] + 0.05);
            if (!(ratio >= least)) found.push(`${id} ${what} ${ratio.toFixed(2)}`);
         };
         for (const [whose, place] of [['own', 'crowd-m4'], ['other', 'crowd-m7']]) {
            const bubble = document.querySelector(`[data-message="${place}"] [data-bubble]`);
            check(`${whose} words`, bubble, [bubble]);
            for (const one of bubble.querySelectorAll('a,span.font-medium')) check(`${whose} ${one.tagName === 'A' ? 'link' : 'mention'}`, one, one.tagName === 'A' ? [bubble] : [bubble, one]);
         }
         const count = [...document.querySelectorAll('[data-conversation] .bg-hot')].find((one) => /\d/.test(one.textContent));
         if (!count) found.push(`${id} has no count`);
         // A count is a mark with a number that is also said in words. VI: Số đếm là một dấu, và cũng được đọc thành lời.
         else check('count', count, [count], 3);
      }
      still.remove();
      [root.className, root.style.cssText] = was;
      return found;
   }, looks);
   assert.deepEqual(bad, []);
});
