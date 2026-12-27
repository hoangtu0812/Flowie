// The first start after bots and group chats were taken out (DTD-2124), on a computer that had them, in the real app: the tiles that
// showed them are the chats they showed, nothing is broken or empty, nothing speaks of bots, an old chat is found in the history of
// sessions and goes on in the bot's folder, and none of the files of the bots changes.
// VI: Lần mở đầu tiên sau khi bỏ bot và group chat (DTD-2124), trên máy từng có chúng, trong app thật: các ô từng hiện chúng thành chat
// VI: chúng đang hiện, không gì hỏng hay trống, không chỗ nào nhắc tới bot, chat cũ tìm được trong Lịch sử phiên và đi tiếp trong thư mục
// VI: của bot, và không file nào của bot bị đổi.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdir, mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import { homedir, tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, test } from 'node:test';
import { claudeOnPath, openWorkspaceApp } from './workspace-app.mjs';
import { goToDesk, until } from './wait.mjs';

const KEY = process.platform === 'darwin' ? 'Meta' : 'Control';
const id = (number) => `50000000-0000-4000-8000-00000000000${number}`;
const [HOME, SIDE, TALK, COSTS] = [id(1), id(2), id(3), id(4)];
let work, pane, bin, botHome, kept;
const chat = (chatId) => pane.locator(`[data-chat="${chatId}"]:visible`);
const row = (name) => pane.locator('[data-history-session]', { hasText: name });
// Nothing on the page speaks of bots, but for the folder one had. VI: Không chỗ nào trên trang nhắc tới bot, trừ thư mục bot từng có.
const noBots = async () => assert.deepEqual((await pane.evaluate(() => document.body.innerText + [...document.querySelectorAll('[aria-label], [title], [placeholder]')].map((one) => `${one.ariaLabel} ${one.title} ${one.placeholder}`).join(' '))).match(/.{0,40}(?<![\\/])\bbots?\b.{0,40}/gi), null);
const tiles = () => pane.locator('[data-tile]:visible');
const errors = [];

// Every file the bots left, with what is in it. VI: Mọi file bot để lại, cùng nội dung của nó.
async function files() {
   const own = await readdir(join(work.folder, 'bots'), { recursive: true, withFileTypes: true });
   const all = [join(work.profile, 'bots.json'), join(work.profile, 'rooms.json'), ...own.filter((one) => one.isFile()).map((one) => join(one.parentPath, one.name))];
   return Object.fromEntries(await Promise.all(all.sort().map(async (file) => [file, createHash('sha256').update(await readFile(file)).digest('hex')])));
}
async function shots(name) {
   if (!process.env.FLOWIE_SHOTS) return;
   for (const [scheme, lang] of [['light', 'en'], ['dark', 'vi'], ['light', 'vi'], ['dark', 'en']]) {
      await work.theme(scheme, lang);
      await pane.waitForTimeout(500);
      await work.shot(`old-bots-${name}-${scheme}-${lang}`);
   }
   await work.theme('light');
   await until('English again', () => pane.evaluate(() => document.documentElement.lang === 'en'));
}
async function say(chatId, text) {
   await chat(chatId).locator('[data-chat-input]').fill(text);
   await chat(chatId).locator('[data-chat-input]').press('Enter');
}

before(async () => {
   bin = await mkdtemp(join(tmpdir(), 'flowie-old-bots-'));
   work = await openWorkspaceApp({
      env: { ...(await claudeOnPath(bin)), FLOWIE_HISTORY_HOME: join(bin, 'home') },
      make: async (repository, git) => {
         await writeFile(join(repository, 'readme.md'), '# Read me\n');
         git('add', '-A');
         git('commit', '-q', '-m', 'first');
      },
      seed: async (profile, worktreeId) => {
         botHome = join(profile, '..', 'bots', 'ann');
         await Promise.all([botHome, join(profile, 'ai-chats')].map((dir) => mkdir(dir, { recursive: true })));
         await writeFile(join(botHome, 'SOUL.md'), '# Ann\n');
         const json = (file, data) => writeFile(join(profile, file), JSON.stringify(data));
         const look = { on: false, every: '4h', weekdaysOnly: false, focus: '', failures: 0 };
         await json('bots.json', {
            bots: [
               { id: 'ann', name: 'Ann', folder: 'ann', agent: 'claude', active: true, homeChatId: HOME, createdAt: 1, homeTurns: 3, itemsStaleDays: 7, look, tidy: { on: false, at: '02:00', failures: 0 },
                  chats: [{ chatId: HOME, title: 'Home', kind: 'home', createdAt: 1 }, { chatId: SIDE, title: 'Release notes', kind: 'chat', createdAt: 2 }, { chatId: COSTS, title: 'The costs', kind: 'chat', createdAt: 3 }] },
            ],
            items: [{ botId: 'ann', number: 1, title: 'Choose the date', status: 'needs_you', ask: 'Which date?', options: [], questions: [{ text: 'Which date?', options: [] }], askedAt: 1, comments: [], createdAt: 1, updatedAt: 1 }],
         });
         await json('rooms.json', {
            rooms: [{ id: 'team', name: 'Team', members: ['ann'], createdAt: 1, talks: [{ id: TALK, title: 'The menu', createdAt: 1, posts: [
               { id: 'p1', at: Date.now() - 60_000, text: 'fix the menu' },
               { id: 'p2', at: Date.now() - 50_000, botId: 'ann', name: 'Ann', text: 'The menu is fixed.' },
            ] }] }],
         });
         for (const [chatId, asked, answer] of [[HOME, 'hello Ann', 'Hello from the home chat.'], [SIDE, 'write the notes', 'The notes are written.'], [COSTS, 'add up the costs', 'A worker is on it.']]) {
            await json(join('ai-chats', `${chatId}.json`), { chatId, worktreeId: 'bot::ann', agent: 'claude', permissionMode: 'default', started: false,
               records: [{ kind: 'user', id: `${chatId}-1`, text: asked, at: 1 }, { kind: 'text', id: `${chatId}-2`, text: answer, done: true }, { kind: 'turn', id: `${chatId}-3`, ms: 1000, isError: false, at: 2 }] });
         }
         // The group was opened once by a daemon of the version before, which saved it as an empty chat. VI: Nhóm từng được daemon của bản trước mở, và bị lưu thành một chat trống.
         await json(join('ai-chats', `${TALK}.json`), { chatId: TALK, worktreeId, agent: 'claude', permissionMode: 'default', started: false, records: [] });
         // A worker the bot's chat started, done while no tab showed that chat. VI: Worker mà chat của bot đã mở, xong lúc không tab nào hiện chat đó.
         await json('orchestration.json', {
            workers: [{ id: 'w-costs', name: 'costs-part', agent: 'claude', worktreeId, chatId: id(5), coordinator: `chat:${COSTS}`, coordinatorName: 'Claude Code', depth: 1, task: 'add up a part', status: 'settled', summary: 'The part is added up.', startedAt: Date.now() - 90_000, doneAt: Date.now() - 60_000 }],
            mail: [{ id: 'm-costs', to: `chat:${COSTS}`, from: 'w-costs', fromName: 'costs-part', type: 'done', text: 'The part is added up.', at: Date.now() - 60_000, wakes: true }],
            requests: {},
         });
         const saved = JSON.parse(await readFile(join(profile, 'ai-workspace.json'), 'utf8'));
         const tab = (name, contentType, more = {}) => ({ id: name, worktreeId, contentType, label: name, customLabel: null, createdAt: 1, ...more });
         saved.session = {
            activeWorktreeId: worktreeId,
            tabsByWorktree: { [worktreeId]: [tab('bot-tab', 'bot', { path: 'ann' }), tab('room-tab', 'room', { path: 'team', shown: TALK }), tab('board-tab', 'board', { path: 'ann' }), tab('git-tab', 'git')] },
            activeTabByWorktree: { [worktreeId]: 'bot-tab' },
         };
         await json('ai-workspace.json', saved);
      },
   });
   pane = work.pane;
   pane.setDefaultTimeout(20_000);
   pane.on('pageerror', (error) => errors.push(error.message));
   kept = await files();
});
after(async () => {
   await work?.end();
   await rm(bin, { recursive: true, force: true });
});

test('tiles of a bot and a group are the chats they showed, a board is gone, and nothing speaks of bots', async () => {
   await chat(HOME).getByText('Hello from the home chat.').waitFor();
   await chat(TALK).getByText('The menu is fixed.').waitFor();
   await until('three tiles', async () => (await tiles().count()) === 3);
   assert.deepEqual((await tiles().evaluateAll((all) => all.map((one) => one.dataset.tabKind))).sort(), ['agent-session', 'agent-session', 'git']);
   await noBots();
   await shots('first-start');
   // The question of a bot's item asks nobody any more. VI: Câu hỏi trong item của bot không còn hỏi ai nữa.
   assert.equal(await pane.locator('[data-reply-card]').count(), 0);
});

test('a click on what a worker told an old chat without a tab opens that chat, which gets the report', async () => {
   await pane.locator('[data-needs]', { hasText: 'costs-part' }).click();
   await chat(COSTS).getByText('A worker is on it.').waitFor();
   await until('it goes on', async () => (await chat(COSTS).locator('[data-turn-actions]').count()) > 0);
   assert.equal(await work.tab('Ann · The costs').count(), 1);
   // The list holds still under the pointer. VI: Danh sách đứng yên khi con trỏ ở trên nó.
   await chat(COSTS).hover();
   await until('nothing waits', async () => (await pane.locator('[data-needs]', { hasText: 'costs-part' }).count()) === 0);
   await work.shot('old-bots-worker');
});

test('on the shared desk the history of sessions finds an old chat by its name, once, and it goes on in its bot’s folder', async () => {
   await goToDesk(pane, 'Shared desk');
   await pane.keyboard.press(`${KEY}+l`);
   await pane.locator('[data-session-history]').waitFor();
   await row('Ann · Release notes').waitFor();
   await row('Team · The menu').waitFor();
   await shots('history');
   await pane.locator('[data-session-history] input').fill('release');
   await until('that one alone', async () => (await pane.locator('[data-history-session]').count()) === 1);
   await row('Ann · Release notes').click();
   await shots('history-open');
   await noBots();
   await pane.locator('[data-history-detail]').getByRole('button', { name: 'Open chat' }).click();
   await chat(SIDE).getByText('The notes are written.').waitFor();
   assert.equal(await work.tab('Ann · Release notes').count(), 1);
   await say(SIDE, 'where are you');
   await chat(SIDE).getByText(`In ${botHome.replaceAll('\\', '/')} now.`).waitFor();
   await shots('goes-on');
   await pane.keyboard.press(`${KEY}+l`);
   await until('the history is closed', async () => (await pane.locator('[data-session-history]').count()) === 0);
});

test('a command of an old chat runs in the folder that chat works in', async () => {
   await say(SIDE, 'show the commands');
   await chat(SIDE).getByText('Done.', { exact: true }).waitFor();
   await chat(SIDE).locator('[data-code-block]', { hasText: 'echo third >> order.txt' }).locator('[data-run-command]').click();
   const text = async () => (await readFile(join(botHome, 'order.txt')).catch(() => Buffer.alloc(0))).toString('utf8').replaceAll('\0', '');
   await until('the three lines in the bot’s folder', async () => /first\s+second\s+third/.test(await text()));
   await rm(join(botHome, 'order.txt'));
});

test('a group chat goes on as one chat whose agent has read what was said', async () => {
   await goToDesk(pane, 'Checkout');
   await say(TALK, 'say what you were given');
   await until('an answer', async () => (await chat(TALK).locator('[data-turn-actions]').count()) > 0);
   const journal = JSON.parse(await until('its own journal', () => readFile(join(work.profile, 'ai-chats', `${TALK}.json`), 'utf8').catch(() => '')));
   assert.ok(journal.records.some(({ text }) => text === '**Ann**\n\nThe menu is fixed.'));
   // Its tab is in a project, its agent is not, and the chat says where it works. VI: Tab của nó nằm trong một dự án, agent thì không, và chat nói rõ nó làm việc ở đâu.
   assert.equal(await chat(TALK).locator('[data-tile-facts]').getByTitle(homedir(), { exact: true }).count(), 1);
   await shots('group');
});

test('after a restart it stays so, and the palette leads to the history, where a group chat opens too', async () => {
   await work.reopen();
   pane = work.pane;
   pane.setDefaultTimeout(20_000);
   pane.on('pageerror', (error) => errors.push(error.message));
   await chat(HOME).getByText('Hello from the home chat.').waitFor();
   await noBots();
   await pane.keyboard.press(`${KEY}+k`);
   await pane.locator('[role=dialog] input').fill('bot');
   await until('no command for bots', async () => !/\bbots?\b/i.test((await pane.locator('[role=dialog] [role=option]').allInnerTexts()).join(' ')));
   await pane.locator('[role=dialog] input').fill('old chats');
   await pane.locator('[role=dialog] [role=option]').first().click();
   await pane.locator('[data-session-history]').getByRole('button', { name: 'All', exact: true }).click();
   await row('Team · The menu').click();
   await pane.locator('[data-history-detail]').getByText('The menu is fixed.').first().waitFor();
   await pane.locator('[data-history-detail]').getByRole('button', { name: 'Open chat' }).click();
   await chat(TALK).getByText('The menu is fixed.').first().waitFor();
   assert.equal(await work.tab('Team · The menu').count(), 1);
});

test('the palette finds the pages of the menus by the words of both languages', async () => {
   const places = { automations: '[data-automations]', phone: '[data-mobile-page]', theme: '[data-settings-page=appearance]', shortcuts: '[role=dialog]:has-text("Reopen closed tab")' };
   for (const [words, place] of [['automation', 'automations'], ['tự động', 'automations'], ['phone', 'phone'], ['điện thoại', 'phone'], ['theme', 'theme'], ['giao diện', 'theme'], ['shortcuts', 'shortcuts'], ['phím tắt', 'shortcuts'], ['phim tat', 'shortcuts']]) {
      await pane.keyboard.press(`${KEY}+k`);
      await pane.getByRole('combobox', { name: 'Command palette' }).fill(words);
      await pane.keyboard.press('Enter');
      await pane.getByRole('combobox', { name: 'Command palette' }).waitFor({ state: 'detached' });
      await pane.locator(places[place]).first().waitFor();
      if (place === 'shortcuts') await pane.keyboard.press('Escape');
   }
   // The history is found from a page that is no desk too. VI: Lịch sử phiên cũng tìm được từ một trang không phải bàn.
   await pane.keyboard.press(`${KEY}+k`);
   await pane.getByRole('combobox', { name: 'Command palette' }).fill('automations');
   await pane.keyboard.press('Enter');
   await pane.locator('[data-automations]').waitFor();
   await pane.keyboard.press(`${KEY}+k`);
   await pane.getByRole('combobox', { name: 'Command palette' }).fill('session history');
   await pane.locator('[role=dialog] [role=option]', { hasText: 'Session history' }).click();
   await pane.locator('[data-session-history]').waitFor();
   await pane.locator('[data-session-history]').getByRole('button', { name: 'All', exact: true }).click();
   await row('Ann · Release notes').click();
   await pane.locator('[data-history-detail]').getByRole('button', { name: 'Open chat' }).click();
   await chat(SIDE).getByText('The notes are written.').waitFor();
});

test('nothing the bots left was changed, moved or deleted, and the page had no error', async () => {
   assert.deepEqual(await files(), kept);
   assert.deepEqual(errors, []);
});
