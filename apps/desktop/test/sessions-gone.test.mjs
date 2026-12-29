// The session daemon ends by itself while the app is open, in the real app (DTD-2119): the window says so by itself within seconds, a
// turn that was cut off reads as interrupted everywhere and never as finished, and a terminal says that its earlier session is gone.
// Quitting and opening again says nothing of the kind.
// VI: Daemon phiên tự kết thúc khi app đang mở, trong app thật (DTD-2119): cửa sổ tự báo trong vài giây, lượt bị ngắt đọc là bị ngắt ở
// VI: mọi nơi, không bao giờ là đã xong, và terminal nói rằng phiên trước của nó không còn. Thoát rồi mở lại thì không nói gì như vậy.
import assert from 'node:assert/strict';
import { writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { after, before, test } from 'node:test';
import { APP, openWorkspaceApp } from './workspace-app.mjs';
import { callDaemon, daemonInfo, until } from './wait.mjs';

let work, pane;
const tile = (id) => pane.locator(`[data-tile="tab-${id}"]:visible`);
const row = (id) => pane.locator(`[data-tab-row="tab-${id}"]`);
const chip = () => tile(1).locator('[data-chat-status]');
const screen = async () => (await tile(0).locator('.xterm-rows').innerText()).replaceAll('\n', '');
const results = () => pane.evaluate(() => JSON.parse(localStorage.getItem('flowie.ai.inbox') ?? '[]').map(({ tabId, kind, detail }) => ({ tabId, kind, detail })));
const notice = () => pane.getByText('The sessions stopped unexpectedly');
const CUT = 'Interrupted: the session stopped before this turn ended.';
const shot = async (name) => {
   if (!process.env.FLOWIE_SHOTS) return;
   for (const [scheme, lang] of [['light', 'en'], ['dark', 'en'], ['light', 'vi'], ['dark', 'vi']]) {
      await work.theme(scheme, lang);
      await pane.waitForTimeout(600);
      await work.shot(`gone-${name}-${scheme}-${lang}`);
   }
   await work.theme('light');
   await pane.waitForTimeout(300);
};

before(async () => {
   work = await openWorkspaceApp({
      tabs: [
         { contentType: 'terminal', label: 'dev server' },
         { contentType: 'agent-session', chatId: '50000000-0000-4000-8000-000000002119', launchAgent: 'claude', label: 'Chat' },
         { contentType: 'terminal', label: 'Agent' },
      ],
      // However slow the machine is, the second end comes too soon after the first. VI: Máy chậm tới đâu thì lần chết thứ hai vẫn là quá sớm sau lần đầu.
      env: { FLOWIE_CLAUDE_PATH: join(APP, 'test', 'fixtures', 'fake-claude.mjs'), FLOWIE_DAEMON_AGAIN_MS: '600000' },
      settings: { usage: { claude: false, codex: false, antigravity: false, show: 'used' } },
      make: async (repository, git) => {
         await writeFile(join(repository, 'readme.md'), '# Read me\n');
         git('add', '-A');
         git('commit', '-q', '-m', 'first');
      },
   });
   pane = work.pane;
   pane.setDefaultTimeout(15_000);
   await until('the shell', async () => (await screen()).includes('checkout'), 60_000);
});
after(() => work?.end());

test('the window says by itself that the sessions stopped, and nothing cut off reads as finished', async () => {
   await tile(0).locator('.xterm-screen').click({ position: { x: 20, y: 40 } });
   await pane.keyboard.type(process.platform === 'win32' ? 'for($i=0;;$i++){ "tick $i"; Start-Sleep -Milliseconds 300 }' : 'i=0; while true; do echo tick $i; i=$((i+1)); sleep 0.3; done');
   await pane.keyboard.press('Enter');
   await until('it runs', async () => /tick 2/.test(await screen()));
   // A turn that did finish comes first: its end must not be taken for the end of the one cut off.
   // VI: Trước đó có một lượt đã xong thật: phần kết của nó không được bị hiểu là phần kết của lượt bị ngắt.
   await tile(1).locator('[data-chat-input]').fill('hello');
   await tile(1).locator('[data-chat-input]').press('Enter');
   await until('the first turn is over', async () => /Echo: hello/.test(await tile(1).innerText()) && (await chip().getAttribute('data-chat-status')) === 'done');
   // The window reads its chats again late, so what the new daemon says of them comes first.
   // VI: Cửa sổ đọc lại các chat muộn, nên điều daemon mới nói về chúng tới trước.
   await work.app.evaluate(({ webContents }) => {
      const view = webContents.getAllWebContents().find((one) => one.getURL().endsWith('ai.html'));
      const send = view.send.bind(view);
      view.send = (channel, ...values) => (channel === 'ai:resync' ? void setTimeout(() => send(channel, ...values), 1500) : send(channel, ...values));
   });
   await tile(1).locator('[data-chat-input]').fill('a slow answer');
   await tile(1).locator('[data-chat-input]').press('Enter');
   await tile(1).getByText(/word3/).waitFor();
   // An agent in a terminal, in the middle of its turn, as its hooks report it. VI: Một agent trong terminal, đang giữa lượt, như hook của nó báo.
   await work.app.evaluate(({ webContents }, worktreeId) => {
      const now = Date.now();
      webContents.getAllWebContents().find((one) => one.getURL().endsWith('ai.html'))
         .send('ai:agent:status', { paneKey: 'tab-2:main', tabId: 'tab-2', worktreeId, agent: 'claude', state: 'working', title: 'Fix the login', stateStartedAt: now, updatedAt: now });
   }, work.worktreeId);
   await until('all three at work', async () => (await chip().getAttribute('data-chat-status')) === 'working' && (await row(2).getAttribute('data-state')) === 'working');

   const { pid } = await daemonInfo(work.profile);
   const at = Date.now();
   process.kill(pid, 'SIGKILL');
   // Nothing is pressed from here on. VI: Từ đây không bấm gì.
   // The person is to be told within 10 s (FDS Developer mode). Most of that is the start of a new daemon, which took a busy machine of GitHub
   // over 10 s, so the whole gets 30 s here. The window's own part is measured by itself: it says it as soon as that daemon answers.
   // VI: Người dùng phải được báo trong 10 giây (FDS Developer mode). Phần lớn là lúc daemon mới khởi động, có lần mất hơn 10 giây trên máy GitHub
   // VI: đang bận, nên ở đây cả quãng được 30 giây. Phần của riêng cửa sổ được đo riêng: nó báo ngay khi daemon đó trả lời.
   let up;
   await Promise.all([
      until('a new daemon that answers', async () => (await daemonInfo(work.profile)).pid !== pid && callDaemon(work.profile, work.app, 'flow.rooms').then(() => (up = Date.now()), () => false), 30_000),
      notice().waitFor({ timeout: 30_000 }),
   ]);
   const told = Date.now();
   console.log(`# ${told - at > 10_000 ? 'WARNING, over the 10 s of the FDS: ' : ''}told after ${told - at} ms, a new daemon answered after ${up - at} ms`);
   assert.ok(told - at < 30_000, `told after ${told - at} ms`);
   assert.ok(told - up < 3000, `told ${told - up} ms after the new daemon answered`);
   await tile(1).getByText('Interrupted', { exact: true }).waitFor();
   await tile(1).getByText(CUT).waitFor();
   assert.equal(await tile(1).locator('[data-working-for]').count(), 0);
   await tile(0).getByText('This terminal’s earlier session stopped').waitFor();
   for (const id of [1, 2]) await row(id).getByText('Interrupted', { exact: true }).waitFor();
   const left = await results();
   assert.deepEqual(left.map(({ tabId, kind, detail }) => [tabId, kind, detail]).sort(), [['tab-1', 'failed', CUT], ['tab-2', 'failed', CUT]]);
   await until('the new prompt', async () => (await screen()).includes('checkout'));
   await shot('app');

   // The strip goes with the first command. VI: Dòng báo mất đi khi chạy lệnh đầu tiên.
   await tile(0).locator('.xterm-screen').click({ position: { x: 20, y: 40 } });
   await pane.keyboard.type('echo again');
   await pane.keyboard.press('Enter');
   await until('no strip', async () => (await tile(0).locator('[data-ended]').count()) === 0);
   assert.equal(await tile(2).locator('[data-ended]').count(), 1);
});

test('a second end within a minute is told at once too, and the next key starts the sessions again', async () => {
   await tile(1).locator('[data-chat-input]').fill('one more slow answer');
   await tile(1).locator('[data-chat-input]').press('Enter');
   await until('it writes', async () => (await chip().getAttribute('data-chat-status')) === 'working' && /one more slow answer[^]*word3/.test(await tile(1).innerText()));
   const { pid } = await daemonInfo(work.profile);
   process.kill(pid, 'SIGKILL');
   await pane.getByText('They stopped twice within a minute').waitFor();
   await until('nothing still counts', async () => (await tile(1).locator('[data-working-for]').count()) === 0 && (await chip().innerText()) === 'Interrupted');
   await row(1).getByText('Interrupted', { exact: true }).waitFor();
   assert.equal((await results()).find(({ tabId }) => tabId === 'tab-1').detail, CUT);
   await shot('twice');
   await tile(0).locator('.xterm-screen').click({ position: { x: 20, y: 40 } });
   await pane.keyboard.type('echo back');
   await until('a new daemon', async () => (await daemonInfo(work.profile)).pid !== pid);
   await until('the turn is cut off in the file too', async () => (await tile(1).getByText(CUT).count()) === 2);
});

test('after a quit the turn still reads as interrupted, and nothing says that sessions stopped', async () => {
   await work.app.evaluate(({ dialog }) => void (dialog.showMessageBoxSync = () => 0));
   await work.reopen();
   pane = work.pane;
   pane.setDefaultTimeout(15_000);
   await work.theme('light');
   await tile(1).getByText(CUT).last().waitFor();
   await until('the chip', async () => (await chip().innerText()) === 'Interrupted');
   assert.equal(await notice().count(), 0);
   assert.equal(await pane.locator('[data-ended]').count(), 0);
});
