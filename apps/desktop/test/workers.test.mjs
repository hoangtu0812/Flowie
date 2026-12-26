// Giving work out and following it (DTD-2123), by the click path from a first start with no bot and nothing open: a chat is opened,
// two workers get work from it, they stand under it in the list and in its Workers tile, one's request is answered there, it is
// sent a message, stopped, and opened again. A narrow tile, both languages and the keys come after.
// VI: Giao việc và theo dõi (DTD-2123), theo đúng đường bấm từ lần mở đầu tiên, không có bot và chưa mở gì: mở một chat, giao việc
// VI: cho hai worker từ chat đó, chúng nằm dưới chat trong danh sách và trong ô Workers của nó, yêu cầu của một worker được trả lời ở
// VI: đó, worker được nhắn, bị dừng rồi mở lại. Sau đó là ô hẹp, hai ngôn ngữ và bàn phím.
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { chmod, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { delimiter, join } from 'node:path';
import { after, before, test } from 'node:test';
import { APP, openWorkspaceApp } from './workspace-app.mjs';
import { tabRows, until } from './wait.mjs';

let work, pane, bin;
const saved = async () => JSON.parse(await readFile(join(work.profile, 'orchestration.json'), 'utf8'));
const named = async (name) => (await saved()).workers.find((one) => one.name === name);
const chat = () => pane.locator('[data-tile]:visible [data-chat]').first();
const workers = () => pane.locator('[data-workers]:visible');
const line = (name) => workers().locator('[data-worker]', { hasText: name }).first();
const step = (name) => line(name).locator('[data-worker-step]').innerText();
const dialog = () => pane.locator('[data-start-worker]');
async function give(task, where) {
   await dialog().getByLabel('What to do').fill(task);
   await until('the models', async () => (await dialog().getByLabel('Model').locator('option').count()) > 1);
   if (where) await dialog().getByLabel('Where').selectOption({ label: where });
   await dialog().getByRole('button', { name: /Start worker/ }).click();
   await dialog().waitFor({ state: 'detached' });
}
async function fromChat(item) {
   await chat().locator('[data-chat-toolbar]').hover();
   await chat().getByRole('button', { name: 'Workers', exact: true }).click();
   await pane.getByRole('button', { name: item }).click();
}
const shots = async (name) => {
   if (!process.env.FLOWIE_SHOTS) return;
   for (const [scheme, lang] of [['light', 'en'], ['dark', 'en'], ['light', 'vi'], ['dark', 'vi']]) {
      await work.theme(scheme, lang);
      await pane.waitForTimeout(500);
      await work.shot(`workers-${name}-${scheme}-${lang}`);
   }
   await work.theme('light');
   await pane.waitForTimeout(300);
};

before(async () => {
   // The agent found on the machine is the stand-in. VI: Agent tìm thấy trên máy là bản giả.
   bin = await mkdtemp(join(tmpdir(), 'flowie-workers-'));
   const fake = join(APP, 'test', 'fixtures', 'fake-claude.mjs');
   if (process.platform === 'win32') await writeFile(join(bin, 'claude.cmd'), `@node "${fake}" %*\r\n`);
   else {
      await writeFile(join(bin, 'claude'), `#!/bin/sh\nexec node "${fake}" "$@"\n`);
      await chmod(join(bin, 'claude'), 0o755);
   }
   work = await openWorkspaceApp({
      env: { FLOWIE_CLAUDE_PATH: fake, FLOWIE_WORKER_CLOSE_MS: '4000', PATH: `${bin}${delimiter}${process.env.PATH}` },
      settings: { defaultAgent: 'claude', usage: { claude: false, codex: false, antigravity: false, show: 'used' } },
      make: async (repository, git) => {
         await writeFile(join(repository, 'readme.md'), '# Read me\n');
         git('add', '-A');
         git('commit', '-q', '-m', 'first');
      },
   });
   pane = work.pane;
   pane.setDefaultTimeout(20_000);
});
after(async () => {
   await work?.end();
   await rm(bin, { recursive: true, force: true });
});

test('a chat gives work to two workers, and both stand under it', async () => {
   // Nothing asks for a bot: the empty tile opens the chat. VI: Không gì đòi có bot: ô trống mở ra chat.
   await pane.locator('[data-block="agent:claude"]').click();
   await chat().locator('[data-chat-input]').waitFor();
   await fromChat('Give work to a worker…');
   await dialog().getByText('It reports to').waitFor();
   await dialog().getByRole('button', { name: /Start worker/ }).click();
   assert.equal(await dialog().count(), 1, 'a worker needs something to do');
   await give('hold for approval', 'A new worktree of Checkout');
   await until('its record', async () => (await saved().catch(() => ({ workers: [] }))).workers.length === 1);
   const [first] = (await saved()).workers;
   assert.match(first.coordinator, /^chat:/);
   assert.equal(first.ownWorktree, true);
   assert.equal(await pane.locator('[data-bots] [data-bot]').count(), 0);

   // The line above the message box leads to the tile. VI: Dòng phía trên ô nhắn dẫn tới ô Workers.
   await chat().getByRole('button', { name: '1 running' }).click();
   await chat().getByRole('button', { name: 'See all in the Workers tile' }).click();
   // What it asks is under its line at once, and only there. VI: Điều nó hỏi hiện ngay dưới dòng, và chỉ ở đó.
   await line(first.name).locator('[data-approval]').waitFor();
   await pane.locator('[data-reply-card]').waitFor({ state: 'detached' });
   await workers().getByRole('button', { name: 'Give work to a new worker' }).click();
   await give('Write the second part', 'A new worktree of Checkout');
   await until('two lines', async () => (await workers().locator('[data-worker]').count()) === 2);
   const second = (await saved()).workers.find(({ id }) => id !== first.id);
   await until('the second is done', async () => (await step(second.name)) === 'API part done on its branch.');
   // Under the chat, once each: not again at their own worktrees. VI: Dưới chat, mỗi worker một lần: không lặp lại ở worktree của chính nó.
   const under = pane.locator('[data-tab-row][data-worker-row]');
   await until('the held one under the chat', async () => (await under.filter({ hasText: first.name }).count()) === 1);
   assert.equal(await tabRows(pane, 'agent-session', first.name).count(), 1);
   await until('it waits for the person', async () => (await under.filter({ hasText: first.name }).getAttribute('data-state')) === 'waiting');
   assert.match(await step(first.name), /^Needs you/);
   await shots('tile');
   const fold = pane.locator('[data-workers-fold]');
   await fold.click();
   assert.equal(await under.count(), 0);
   await fold.click();
   await under.first().waitFor();
});

test('from its line a worker is answered, sent a message, stopped and opened again', async () => {
   const { name, worktreeId, id } = (await saved()).workers[0];
   await line(name).locator('[data-worker-head]').click();
   await line(name).getByText('hold for approval').waitFor();
   await shots('open');
   await line(name).getByRole('button', { name: 'Allow', exact: true }).click();
   const folder = worktreeId.slice(worktreeId.indexOf('::') + 2);
   await until('the allowed write', () => existsSync(join(folder, 'held.md')));
   await until('it stopped without saying done', async () => /has not said it is done/.test(await step(name)));

   await line(name).getByLabel(`Message ${name}`).fill('Go on with the rest');
   await line(name).getByRole('button', { name: 'Send' }).click();
   await until('the message', async () => (await saved()).mail.some(({ to, text }) => to.startsWith('chat:') && text === 'Go on with the rest'));
   await until('the box is empty', async () => (await line(name).getByLabel(`Message ${name}`).inputValue()) === '');
   await until('it is at rest again', async () => (await line(name).getAttribute('data-state')) !== 'working');

   await line(name).getByRole('button', { name: 'Stop', exact: true }).click();
   await until('it ended', async () => (await named(name)).status === 'ended');
   await until('its line says so', async () => (await step(name)) === 'Stopped before it said it was done');
   assert.equal(await tabRows(pane, 'agent-session', name).count(), 0, 'its tab is closed');

   // A message opens an ended worker again, on the same session. VI: Một tin nhắn mở lại worker đã kết thúc, trên đúng phiên cũ.
   await line(name).getByLabel(`Message ${name}`).fill('One more thing');
   await line(name).getByLabel(`Message ${name}`).press('Enter');
   await until('it runs again', async () => (await saved()).workers.find((one) => one.id === id).status === 'running');
   await tabRows(pane, 'agent-session', name).waitFor();
   await line(name).getByRole('button', { name: 'Open its chat' }).click();
   await pane.locator('[data-chat]:visible').getByText('hold for approval').first().waitFor();
});

test('the keys, a narrow tile and the palette', async () => {
   await tabRows(pane, 'workers').getByRole('button').first().click();
   const heads = workers().locator('[data-worker-head]');
   await heads.first().focus();
   await pane.keyboard.press('ArrowDown');
   assert.equal(await heads.nth(1).evaluate((one) => one === document.activeElement), true);
   await pane.keyboard.press('Enter');
   assert.equal(await heads.nth(1).getAttribute('aria-expanded'), 'true');
   await workers().getByText('Reported').waitFor();
   for (const width of [900, 640]) {
      await work.app.evaluate(({ BaseWindow }, width) => BaseWindow.getAllWindows()[0].setContentSize(width, 760), width);
      await until('the tile drawn', async () => (await workers().boundingBox()).width > 0);
      await pane.waitForTimeout(400);
      assert.deepEqual(await workers().evaluate((one) => [...one.querySelectorAll('*')].filter((each) => getComputedStyle(each).overflowX === 'auto' && each.scrollWidth > each.clientWidth + 1).length), 0, 'nothing scrolls sideways');
      await shots(`narrow-${width}`);
   }
   await work.app.evaluate(({ BaseWindow }) => BaseWindow.getAllWindows()[0].setContentSize(1280, 800));
   // All of them, from the palette, with the chat they belong to over them. VI: Tất cả, từ bảng lệnh, với chat mà chúng thuộc về ở phía trên.
   await pane.keyboard.press(process.platform === 'darwin' ? 'Meta+k' : 'Control+k');
   await pane.getByRole('combobox', { name: 'Command palette' }).fill('give work');
   await pane.keyboard.press('Enter');
   await pane.getByText('Go to a chat or terminal first').waitFor();
});
