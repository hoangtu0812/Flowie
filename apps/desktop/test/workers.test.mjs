// Giving work out and following it (DTD-2123), by the click path from a first start with nothing open: a chat is opened,
// two workers get work from it, they stand under it in the list and in its Workers tile, one's request is answered there, it is
// sent a message, stopped, and opened again. A narrow tile, both languages and the keys come after.
// VI: Giao việc và theo dõi (DTD-2123), theo đúng đường bấm từ lần mở đầu tiên, khi chưa mở gì: mở một chat, giao việc
// VI: cho hai worker từ chat đó, chúng nằm dưới chat trong danh sách và trong ô Workers của nó, yêu cầu của một worker được trả lời ở
// VI: đó, worker được nhắn, bị dừng rồi mở lại. Sau đó là ô hẹp, hai ngôn ngữ và bàn phím.
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, test } from 'node:test';
import { claudeOnPath, openWorkspaceApp } from './workspace-app.mjs';
import { callDaemon, goToDesk, openMenu, pressTile, tabRows, until } from './wait.mjs';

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
// As the daemon hears it from an agent: `worker.start` has more to it than the dialog offers. VI: Như daemon nghe từ một agent: `worker.start` làm được nhiều hơn hộp thoại.
const start = (options, coordinator) => callDaemon(work.profile, work.app, 'orch.person', 'worker.start', options, coordinator);
const row = (name) => tabRows(pane, 'agent-session', name).first();
const card = () => pane.locator('[data-reply-card]');
async function fromChat(item) {
   await pressTile(chat(), /^Workers$/);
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
   work = await openWorkspaceApp({
      env: { ...(await claudeOnPath(bin)), FLOWIE_WORKER_CLOSE_MS: '4000' },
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

   // The line above the message box leads to the tile. VI: Dòng phía trên ô nhắn dẫn tới ô Workers.
   await chat().getByRole('button', { name: '1 worker running' }).click();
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
   assert.equal(await step(first.name), 'Needs you: Edit held.md?');
   // Its worktree holds nothing else, so it has no heading in the list and no tab in the bar. VI: Worktree của nó không có gì khác, nên không có dòng riêng trong danh sách và không có tab trên thanh.
   assert.equal(await pane.locator('[data-worktree-tab]').count(), 1);
   assert.equal(await pane.locator('[data-desk-section]').count(), 2, 'the shared desk and the project');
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
   assert.equal(await line(name).getAttribute('data-state'), 'inactive');
   assert.equal(await row(name).getAttribute('data-state'), null, 'and the list has no tick for it either');

   // What is typed stays when the line folds. VI: Chữ đang gõ còn nguyên khi dòng gập lại.
   await line(name).getByLabel(`Message ${name}`).fill('Half a thought');
   await line(name).locator('[data-worker-head]').click();
   await line(name).locator('[data-worker-more]').waitFor({ state: 'detached' });
   await line(name).locator('[data-worker-head]').click();
   assert.equal(await line(name).getByLabel(`Message ${name}`).inputValue(), 'Half a thought');

   await line(name).getByLabel(`Message ${name}`).fill('Go on with the rest');
   await line(name).getByRole('button', { name: 'Send' }).click();
   await until('the message', async () => (await saved()).mail.some(({ to, text }) => to.startsWith('chat:') && text === 'Go on with the rest'));
   await until('the box is empty', async () => (await line(name).getByLabel(`Message ${name}`).inputValue()) === '');
   await until('it is at rest again', async () => (await line(name).getAttribute('data-state')) !== 'working');

   await line(name).getByRole('button', { name: 'Stop', exact: true }).click();
   await until('it ended', async () => (await named(name)).status === 'ended');
   await until('its model by name', async () => /Sonnet 5\.5/.test(await line(name).innerText()));
   await until('its line says so', async () => (await step(name)) === 'Stopped before it said it was done');
   assert.equal(await tabRows(pane, 'agent-session', name).count(), 0, 'its tab is closed');

   // A message opens an ended worker again, on the same session. VI: Một tin nhắn mở lại worker đã kết thúc, trên đúng phiên cũ.
   await line(name).getByLabel(`Message ${name}`).fill('One more thing');
   await line(name).getByLabel(`Message ${name}`).press('Enter');
   await until('it runs again', async () => (await saved()).workers.find((one) => one.id === id).status === 'running');
   await tabRows(pane, 'agent-session', name).waitFor();
   await line(name).getByRole('button', { name: 'Open its chat' }).click();
   await pane.locator('[data-chat]:visible').getByText('hold for approval').first().waitFor();
   // It comes beside the chat it works for, on the same desk (DTD-2195). VI: Nó tới cạnh chat đã giao việc, trên cùng bàn (DTD-2195).
   assert.equal(await pane.locator('[data-worktree-tab]').count(), 1);
   assert.equal(await pane.locator('[data-tile]:visible [data-chat]').count(), 2);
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

test('the dialog keeps what was filled in, and a worker started here is named by its task', async () => {
   await workers().getByRole('button', { name: 'Give work to a new worker' }).click();
   await dialog().getByLabel('What to do').fill('Tidy the settings page and its tests');
   await dialog().getByLabel('Where').selectOption({ label: 'Here in Checkout' });
   await pane.keyboard.press('Escape');
   await dialog().waitFor({ state: 'detached' });
   await workers().getByRole('button', { name: 'Give work to a new worker' }).click();
   assert.equal(await dialog().getByLabel('What to do').inputValue(), 'Tidy the settings page and its tests');
   assert.match(await dialog().getByLabel('Where').inputValue(), /^in:/);
   await dialog().getByRole('button', { name: /Start worker/ }).click();
   await dialog().waitFor({ state: 'detached' });
   await until('its line', async () => (await line('Tidy-the-settings-page').count()) === 1);
   await workers().getByRole('button', { name: 'Give work to a new worker' }).click();
   assert.equal(await dialog().getByLabel('What to do').inputValue(), '', 'what was started is not brought back');
   await dialog().getByRole('button', { name: 'Cancel' }).click();
});

test('once its worktree is deleted from its line, a worker offers no message and no chat', async () => {
   const name = 'Write-the-second-part';
   if ((await line(name).locator('[data-worker-head]').getAttribute('aria-expanded')) !== 'true') await line(name).locator('[data-worker-head]').click();
   await line(name).getByRole('button', { name: 'Open its chat' }).waitFor();
   await line(name).getByRole('button', { name: 'Delete its worktree…' }).click();
   await pane.getByRole('button', { name: 'Delete', exact: true }).click();
   // The dialog closes once the worktree is gone. Windows first scans for programs that hold the folder, which is slow on a loaded machine.
   // VI: Hộp thoại đóng khi worktree đã xoá xong. Windows quét trước xem chương trình nào giữ thư mục, việc này chậm khi máy tải nặng.
   await pane.getByRole('dialog').waitFor({ state: 'detached', timeout: 60_000 });
   for (const gone of ['Open its chat', 'Send', 'Delete its worktree…']) await line(name).getByRole('button', { name: gone }).waitFor({ state: 'detached' });
   await line(name).getByText('Its task').waitFor();
   await line(name).locator('[data-worker-head]').click();
});

test('a worker that waits for one stopped unfinished says so and can be started', async () => {
   const { coordinator } = (await saved()).workers[0];
   const { worker: held } = await start({ task: 'hold for approval', name: 'schema', worktree: 'current' }, coordinator);
   await start({ task: 'Write the last part', name: 'last', worktree: 'current', after: held.id }, coordinator);
   await until('it waits', async () => (await step('last')) === 'Waits for schema');
   await line('schema').locator('[data-worker-head]').click();
   await line('schema').getByRole('button', { name: 'Stop', exact: true }).click();
   await until('it knows', async () => /^schema stopped unfinished, so this one will not start by itself$/.test(await step('last')));
   assert.match(await row('last').innerText(), /Cannot start/);
   await pane.locator('[data-orchestration=started]', { hasText: 'last' }).getByText('Cannot start: schema stopped unfinished').waitFor();
   await shots('stuck');
   await line('last').getByRole('button', { name: 'Start it now' }).click();
   await until('it is done', async () => (await step('last')) === 'API part done on its branch.');
});

test('stopping a worker asks about those it gave work to', async () => {
   const { coordinator } = (await saved()).workers[0];
   for (const [name, ask] of [['lead-one', 'Stop only lead-one'], ['lead-two', 'Stop all']]) {
      const { worker: lead } = await start({ task: 'hold for approval', name, worktree: 'current' }, coordinator);
      const { worker: child } = await start({ task: 'hold for approval', name: `child-of-${name}`, worktree: 'current' }, `chat:${(await named(name)).chatId}`);
      await line(`child-of-${name}`).waitFor();
      await line(name).locator('[data-worker-head]').click();
      const press = (label) => line(name).getByRole('button', { name: label, exact: true }).click();
      await press('Stop');
      await line(name).getByText(`${name} gave work to a worker that is still running: child-of-${name}.`).waitFor();
      assert.equal(await line(name).getByRole('button', { name: 'Keep running' }).evaluate((one) => one === document.activeElement), true);
      if (ask === 'Stop all') await shots('stop-all');
      await press('Keep running');
      assert.equal((await named(name)).status, 'running');
      await press('Stop');
      await press(ask);
      const status = async (id) => (await saved()).workers.find((one) => one.id === id).status;
      await until('it ended', async () => (await status(lead.id)) === 'ended');
      if (ask === 'Stop all') await until('its worker too', async () => (await status(child.id)) === 'ended');
      else {
         assert.equal(await status(child.id), 'running');
         // Its own coordinator is gone, so it stands under the chat above. VI: Coordinator của nó không còn, nên nó nằm dưới chat phía trên.
         await until('it stands under the chat', async () => (await row(`child-of-${name}`).getAttribute('data-worker-row')) === '1');
      }
      await line(name).locator('[data-worker-head]').click();
   }
});

test('a request out of sight has its card, and is first in the tile once the pointer is away', async (t) => {
   const { coordinator } = (await saved()).workers[0];
   await work.app.evaluate(({ BaseWindow }) => BaseWindow.getAllWindows()[0].setContentSize(1280, 420));
   // Also when this fails: the tests of the terminals read the rows in sight. VI: Cả khi bài này hỏng: các bài về terminal đọc những dòng đang thấy.
   t.after(() => work.app.evaluate(({ BaseWindow }) => BaseWindow.getAllWindows()[0].setContentSize(1280, 800)));
   // Later the pointer would be left outside the lower window, and off the list. VI: Nếu không chờ, con trỏ sẽ nằm ngoài cửa sổ đã thấp đi, và ngoài danh sách.
   await until('the low window', () => pane.evaluate(() => innerHeight === 420));
   // The one that asked before has its answer. VI: Worker đã hỏi trước đó được trả lời.
   const list = workers().locator('[data-workers-list]');
   await line('child-of-lead-one').getByRole('button', { name: 'Allow', exact: true }).click();
   await until('no request', async () => (await workers().locator('[data-approval]').count()) === 0);
   await list.hover();
   await list.evaluate((one) => void (one.scrollTop = 0));
   await start({ task: 'hold for approval', name: 'far-down', worktree: 'current' }, coordinator);
   await card().getByText('far-down').waitFor();
   const atRest = async () => assert.equal((await workers().locator('[data-worker]').first().innerText()).includes('far-down'), false, 'nothing moves under the pointer');
   await atRest();
   // The card lies over the pointer. A line opened in the same breath as the card goes draws the list before the browser says what the pointer is on now.
   // VI: Thẻ nằm đè lên con trỏ. Một dòng được mở đúng lúc thẻ mất khiến danh sách vẽ lại trước khi trình duyệt cho biết con trỏ đang ở trên gì.
   await until('the pointer on the card', () => card().evaluate((one) => one.matches(':hover')));
   await line('far-down').locator('[data-worker-head]').evaluate((head) => new MutationObserver((_, watch) => {
      if (document.querySelector('[data-reply-card]')) return;
      watch.disconnect();
      head.click();
   }).observe(document.body, { childList: true, subtree: true }));
   await line('far-down').getByRole('button', { name: 'Allow', exact: true }).evaluate((one) => one.scrollIntoView({ block: 'center' }));
   await card().waitFor({ state: 'detached' });
   await atRest();
   await list.evaluate((one) => void (one.scrollTop = 0));
   await card().waitFor();
   await pane.locator('[data-title-bar]').hover({ position: { x: 500, y: 5 } });
   await until('it is first', async () => /^far-down/.test((await workers().locator('[data-worker]').first().innerText()).trim()));
   await card().waitFor({ state: 'detached' });
   await line('far-down').getByRole('button', { name: 'Deny', exact: true }).click();
});

const shell = () => pane.locator('[data-tile][data-front]:visible .xterm-rows');
const screen = async () => (await shell().innerText()).replaceAll('\n', '').replaceAll('\u00a0', ' ');
// By its button: in a terminal Ctrl+K is the shell's. VI: Bằng nút của nó: trong terminal, Ctrl+K là của shell.
async function palette(words) {
   await pane.getByRole('button', { name: /^Command palette/ }).click();
   await pane.getByRole('combobox', { name: 'Command palette' }).fill(words);
   await pane.keyboard.press('Enter');
}
const needs = (name) => pane.locator('[data-needs]', { hasText: name });

test('a plain terminal is never typed into: what its worker says is for the person', async () => {
   await openMenu(pane, 'New terminal');
   await pane.keyboard.press('Enter');
   await until('the shell', async () => /[>$#%] *$/m.test(await shell().innerText()));
   await pane.keyboard.type('echo half');
   await until('half a command', async () => /echo half/.test(await screen()));
   await palette('give work');
   await dialog().getByText('The result shows in this terminal’s Workers tile').waitFor();
   await give('ask which port to use', 'Here in Checkout');
   const name = 'ask-which-port';
   await needs(name).waitFor();
   assert.match(await needs(name).innerText(), /asks you/);
   assert.match(await screen(), /echo half *$/);
   await shots('terminal');
   // Folded away, it still shows on the row above it. VI: Khi thu gọn, nó vẫn hiện ở dòng phía trên.
   const above = tabRows(pane, 'terminal').filter({ has: pane.locator('[data-workers-fold]') });
   await above.locator('[data-workers-fold]').click();
   await until('its terminal shows it', async () => (await above.getAttribute('data-state')) === 'waiting');
   await shots('folded');
   await above.locator('[data-workers-fold]').click();
   await needs(name).click();
   await line(name).getByText('Asks you', { exact: true }).waitFor();
   assert.equal(await step(name), 'Needs you: Which port should it use?');
   assert.equal(await needs(name).count(), 1, 'a question stays until it is answered');
   await shots('terminal-question');
   // With the pointer on it the list stays as it is. VI: Khi con trỏ ở trên thì danh sách đứng yên.
   await line(name).hover();
   // Slowly: news that comes while the line is still open counts as seen. VI: Trả lời chậm: tin tới khi dòng còn mở thì coi như đã xem.
   await line(name).getByLabel(`Message ${name}`).fill('8080, slowly');
   await pane.keyboard.press('Enter');
   await line(name).locator('[data-worker-head]').click();
   // Its turn ends without a report: that is said by itself, with nothing else happening. VI: Lượt của nó kết thúc mà không báo gì: điều đó tự hiện ra, không cần gì khác xảy ra.
   await needs(name).getByText('has news').waitFor();
   await needs(name).click();
   await line(name).getByText('Its last words', { exact: true }).waitFor();
   await line(name).getByText(/word59/).first().waitFor();
   // The list on the left holds still under the pointer. VI: Danh sách bên trái đứng yên khi con trỏ ở trên.
   await line(name).hover();
   await needs(name).waitFor({ state: 'detached' });
   await shots('last-words');
   await tabRows(pane, 'terminal').first().getByRole('button').first().click();
   assert.match(await screen(), /echo half *$/);
});

test('an agent in a terminal is told once it is at rest with nothing half typed', async () => {
   await palette('Claude Code in a terminal');
   await until('its prompt', async () => /new session.*> *$/.test(await screen()));
   const told = async () => (await screen()).split('Echo: run `flowie check`').length - 1;
   const work = async (task) => {
      await palette('give work');
      await dialog().getByText('It reports to').waitFor();
      await give(task, 'Here in Checkout');
   };
   await work('Write the first agent part');
   await until('it is told', async () => (await told()) === 1);
   await shell().click({ force: true });
   await pane.keyboard.type('half a thought');
   await until('half typed', async () => /half a thought/.test(await screen()));
   await work('Write the second agent part');
   await needs('Write-the-second-agent').waitFor();
   assert.match(await needs('Write-the-second-agent').innerText(), /reported/);
   assert.equal(await told(), 1);
   await shell().click({ force: true });
   await pane.keyboard.press('Enter');
   await until('its own words went alone', async () => /Echo: half a thought/.test(await screen()));
   await until('then it is told', async () => (await told()) === 2);
   await needs('Write-the-second-agent').waitFor({ state: 'detached' });
});

test('with its chat closed a tile keeps its name', async () => {
   const own = tabRows(pane, 'workers').first();
   const label = (await own.innerText()).split('\n')[0];
   assert.match(label, /^Workers · ./);
   await own.getByRole('button').first().click();
   const count = pane.locator(`[data-pane="${await own.getAttribute('data-tab-row')}"] [data-workers-count]`);
   const heading = await count.innerText();
   assert.ok(heading.startsWith(label.slice('Workers · '.length)), heading);
   await tabRows(pane, 'agent-session').first().hover();
   await tabRows(pane, 'agent-session').first().getByRole('button', { name: /^Close/ }).click();
   await until('its chat is closed', async () => (await pane.locator('[data-tab-row]:not([data-worker-row])[data-kind="agent-session"]', { hasText: label.slice('Workers · '.length) }).count()) === 0);
   await pane.waitForTimeout(500);
   assert.equal((await own.innerText()).split('\n')[0], label);
   assert.equal(await count.innerText(), heading);
   await shots('closed');
});
