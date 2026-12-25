// Group chats in the app (DTD-1874), with the fake Claude Code: a room made from the sidebar, bots calling each other with `@`
// under one post, Stop for the whole chain, a permission asked inside the room, a second conversation, the room's column, a
// restart, and deleting the room.
// VI: Group chat trong app (DTD-1874), với Claude Code giả: phòng tạo từ sidebar, các bot gọi nhau bằng `@` dưới một bài, dừng cả
// VI: chuỗi, hỏi quyền ngay trong phòng, cuộc trò chuyện thứ hai, cột của phòng, khởi động lại, và xoá phòng.
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { chmod, mkdir, mkdtemp, readFile, realpath, rm, writeFile } from 'node:fs/promises';
import { flowieServer } from './flowie-server.mjs';
import { tmpdir } from 'node:os';
import { delimiter, join } from 'node:path';
import { after, before, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { _electron } from '@playwright/test';
import { endApp, stopDaemon } from './stop-daemon.mjs';
import { freePort } from './free-port.mjs';
import { callDaemon, openColumn, until } from './wait.mjs';

const APP = fileURLToPath(new URL('..', import.meta.url)).slice(0, -1);
let PORT;
const FAKE = join(APP, 'test', 'fixtures', 'fake-claude.mjs');
const server = flowieServer();
let FLOWIE, home, profile, bin, app, pane, running;

const look = (scheme, lang) =>
   app.evaluate(({ webContents }, given) => webContents.getAllWebContents().find((one) => one.getURL().endsWith('ai.html')).send('app:theme', given), { scheme, lang });

async function launch() {
   app = await _electron.launch({
      args: [APP, `--user-data-dir=${profile}`],
      env: {
         ...process.env,
         FLOWIE_DESKTOP_URL: FLOWIE,
         FLOWIE_CLAUDE_PATH: FAKE,
         FAKE_CLAUDE_LOG: join(home, 'fake.log'),
         FLOWIE_MOBILE_PORT: String(PORT),
         FLOWIE_BOTS_DIR: join(home, 'bots'),
         FLOWIE_BOT_TICK_MS: '1000',
         // `claude --version` finds the stand-in first. VI: `claude --version` gặp bản giả trước.
         PATH: `${bin}${delimiter}${process.env.PATH}`,
      },
   });
   running = app.process();
   pane = await app.firstWindow();
   await pane.waitForURL('**/ai.html');
   await pane.waitForLoadState('domcontentloaded');
   pane.on('pageerror', (error) => console.log('[pane error]', error.message));
   await app.evaluate(({ BaseWindow }) => BaseWindow.getAllWindows().forEach((window) => window.setContentSize(1280, 800)));
   await look('dark', 'en');
}

async function quit() {
   // "Stop all and quit": these tests want every session to end with the app.
   // VI: "Dừng hết và thoát": các test này muốn mọi phiên kết thúc cùng app.
   await app.evaluate(({ dialog }) => void (dialog.showMessageBoxSync = () => 1));
   const ended = once(running, 'exit');
   await app.evaluate(({ app: electron }) => void setTimeout(() => electron.quit()));
   await ended;
}

before(async () => {
   PORT = await freePort();
   server.listen(0, '127.0.0.1');
   await once(server, 'listening');
   FLOWIE = `http://127.0.0.1:${server.address().port}/flowie`;
   home = await realpath(await mkdtemp(join(tmpdir(), 'flowie-bots-')));
   bin = join(home, 'bin');
   await mkdir(bin);
   if (process.platform === 'win32') {
      await writeFile(join(bin, 'claude.cmd'), `@node "${FAKE}" %*\r\n`);
   } else {
      await writeFile(join(bin, 'claude'), `#!/bin/sh\nexec node "${FAKE}" "$@"\n`);
      await chmod(join(bin, 'claude'), 0o755);
   }
   profile = join(home, 'profile');
   await mkdir(profile);
});

after(() => endApp({ profile, running, server, folder: home }));

const daemonCall = (method, ...args) => callDaemon(profile, app, method, ...args);


const daemonRooms = () => daemonCall('rooms.list');
const rules = (list) => writeFile(join(home, 'fake.log.rooms.json'), JSON.stringify(list));
const page = () => pane.locator('[data-room-page]');
const posts = () => pane.locator('[data-room-posts]');
const box = () => pane.locator('[data-room-box]');
const column = () => pane.locator('[data-room-column]');
const post = async (text) => {
   await box().fill(text);
   await box().press('Enter');
   // Enter picks a name while the list of names is open. VI: Enter chọn tên khi danh sách tên đang mở.
   if (await box().inputValue()) await box().press('Enter');
};
const heard = async () => (await readFile(join(home, 'fake.log'), 'utf8')).split('\n').filter((line) => line.startsWith('room ')).map((line) => JSON.parse(line.slice(5)));
const shot = async (name) => {
   if (!process.env.FLOWIE_SHOTS) return;
   await look('light', 'vi');
   await pane.waitForTimeout(400);
   await pane.screenshot({ path: join(process.env.FLOWIE_SHOTS, `${name}.png`) });
   await look('dark', 'en');
};
const bots = {};
const row = (name) => pane.locator(`[data-room-row="${name}"]`);
const tabs = () => page().locator('[data-room-tab]');
const closed = () => pane.locator('[data-room-closed]');
const history = () => page().getByRole('button', { name: 'History', exact: true }).first().click();
const closeTab = async (text) => {
   const tab = tabs().filter({ hasText: text }).locator('xpath=..');
   await tab.hover();
   await tab.getByRole('button', { name: 'Close conversation' }).click();
};

test('a room is made from the sidebar, and one post goes from bot to bot by `@` until it is stopped', async () => {
   await launch();
   for (const [name, permissionMode] of [['Nunu', 'default'], ['Mimi', 'bypassPermissions'], ['Ben', 'bypassPermissions'], ['Ann', 'default']]) {
      bots[name] = await daemonCall('bots.create', { name, agent: 'claude', permissionMode });
   }
   await pane.locator('[data-bot-row="Ann"]').waitFor();
   await rules([
      { on: 'covers the chat', say: 'The width is worked out when the app opens. I fixed it in the worktree **fix-narrow**.\n\n@Ben run the tests again, mind the 944 px window.' },
      { on: 'run the tests again', say: 'The new tests pass 5/5. @Mimi write the changelog line for this fix.' },
      { on: 'changelog line', running: 'git log --oneline' },
   ]);
   await pane.locator('[data-bots] button[aria-label="New bot or group"]').click();
   await pane.getByRole('button', { name: 'New group chat', exact: true }).press('Enter');
   const dialog = pane.locator('[data-new-room]');
   const create = dialog.getByRole('button', { name: 'Create room' });
   await dialog.locator('[data-room-name]').fill('Release 0.33');
   await dialog.locator('[data-room-pick="Nunu"] input').check();
   assert.equal(await create.isDisabled(), true, 'a room needs two bots');
   await dialog.locator('[data-room-pick="Mimi"] input').check();
   await dialog.locator('[data-room-pick="Ben"] input').check();
   await shot('room-new');
   await create.click();
   await page().waitFor();
   assert.equal(await page().getAttribute('data-room-page'), 'Release 0.33');
   await openColumn(pane);
   assert.equal(await column().locator('[data-room-member]').count(), 3);

   // A name is picked from the list that `@` opens. VI: Tên được chọn từ danh sách mà `@` mở ra.
   await box().pressSequentially('@nu');
   await pane.locator('[data-room-mention="Nunu"]').waitFor();
   assert.equal(await pane.locator('[data-room-mention]').count(), 1);
   await box().press('Enter');
   assert.equal(await box().inputValue(), '@Nunu ');
   await box().pressSequentially('the right column covers the chat in a narrow window. Fix it, then ask someone to check.');
   await box().press('Enter');
   await posts().locator('[data-room-working="Mimi"]').getByText('git log --oneline').waitFor();
   assert.equal(await box().inputValue(), '');
   assert.deepEqual(await posts().locator('[data-room-post]').evaluateAll((all) => all.map((one) => one.dataset.roomPost)), ['Nunu', 'Ben']);
   assert.deepEqual(await posts().locator('[data-mention]').allInnerTexts(), ['@Nunu', '@Ben', '@Mimi']);
   assert.deepEqual(await posts().locator('[data-room-woke]').allInnerTexts(), ['Woke Ben', 'Woke Mimi']);
   assert.equal(await posts().locator('[data-room-post="Nunu"] strong').innerText(), 'fix-narrow');
   await posts().locator('[data-room-chain]').getByText('3 bots took part · 2 / 5 hand-overs').waitFor();
   await pane.locator('[data-room-row="Release 0.33"]').getByText('Mimi working').waitFor();
   await shot('room-chain');

   await posts().getByRole('button', { name: 'Stop all' }).click();
   await posts().locator('[data-room-stopped]').getByText('You stopped this. Mimi will not go on with it.').waitFor();
   await posts().locator('[data-room-chain]').getByText('Stopped · 2 / 5 hand-overs').waitFor();
   await posts().locator('[data-room-working]').waitFor({ state: 'detached' });
   assert.equal(await posts().getByRole('button', { name: 'Stop all' }).count(), 0);
   assert.equal(await posts().locator('[data-room-post]').count(), 2, 'a stopped turn posts nothing');
   await shot('room-stopped');
   // Each member heard one post, in a session of its own, and no Home Chat was used.
   // VI: Mỗi thành viên nghe một bài, trong phiên riêng, và không Home Chat nào bị dùng.
   const all = await heard();
   assert.equal(all.length, 3);
   assert.equal(new Set(all.map(({ session }) => session)).size, 3);
   assert.match(all[1].prompt, /<<< Your owner\n@Nunu the right column covers the chat[^\n]*check\.\n>>>/);
   assert.match(all[2].prompt, /<<< Nunu\nThe width is worked out[\s\S]*What Ben asks of you\.[^\n]*\nThe new tests pass 5\/5/);
});

test('a permission is asked and answered inside the room, and a bot nobody woke stays quiet', async () => {
   await rules([{ on: 'deploy', command: 'flowie-deploy dev', say: 'Deployed.' }]);
   await post('Please deploy dev');
   const working = posts().locator('[data-room-working="Nunu"]');
   await working.getByText('Waiting for your approval').waitFor();
   await pane.locator('[data-room-row="Release 0.33"]').getByText('Nunu needs your approval').waitFor();
   await shot('room-approval');
   await working.getByRole('button', { name: /^Allow/ }).first().click();
   await posts().locator('[data-room-post="Nunu"]').getByText('Deployed.').waitFor();
   assert.equal((await heard()).length, 4, 'only Nunu, the first member, was woken');
});

test('another conversation has sessions of its own; the column changes who answers and who is in the room', async () => {
   await rules([]);
   await page().getByRole('button', { name: 'New conversation' }).click();
   await until('the second tab', async () => (await page().locator('[data-room-tab]').count()) === 2);
   await posts().getByText('Message the room to start').waitFor();
   await column().locator('[data-room-answers="all"]').click();
   await until('every member answers', async () => (await daemonRooms())[0].answers === 'all');
   await post('Release notes');
   for (const name of ['Nunu', 'Mimi', 'Ben']) await posts().locator(`[data-room-post="${name}"]`).getByText('Heard: Release notes').waitFor();
   const all = await heard();
   assert.equal(new Set(all.map(({ session }) => session)).size, 6);
   await page().locator('[data-room-tab]').getByText('Release notes').waitFor();
   assert.equal(await pane.locator('[data-room-talk]').count(), 2);

   await box().locator('xpath=../..').locator('[data-room-who]').click();
   await pane.getByRole('button', { name: /^(Ben ?)?Ben$/ }).click();
   await column().locator('[data-room-one="Ben"][aria-pressed="true"]').waitFor();
   await column().locator('[data-room-member="Mimi"]').getByRole('button', { name: 'Options for Mimi' }).click();
   await pane.getByRole('button', { name: 'Remove from the room' }).click();
   await column().locator('[data-room-member="Mimi"]').waitFor({ state: 'detached' });
   await column().locator('[data-room-add]').click();
   await column().getByRole('button', { name: /^(Ann ?)?Ann$/ }).click();
   await column().locator('[data-room-member="Ann"]').waitFor();
   await column().getByRole('button', { name: 'Room options' }).click();
   await column().getByRole('button', { name: 'Rename' }).click();
   await column().getByLabel('Room name').fill('Ship it');
   await column().getByLabel('Room name').press('Enter');
   await pane.locator('[data-room-row="Ship it"]').waitFor();
   const [room] = await daemonRooms();
   assert.deepEqual([room.members, room.answers, room.one], [[bots.Nunu.id, bots.Ben.id, bots.Ann.id], 'one', bots.Ben.id]);
   // Mimi keeps its Home Chat. VI: Mimi giữ Home Chat của mình.
   const mimi = (await daemonCall('bots.list')).find(({ name }) => name === 'Mimi');
   assert.deepEqual(mimi.chats.filter(({ ended }) => !ended).map(({ kind }) => kind), ['home']);
});

test('after a restart the room is there, says whose turn was cut off, and goes on in the same sessions', async () => {
   await rules([{ on: 'long check', running: 'pnpm test' }]);
   await post('Start the long check');
   await posts().locator('[data-room-working="Ben"]').getByText('pnpm test').waitFor();
   const before = (await heard()).at(-1);
   await quit();
   // The daemon must be gone too, or nothing was restarted. VI: Daemon cũng phải tắt, nếu không thì chưa có gì khởi động lại.
   await until('the daemon ended', async () => !(await readFile(join(profile, 'daemon.json'), 'utf8').catch(() => '')));
   await launch();
   await pane.locator('[data-room-row="Ship it"]').click();
   await posts().locator('[data-room-cut]').getByText('Flowie restarted while Ben was at work.').waitFor();
   assert.equal(await posts().locator('[data-room-working]').count(), 0);
   await rules([]);
   await post('Go on');
   await posts().locator('[data-room-post="Ben"]').getByText('Heard: Go on').waitFor();
   const last = (await heard()).at(-1);
   assert.deepEqual([last.session, last.resumed], [before.session, true]);
});

test('a closed conversation keeps its posts: from the sidebar, after a restart and from the history list', async () => {
   await history();
   await pane.getByText('No closed conversations yet.').waitFor();
   await history();
   const sessions = (await heard()).length;
   await closeTab('Release notes');
   await closeTab('right column');
   await until('no tab is left, and none is added', async () => (await tabs().count()) === 0);
   await row('Ship it').getByText('Ben: Heard: Go on').waitFor();
   assert.equal(await pane.locator('[data-room-talk]').count(), 0);
   await page().getByText('No conversation is open').waitFor();
   assert.equal(await box().count(), 0);
   await shot('room-closed');

   await row('Ship it').click();
   await posts().locator('[data-room-post="Ben"]').getByText('Heard: Go on').waitFor();
   assert.equal(await tabs().count(), 1);
   await closeTab('Release notes');
   await until('the tab is closed', async () => (await tabs().count()) === 0);
   await quit();
   // Nothing is at work, so quitting leaves the daemon: it is ended here. VI: Không có gì đang chạy nên thoát app vẫn để daemon: dừng nó ở đây.
   stopDaemon(profile);
   await launch();
   await row('Ship it').getByText('Ben: Heard: Go on').waitFor();
   await row('Ship it').click();
   await posts().locator('[data-room-post="Ben"]').getByText('Heard: Go on').waitFor();

   await history();
   assert.equal(await closed().count(), 1);
   await closed().getByRole('button', { name: /^the right column/ }).click();
   await posts().locator('[data-room-post="Nunu"]').getByText('Deployed.').waitFor();
   assert.equal(await tabs().count(), 2);
   await history();
   await pane.getByText('No closed conversations yet.').waitFor();
   await history();
   assert.equal((await heard()).length, sessions, 'reopening gives no turns');
});

test('a closed conversation is deleted only after a yes', async () => {
   await closeTab('right column');
   await history();
   const ask = async () => {
      await closed().first().hover();
      await closed().first().getByRole('button', { name: 'Delete conversation' }).click();
      return pane.getByRole('alertdialog');
   };
   // The keyboard on a row shows its bin, and Tab then Enter asks the same question.
   // VI: Bàn phím đứng ở một hàng thì hiện thùng rác của hàng, rồi Tab và Enter hỏi cùng câu đó.
   const bin = closed().first().getByRole('button', { name: 'Delete conversation' });
   await pane.mouse.move(0, 0);
   assert.equal(await bin.evaluate((node) => getComputedStyle(node).opacity), '0');
   await closed().first().locator('button').first().focus();
   await until('the bin shows', async () => (await bin.evaluate((node) => getComputedStyle(node).opacity)) === '1');
   await pane.keyboard.press('Tab');
   await pane.keyboard.press('Enter');
   await pane.getByRole('alertdialog').getByRole('button', { name: 'Cancel' }).click();
   await history();
   let dialog = await ask();
   await dialog.getByText(/Delete the conversation “.*” for good\?/).waitFor();
   await shot('room-delete');
   await dialog.getByRole('button', { name: 'Cancel' }).click();
   assert.equal((await daemonRooms())[0].talks.length, 2);
   await history();
   dialog = await ask();
   await dialog.getByRole('button', { name: 'Delete', exact: true }).click();
   await until('it is gone', async () => (await daemonRooms())[0].talks.length === 1);
});

test('closing while a bot works asks first, and then stops it', async () => {
   await rules([{ on: 'slow job', running: 'pnpm test' }]);
   await post('Start the slow job');
   await posts().locator('[data-room-working="Ben"]').getByText('pnpm test').waitFor();
   pane.once('dialog', (dialog) => void dialog.dismiss());
   await closeTab('Release notes');
   assert.equal(await tabs().count(), 1);
   pane.once('dialog', (dialog) => void dialog.accept());
   await closeTab('Release notes');
   await until('the bot stopped', async () => (await daemonRooms())[0].talks.every(({ ended, busy }) => ended && !busy.length));
   await until('the page shows it too', async () => (await tabs().count()) === 0);
   await rules([]);
   await row('Ship it').click();
   await posts().getByText('Start the slow job').waitFor();
   assert.equal(await posts().locator('[data-room-working]').count(), 0);
});

const working = (name) => posts().locator(`[data-room-working="${name}"]`);
const worked = (name) => posts().locator(`[data-room-post="${name}"] [data-room-worked]`);
// Where the posts are scrolled to. VI: Danh sách bài đang cuộn tới đâu.
const scrolled = () => posts().evaluate((at) => ({ top: at.scrollTop, height: at.scrollHeight, left: at.scrollHeight - at.scrollTop - at.clientHeight }));
// The fold is opened, shows the steps and not the post's words again, and is closed. VI: Mở phần gấp, thấy các bước mà không lặp lại lời của bài, rồi đóng lại.
const unfold = async () => {
   const nunu = posts().locator('[data-room-post="Nunu"]');
   await until('the folded line', async () => /^Worked for \d+s$/.test(await worked('Nunu').innerText()));
   assert.equal(await nunu.getByText('Looking first.').count(), 0);
   await worked('Nunu').click();
   await nunu.getByText('Looking first.').waitFor();
   await nunu.locator('[data-steps]').getByText('Ran 3 commands').waitFor();
   await nunu.locator('[data-steps]').getByText('1 failed').waitFor();
   assert.equal(await nunu.getByText('The build is fine').count(), 1);
   await worked('Nunu').click();
   await nunu.getByText('Looking first.').waitFor({ state: 'detached' });
};

test('a bot at work shows its steps, its time and its answer as it is written, then folds them into one line', async () => {
   const [{ id }] = await daemonRooms();
   await daemonCall('rooms.update', id, { answers: 'mentioned' });
   await rules([
      { on: 'check the build', steps: [{ say: 'Looking first.' }, { run: 'npm run lint' }, { run: 'npm test', failed: true }, { run: 'npm run build', ms: 3000 }], slow: 400, say: 'The build is fine and one of the tests fails.' },
   ]);
   await page().getByRole('button', { name: 'New conversation' }).click();
   await posts().getByText('Message the room to start').waitFor();
   await post('@Nunu check the build');
   await working('Nunu').getByText('Looking first.').waitFor();
   await working('Nunu').locator('[data-steps]').getByText('npm run build').waitFor();
   await working('Nunu').getByText('Running 3 commands').waitFor();
   const time = () => working('Nunu').locator('[data-working-for]').innerText();
   const first = await time();
   assert.match(first, /^Working for \d+s$/);
   await until('the time goes on', async () => (await time()) !== first);

   const answer = working('Nunu').getByText(/^The build/);
   await answer.waitFor();
   const start = await answer.innerText();
   await until('the answer grows', async () => (await answer.innerText()).length > start.length);
   assert.equal(await posts().locator('[data-room-post]').count(), 0, 'the turn has not ended');
   await posts().locator('[data-room-post="Nunu"]').getByText('The build is fine and one of the tests fails.').waitFor();
   assert.equal(await working('Nunu').count(), 0);
   await unfold();

   await post('@Ann hello');
   await posts().locator('[data-room-post="Ann"]').getByText('Heard: @Ann hello').waitFor();
   assert.equal(await worked('Ann').count(), 0, 'no steps, no line');
});

test('the folded steps open again after closing the conversation and after a restart, and say so once they are gone', async () => {
   const turns = (await heard()).length;
   await closeTab('check the build');
   await history();
   await closed().getByRole('button', { name: /^check the build/ }).click();
   await unfold();
   await quit();
   stopDaemon(profile);
   await launch();
   await row('Ship it').click();
   await unfold();
   assert.equal((await heard()).length, turns, 'reading steps gives no turns');

   const [{ id, talks }] = await daemonRooms();
   const talk = talks.find(({ title }) => title === 'check the build');
   const old = (await daemonCall('rooms.posts', id, talk.id)).find(({ name }) => name === 'Nunu');
   await rm(join(profile, 'ai-chats', `${old.chatId}.json`));
   await worked('Nunu').click();
   await posts().getByText('These steps are no longer kept.').waitFor();
   await shot('room-steps-gone');
});

test('new steps keep the end in view only for a reader who is there', async () => {
   const story = Array.from({ length: 60 }, (_, at) => `Part ${at} of it.`).join('\n\n');
   await rules([{ on: 'long job', running: 'pnpm test' }, { on: 'story', slow: 30, say: story }]);
   await post('@Ben start the long job');
   await working('Ben').getByText('pnpm test').waitFor();
   await post('@Ann tell the story');
   await until('the answer is longer than the page', async () => (await scrolled()).top > 200);
   assert.equal(await working('Ann').count(), 1);
   assert.ok((await scrolled()).left < 40, 'the end is in view');
   await posts().hover();
   await pane.mouse.wheel(0, -150);
   await until('the reader scrolled up', async () => (await scrolled()).left >= 100);
   const before = await scrolled();
   await until('more was written', async () => (await scrolled()).height > before.height + 100);
   assert.equal((await scrolled()).top, before.top);
   await posts().locator('[data-room-post="Ann"]').getByText('Part 59 of it.').waitFor();
});

test("a bot's page says in which rooms it is at work, and leads to its running part", async () => {
   await posts().evaluate((at) => at.scrollTo({ top: at.scrollHeight }));
   const box = await working('Ben').boundingBox();
   assert.ok(box.y < 0, 'the running part is far above the end');
   const second = await daemonCall('rooms.create', { name: 'Night shift', members: [bots.Ben.id, bots.Mimi.id], answers: 'mentioned' });
   await daemonCall('rooms.post', second.id, second.talks[0].id, '@Ben another long job');
   await pane.locator('[data-bot-row="Ben"]').click();
   const lines = pane.locator('[data-bot-in-room]');
   await until('a line for each room', async () => (await lines.count()) === 2);
   assert.deepEqual((await lines.allInnerTexts()).sort(), ['Working in Night shift', 'Working in Ship it']);
   await shot('bot-in-rooms');
   await pane.locator('[data-bot-in-room="Ship it"]').click();
   assert.equal(await page().getAttribute('data-room-page'), 'Ship it');
   const list = await posts().boundingBox();
   await until('its running part is in view', async () => {
      const part = await working('Ben').boundingBox();
      return part && part.y >= list.y - 1 && part.y < list.y + 200;
   });
   assert.ok((await scrolled()).left > 200, 'not at the end of the page');
   // Two tiles are in sight, so the column lies over the posts. VI: Có hai ô đang hiện, nên cột nằm đè lên các bài.
   await pane.keyboard.press('Control+l');
   await column().waitFor({ state: 'detached' });
   await posts().getByRole('button', { name: 'Stop all' }).click();
   await working('Ben').waitFor({ state: 'detached' });
   await pane.locator('[data-bot-row="Ben"]').click();
   await until('only the other room is left', async () => (await lines.allInnerTexts()).join() === 'Working in Night shift');
   await daemonCall('rooms.remove', second.id);
   await until('no line is left', async () => (await lines.count()) === 0);
   await row('Ship it').click();
});

test('deleting the room ends its chats and leaves the bots', async () => {
   let asked;
   pane.once('dialog', (dialog) => {
      asked = dialog.message();
      void dialog.accept();
   });
   await openColumn(pane);
   await column().getByRole('button', { name: 'Delete room...' }).click();
   await pane.locator('[data-room-row]').waitFor({ state: 'detached' });
   assert.match(asked, /Delete the room Ship it\? Its conversations are deleted/);
   assert.deepEqual(await daemonRooms(), []);
   const all = await daemonCall('bots.list');
   assert.equal(all.length, 4);
   assert.equal(all.every(({ chats }) => chats.filter(({ ended }) => !ended).every(({ kind }) => kind === 'home')), true);
   await pane.locator('[data-bot-row="Ben"]').waitFor();
});
