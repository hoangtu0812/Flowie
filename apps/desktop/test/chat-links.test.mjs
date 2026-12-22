import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { once } from 'node:events';
import { mkdir, mkdtemp, realpath, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { after, before, test } from 'node:test';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { _electron } from '@playwright/test';
import { signedInServer } from './flowie-server.mjs';
import { freePort } from './free-port.mjs';
import { endApp } from './stop-daemon.mjs';
import { until } from './wait.mjs';

const APP = fileURLToPath(new URL('..', import.meta.url)).slice(0, -1);
const windows = process.platform === 'win32';
const server = signedInServer();
const worktreeChat = '10000000-0000-4000-8000-000000000001';
const botChat = '10000000-0000-4000-8000-000000000002';
const inline = (path) => '\x60' + path + '\x60';
const fileText = Array.from({ length: 100 }, (_, index) => 'Contents of row ' + (index + 1)).join('\n');
const chat = (pane, id) => pane.locator('[data-chat="' + id + '"]');
let app, pane, profile, folder, repository, botHome, pptx, pdf, legacy, script, missing, knownUrl;

async function saveJson(path, data) {
   await writeFile(path, JSON.stringify(data));
}

// Saved workspace and chat journals let the real pane and daemon render replies without starting an agent.
// VI: Dữ liệu workspace và nhật ký chat đã lưu cho phép pane và daemon thật hiển thị phản hồi mà không chạy agent.
before(async () => {
   server.listen(0, '127.0.0.1');
   await once(server, 'listening');
   const flowie = 'http://127.0.0.1:' + server.address().port + '/flowie';
   knownUrl = new URL('/other', flowie).href;
   folder = await realpath(await mkdtemp(join(tmpdir(), 'flowie-chat-links-')));
   repository = join(folder, 'checkout');
   profile = join(folder, 'profile');
   const bots = join(folder, 'bots');
   botHome = join(bots, 'link-bot');
   const journals = join(profile, 'ai-chats');
   await Promise.all([repository, botHome, journals].map((dir) => mkdir(dir, { recursive: true })));
   execFileSync('git', ['init', '-q', '-b', 'main', repository]);
   pptx = join(folder, 'Slide deck.pptx');
   pdf = join(folder, 'review.pdf');
   script = join(repository, 'blocked.psm1');
   missing = join(folder, 'missing.pdf');
   legacy = join(folder, 'legacy.doc');
   await Promise.all([
      writeFile(join(repository, 'notes.txt'), fileText),
      writeFile(join(botHome, 'bot-notes.txt'), fileText),
      writeFile(join(botHome, 'deck.pptx'), 'slide fixture'),
      writeFile(pptx, 'slide fixture'),
      writeFile(pdf, 'pdf fixture'),
      writeFile(legacy, 'legacy fixture'),
      writeFile(script, 'inert script fixture'),
   ]);
   const path = repository.replaceAll('\\', '/');
   const worktreeId = 'repo::' + path;
   const groupId = 'chat-group';
   const tab = {
      id: 'worktree-tab', chatId: worktreeChat, groupId, worktreeId, contentType: 'agent-session',
      launchAgent: 'claude', label: 'Worktree chat', customLabel: null, createdAt: 1,
   };
   await saveJson(join(profile, 'ai-workspace.json'), {
      schemaVersion: 1,
      repos: [{ id: 'repo', path, displayName: 'Checkout', badgeColor: '#3b82f6', addedAt: 1, kind: 'folder' }],
      settings: { workspaceDir: folder },
      session: {
         activeWorktreeId: worktreeId,
         tabsByWorktree: { [worktreeId]: [tab] },
         groupsByWorktree: { [worktreeId]: [{ id: groupId, worktreeId, activeTabId: tab.id, tabOrder: [tab.id] }] },
         layoutByWorktree: { [worktreeId]: { type: 'leaf', id: groupId } },
         activeGroupIdByWorktree: { [worktreeId]: groupId },
      },
   });
   await saveJson(join(profile, 'bots.json'), {
      bots: [{
         id: 'link-bot', name: 'Link Bot', folder: 'link-bot', agent: 'claude', homeChatId: botChat,
         createdAt: 1, active: false, homeTurns: 0, itemsStaleDays: 5,
         chats: [{ chatId: botChat, title: 'Home', kind: 'home', createdAt: 1 }],
         look: { on: false, every: 'every-4h', weekdaysOnly: true, focus: '', failures: 0 },
         tidy: { on: false, at: '03:00', failures: 0 },
      }],
      items: [{
         botId: 'link-bot', number: 1, title: 'Check links', status: 'working', createdAt: 1, updatedAt: 1,
         comments: [{ at: 1, by: 'bot', text: 'Timeline file: ' + inline('./bot-notes.txt:62:9') }],
      }],
   });
   const worktreeReply = [
      'Open ./notes.txt:72:3 or ' + inline(join(repository, 'notes.txt') + ':13'),
      'Files: ' + inline(pptx) + ', ' + (windows ? inline('~/review.pdf') : inline(pdf)) + ', ' + inline(script) + ', ' + inline(missing) + ', ' + inline(legacy) + ', folder ' + inline(folder),
      'Words, not files: console.log, e.g. Node.js and/or TCP/IP, example.com, ' + inline('JSON.parse') + '.',
      '[secure](https://example.test/a) [configured host](' + knownUrl + ') [unfamiliar](http://example.test/a)',
      '[email](mailto:user@example.test) [file scheme](' + pathToFileURL(pdf).href + ') [script scheme](javascript:alert%281%29)',
      '\x60\x60\x60txt\n./inside-a-fence.txt\n\x60\x60\x60',
   ].join('\n\n');
   for (const [chatId, scope, text] of [
      [tab.chatId, worktreeId, worktreeReply],
      [botChat, 'bot::link-bot', 'Bot file: ' + inline(join(botHome, 'bot-notes.txt') + ':24') + ', deck: ' + inline(join(botHome, 'deck.pptx'))],
   ]) {
      await saveJson(join(journals, chatId + '.json'), {
         chatId, worktreeId: scope, agent: 'claude', permissionMode: 'default', started: false,
         records: [
            { kind: 'user', id: 'user', text: 'Where are the files?', at: 1 },
            { kind: 'text', id: 'reply', text, done: true },
         ],
      });
   }
   const isolatedWindows = windows ? {
      HOME: folder,
      USERPROFILE: folder,
      PATH: [dirname(execFileSync('where.exe', ['git'], { encoding: 'utf8' }).trim().split(/\r?\n/)[0]), join(process.env.SystemRoot, 'System32')].join(';'),
   } : {};
   app = await _electron.launch({
      args: [APP, '--user-data-dir=' + profile],
      env: { ...process.env, ...isolatedWindows, FLOWIE_DESKTOP_URL: flowie, FLOWIE_BOTS_DIR: bots, FLOWIE_MOBILE_PORT: String(await freePort()) },
   });
   await until('workspace opens', () => app.windows().some((window) => window.url().endsWith('ai.html')));
   pane = app.windows().find((window) => window.url().endsWith('ai.html'));
   await app.evaluate(({ BaseWindow }) => {
      BaseWindow.getAllWindows().forEach((window) => window.setContentSize(944, 648));
   });
   await until('the 944x648 pane', () => pane.evaluate(() => innerWidth === 944 && innerHeight === 648));
   await chat(pane, worktreeChat).waitFor();
   await app.evaluate(({ webContents, Menu, shell, dialog, clipboard }) => {
      const view = webContents.getAllWebContents().find((one) => one.getURL().endsWith('ai.html'));
      view.send('app:theme', { scheme: 'light', lang: 'en' });
      globalThis.chatLinks = { opened: [], shown: [], copied: [], web: [], confirms: [], accept: false };
      const calls = globalThis.chatLinks;
      Menu.prototype.popup = function (options) {
         calls.menu = this.items;
         calls.closeMenu = options.callback;
      };
      shell.openPath = async (path) => { calls.opened.push(path); return ''; };
      shell.showItemInFolder = (path) => calls.shown.push(path);
      clipboard.writeText = (text) => calls.copied.push(text);
      shell.openExternal = async (url) => { calls.web.push(url); };
      dialog.showMessageBox = async (...args) => {
         calls.confirms.push(args.at(-1).detail);
         return { response: calls.accept ? 1 : 0, checkboxChecked: Boolean(calls.keep && args.at(-1).checkboxLabel) };
      };
   });
});

after(() => endApp({ profile, running: app?.process(), server, folder }));

async function clickFile(view, name) {
   await view.getByRole('link', { name, exact: true }).click();
}

// The menu is headed by the real path it acts on, disabled, then the actions.
// VI: Menu mở đầu bằng đường dẫn thật mà nó thao tác, ở dạng tắt, rồi tới các thao tác.
async function fileMenu(name, real, labels, action, view = chat(pane, worktreeChat)) {
   await clickFile(view, name);
   await until('native file menu', () => app.evaluate(() => Boolean(globalThis.chatLinks.menu)));
   assert.deepEqual(
      await app.evaluate(() => globalThis.chatLinks.menu.filter(({ type }) => type !== 'separator').map(({ label, enabled }) => [label, enabled])),
      [[real, false], ...labels.map((label) => [label, true])]
   );
   await app.evaluate((_electron, action) => {
      const calls = globalThis.chatLinks;
      calls.menu.find((item) => item.id === action)?.click();
      calls.closeMenu();
      calls.menu = undefined;
   }, action);
}

test('worktree replies open a file tab and locate each requested line', async () => {
   const view = chat(pane, worktreeChat);
   assert.deepEqual(await pane.evaluate(() => [innerWidth, innerHeight]), [944, 648]);
   for (const [reference, line] of [['./notes.txt:72:3', 72], [join(repository, 'notes.txt') + ':13', 13]]) {
      await clickFile(view, reference);
      const selected = pane.locator('[data-target-line="' + line + '"]:visible');
      await selected.waitFor();
      assert.match(await selected.innerText(), new RegExp('Contents of row ' + line));
      const bounds = await selected.boundingBox();
      assert.ok(bounds.y > 0 && bounds.y < 648);
      await pane.locator('[data-tab-kind="agent-session"]:visible').first().click();
   }
   assert.equal(await view.getByRole('link', { name: './inside-a-fence.txt' }).count(), 0);
});

test('external documents can open by association, executable files can only be revealed or copied, and missing files are reported', async () => {
   const full = ['Open with default app', 'Show in folder', 'Copy path'];
   await fileMenu(pptx, pptx, full, 'open');
   await fileMenu(windows ? '~/review.pdf' : pdf, pdf, full, 'open');
   await fileMenu(script, script, full.slice(1), 'show');
   await fileMenu(script, script, full.slice(1), 'copy');
   await until('copy path', () => app.evaluate(() => globalThis.chatLinks.copied.length === 1));
   assert.deepEqual(
      await app.evaluate(() => { const { opened, shown, copied } = globalThis.chatLinks; return { opened, shown, copied }; }),
      { opened: [pptx, pdf], shown: [script], copied: [script] }
   );
   // Legacy Office files can carry macros, so they are only revealed; a folder is revealed instead of failing.
   // VI: File Office đời cũ có thể chứa macro nên chỉ được hiện trong thư mục; thư mục được hiện thay vì báo lỗi.
   await fileMenu(legacy, legacy, full.slice(1), 'show');
   await fileMenu(folder, folder, full.slice(1), 'show');
   await until('legacy file and folder revealed', () => app.evaluate(() => globalThis.chatLinks.shown.length === 3));
   assert.deepEqual(await app.evaluate(() => globalThis.chatLinks.shown), [script, legacy, folder]);
   assert.equal(await app.evaluate(() => globalThis.chatLinks.opened.length), 2);
   const view = chat(pane, worktreeChat);
   for (const word of ['console.log', 'e.g', 'Node.js', 'and/or', 'TCP/IP', 'example.com', 'JSON.parse']) {
      assert.equal(await view.getByRole('link', { name: word, exact: true }).count(), 0, word);
   }
   await clickFile(view, missing);
   await pane.getByText('File not found.').waitFor();
});

test('the configured host opens directly, unfamiliar hosts ask first and can be kept, and other schemes are inert', async () => {
   const view = chat(pane, worktreeChat);
   for (const label of ['email', 'script scheme']) {
      await view.locator('[data-inert-link]', { hasText: label }).waitFor();
   }
   // A file:/// link goes through the same resolver, and its menu names the real file behind the label.
   // VI: Link file:/// đi qua cùng trình phân giải, và menu nêu file thật đằng sau nhãn.
   await fileMenu('file scheme', pdf, ['Open with default app', 'Show in folder', 'Copy path'], 'copy');
   await clickFile(view, 'secure');
   await clickFile(view, 'configured host');
   await clickFile(view, 'unfamiliar');
   await until('both questions', () => app.evaluate(() => globalThis.chatLinks.confirms.length === 2));
   assert.deepEqual(await app.evaluate(() => globalThis.chatLinks.confirms), ['https://example.test/a', 'http://example.test/a']);
   assert.deepEqual(await app.evaluate(() => globalThis.chatLinks.web), [knownUrl]);
   // Kept once, the host opens without a question over HTTPS, and still asks over HTTP.
   // VI: Đã chọn nhớ một lần thì host mở không cần hỏi qua HTTPS, và vẫn hỏi khi là HTTP.
   await app.evaluate(() => Object.assign(globalThis.chatLinks, { accept: true, keep: true }));
   await clickFile(view, 'secure');
   await until('kept host opened', () => app.evaluate(() => globalThis.chatLinks.web.length === 2));
   await app.evaluate(() => { globalThis.chatLinks.accept = false; });
   await clickFile(view, 'secure');
   await until('kept host opened again', () => app.evaluate(() => globalThis.chatLinks.web.length === 3));
   assert.equal(await app.evaluate(() => globalThis.chatLinks.confirms.length), 3);
   await app.evaluate(() => { globalThis.chatLinks.accept = true; });
   await clickFile(view, 'unfamiliar');
   await until('confirmed HTTP opened', () => app.evaluate(() => globalThis.chatLinks.web.length === 4));
   assert.equal(await app.evaluate(() => globalThis.chatLinks.web.at(-1)), 'http://example.test/a');
});

test('bot replies and item timeline comments open files in the bot scope', async () => {
   await pane.locator('[data-bot-row="Link Bot"]').click();
   // A deck in the bot home cannot be drawn as text, so it opens with its default app (the DTD-1809 report).
   // VI: Slide trong nhà bot không hiện được dạng chữ nên mở bằng ứng dụng mặc định (trường hợp báo lỗi DTD-1809).
   await fileMenu(join(botHome, 'deck.pptx'), join(botHome, 'deck.pptx'), ['Open with default app', 'Show in folder', 'Copy path'], 'open', chat(pane, botChat));
   await until('deck opened', () => app.evaluate(() => globalThis.chatLinks.opened.length === 3));
   assert.equal(await app.evaluate(() => globalThis.chatLinks.opened.at(-1)), join(botHome, 'deck.pptx'));
   await clickFile(chat(pane, botChat), join(botHome, 'bot-notes.txt') + ':24');
   await pane.locator('[data-target-line="24"]:visible').waitFor();
   await pane.locator('[data-item="1"]').click();
   await clickFile(pane.locator('[data-item-entry="bot"]'), './bot-notes.txt:62:9');
   await pane.locator('[data-target-line="62"]:visible').waitFor();
   assert.equal(await pane.locator('[data-bot="Link Bot"] [data-tab-kind="file"]').count(), 1);
});
