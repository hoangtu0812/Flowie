import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdir, mkdtemp, realpath, writeFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { _electron } from '@playwright/test';
import { freePort } from './free-port.mjs';
import { endApp } from './stop-daemon.mjs';
import { showTab, tabRows, until } from './wait.mjs';

const APP = fileURLToPath(new URL('..', import.meta.url)).slice(0, -1);
const chatId = '20000000-0000-4000-8000-000000000001';
const fence = (language, code) => '```' + language + '\n' + code + '\n```';
let app, pane, profile, folder, chat;
// The web page the app opens beside the workspace. VI: Trang web app mở bên cạnh workspace.
const server = createServer((_request, answer) => answer.setHeader('content-type', 'text/html').end('<title>Flowie</title>'));

const ANSWER = [
   fence('ts', 'const total: number = 42; // the sum\nconst name = "<b>Lan</b>";'),
   fence('nosuchlanguage', 'plain words'),
   fence('mermaid', 'graph TD\n  A[Start] --> B{Ready?}\n  B -->|yes| C[Ship<br/>it]\n  click A "https://example.test/"'),
   fence('mermaid', 'graph TD\n  A[Start --> ((('),
   'It costs $5 for **one** and $10 for two.',
   'The size \\(x_1\\) grows with',
   '\\[\n\\frac{a}{b} = c^2\n\\]',
   '$$E = mc^2$$',
   'and $$\\frac{a}{$$ is wrong.',
   'The last words.',
].join('\n\n');

// A saved chat, so the real pane draws an answer without starting an agent.
// VI: Một chat đã lưu, để pane thật vẽ câu trả lời mà không chạy agent.
const SHAPE = ['/* a box', '   const old comment', '*/', "const name = 'box';", ''];

before(async () => {
   folder = await realpath(await mkdtemp(join(tmpdir(), 'flowie-chat-rich-')));
   const repository = join(folder, 'checkout');
   profile = join(folder, 'profile');
   await Promise.all([repository, join(profile, 'ai-chats')].map((dir) => mkdir(dir, { recursive: true })));
   execFileSync('git', ['init', '-q', '-b', 'main', repository]);
   await writeFile(join(repository, 'sum.ts'), Array.from({ length: 30 }, (_, index) => `const row${index + 1} = ${index + 1};`).join('\n'));
   // A comment over two lines, and a change inside a string and inside the comment. VI: Comment hai dòng, và thay đổi trong chuỗi, trong comment.
   await writeFile(join(repository, 'shape.ts'), SHAPE.join('\n'));
   execFileSync('git', ['-C', repository, 'add', 'shape.ts']);
   await writeFile(join(repository, 'shape.ts'), [...SHAPE.slice(0, 1), '   const in comment', ...SHAPE.slice(2, 3), "const name = 'square';", ''].join('\n'));
   const path = repository.replaceAll('\\', '/');
   const worktreeId = 'repo::' + path;
   const tab = { worktreeId, customLabel: null, createdAt: 1 };
   const tabs = [
      { ...tab, id: 'chat-tab', chatId, contentType: 'agent-session', launchAgent: 'claude', label: 'Chat' },
      { ...tab, id: 'file-tab', contentType: 'file', path: 'sum.ts', label: 'sum.ts' },
      { ...tab, id: 'shape-tab', contentType: 'file', path: 'shape.ts', label: 'shape.ts' },
      { ...tab, id: 'diff-tab', contentType: 'diff', path: 'shape.ts', label: 'shape diff' },
   ];
   await writeFile(join(profile, 'ai-workspace.json'), JSON.stringify({
      schemaVersion: 1,
      repos: [{ id: 'repo', path, displayName: 'Checkout', badgeColor: '#3b82f6', addedAt: 1, kind: 'folder' }],
      settings: { workspaceDir: folder },
      session: {
         activeWorktreeId: worktreeId,
         tabsByWorktree: { [worktreeId]: tabs },
         activeTabByWorktree: { [worktreeId]: 'chat-tab' },
      },
   }));
   await writeFile(join(profile, 'ai-chats', chatId + '.json'), JSON.stringify({
      chatId, worktreeId, agent: 'claude', permissionMode: 'default', started: false,
      records: [
         { kind: 'user', id: 'user', text: 'Show me', at: 1 },
         { kind: 'text', id: 'reply', text: ANSWER, done: true },
      ],
   }));
   await new Promise((done) => server.listen(0, '127.0.0.1', done));
   app = await _electron.launch({
      args: [APP, '--user-data-dir=' + profile],
      env: { ...process.env, FLOWIE_DESKTOP_LANG: 'en', FLOWIE_DESKTOP_URL: `http://127.0.0.1:${server.address().port}/flowie`, FLOWIE_BOTS_DIR: join(folder, 'bots'), FLOWIE_THEMES_DIR: join(folder, 'themes'), FLOWIE_MOBILE_PORT: String(await freePort()) },
   });
   await until('the workspace opens', () => app.windows().some((window) => window.url().endsWith('ai.html')));
   pane = app.windows().find((window) => window.url().endsWith('ai.html'));
   chat = pane.locator(`[data-chat="${chatId}"]`);
   await chat.getByText('The last words.').waitFor();
   await theme('light');
});

after(() => endApp({ profile, running: app?.process(), server, folder }));

const theme = (scheme) =>
   app.evaluate(({ webContents }, scheme) => {
      webContents.getAllWebContents().find((one) => one.getURL().endsWith('ai.html')).send('app:theme', { scheme, lang: 'en' });
   }, scheme);

// How far a colour stands from what is behind it (WCAG). VI: Độ tương phản của màu với nền phía sau (WCAG).
const contrasts = () =>
   chat.locator('[data-language="ts"]').evaluate((block) => {
      const canvas = new OffscreenCanvas(1, 1).getContext('2d', { willReadFrequently: true });
      const light = (...layers) => {
         canvas.clearRect(0, 0, 1, 1);
         for (const layer of layers) {
            canvas.fillStyle = layer;
            canvas.fillRect(0, 0, 1, 1);
         }
         const [r, g, b] = [...canvas.getImageData(0, 0, 1, 1).data].map((one) => (one /= 255) <= 0.04045 ? one / 12.92 : ((one + 0.055) / 1.055) ** 2.4);
         return 0.2126 * r + 0.7152 * g + 0.0722 * b;
      };
      const style = getComputedStyle(document.documentElement);
      const behind = [style.getPropertyValue('--background'), getComputedStyle(block).backgroundColor];
      return ['keyword', 'string', 'value', 'name', 'type', 'comment'].map((name) => {
         const pair = [light(...behind), light(...behind, style.getPropertyValue(`--code-${name}`))].sort((a, b) => b - a);
         return [name, (pair[0] + 0.05) / (pair[1] + 0.05)];
      });
   });

test('code is coloured by its language, stays text, and reads in light and dark', async () => {
   const block = chat.locator('[data-language="ts"]');
   assert.equal(await block.locator('.hljs-keyword').first().innerText(), 'const');
   assert.equal(await block.locator('.hljs-string').innerText(), '"<b>Lan</b>"');
   assert.equal(await block.locator('b').count(), 0);
   assert.equal(await block.locator('pre').innerText(), 'const total: number = 42; // the sum\nconst name = "<b>Lan</b>";');
   assert.equal(await chat.locator('[data-language="nosuchlanguage"] pre span').count(), 0);
   for (const scheme of ['light', 'dark']) {
      await theme(scheme);
      await until(scheme, () => pane.evaluate((dark) => document.documentElement.classList.contains('dark') === dark, scheme === 'dark'));
      for (const [name, contrast] of await contrasts()) assert.ok(contrast >= 4.5, `${scheme} ${name}: ${contrast.toFixed(2)}`);
   }
   await theme('light');
});

test('a Mermaid block is drawn as an image in a page of its own, shows its source, and follows the theme', async () => {
   const block = chat.locator('[data-language="mermaid"]').first();
   const image = block.locator('img[data-diagram]');
   await image.waitFor({ timeout: 30_000 });
   const drawn = () => image.evaluate(async (one) => {
      await one.decode();
      return { source: decodeURIComponent(one.src), width: one.naturalWidth, shown: one.getBoundingClientRect().width };
   });
   const light = await drawn();
   assert.match(light.source, /Ship/);
   assert.doesNotMatch(light.source, /<script|onload=|javascript:/i);
   assert.ok(light.width > 50 && light.shown > 50, JSON.stringify([light.width, light.shown]));
   assert.equal(await pane.evaluate(() => typeof globalThis.mermaid), 'undefined');
   assert.equal(await app.evaluate(({ webContents }) => webContents.getAllWebContents().filter((one) => one.getURL().endsWith('diagram.html')).length), 1);

   await block.getByRole('button', { name: 'Show source' }).click();
   assert.match(await block.locator('pre').innerText(), /^graph TD\n {2}A\[Start\]/);
   await block.getByRole('button', { name: 'Show drawing' }).click();
   await theme('dark');
   await until('the dark drawing', async () => (await image.count()) === 1 && (await drawn()).source !== light.source);
   await theme('light');
});

test('a diagram with an error shows its source, and the rest of the answer is there', async () => {
   const block = chat.locator('[data-language="mermaid"]').nth(1);
   await block.getByText('This diagram could not be drawn, so its source is shown.').waitFor();
   assert.match(await block.locator('pre').innerText(), /A\[Start --> \(\(\(/);
   assert.equal(await chat.locator('[data-markdown-failed]').count(), 0);
   await chat.getByText('The last words.').waitFor();
});

test('a diagram that never ends is given up, and the next one is drawn', async () => {
   // The page is kept busy as a runaway diagram would. VI: Trang bị làm bận như khi gặp sơ đồ chạy mãi.
   await app.evaluate(({ webContents }) => {
      void webContents.getAllWebContents().find((one) => one.getURL().endsWith('diagram.html')).executeJavaScript('for (;;) {}').catch(() => {});
   });
   const look = Object.fromEntries(['background', 'node', 'border', 'line', 'text', 'hot', 'start', 'added', 'working', 'question', 'removed'].map((name) => [name, '#808080']));
   const ask = (code) => app.evaluate(async ({ webContents }, { code, look }) => {
      const handlers = webContents.getAllWebContents().find((one) => one.getURL().endsWith('ai.html')).ipc._invokeHandlers;
      return handlers.get('app:diagram')({}, code, look);
   }, { code, look });
   assert.equal(await ask('graph TD\n  A --> Stuck'), undefined);
   assert.match((await ask('graph TD\n  A --> Next')).svg, /Next/);
   // Only plain colours reach the page that draws. VI: Chỉ màu thuần mới tới được trang vẽ.
   look.hot = 'url(https://example.test/)';
   assert.equal(await ask('graph TD\n  A --> Next'), undefined);
});

test('formulas are drawn, prices stay text, and wrong TeX shows as it was written', async () => {
   await chat.getByText('It costs $5 for one and $10 for two.').waitFor();
   assert.equal(await chat.locator('math').count(), 3);
   const block = chat.locator('[data-math-block]').first();
   assert.ok((await block.locator('mfrac').boundingBox()).height > 10);
   // Neither a scrollbar nor a cut-off formula. VI: Không có thanh cuộn, công thức cũng không bị cắt.
   assert.equal(await block.locator('> span').evaluate((one) => one.scrollHeight - one.clientHeight), 0);
   await block.getByRole('button', { name: 'Show source' }).click();
   assert.equal((await block.locator('code').innerText()).trim(), '\\frac{a}{b} = c^2');
   await chat.locator('[data-math-block]').nth(1).waitFor();
   assert.equal(await chat.locator('.katex-error').innerText(), '\\frac{a}{');
});

test('find marks words in the messages of the chat, and leaves them as they were', async () => {
   await pane.keyboard.press('ControlOrMeta+f');
   const box = pane.getByRole('textbox', { name: 'Find in this tab' });
   await box.fill('show ME');
   await until('the place', async () => (await pane.getByRole('search').locator('[aria-live]').innerText()) === '1 / 1');
   assert.deepEqual(await pane.evaluate(() => [...CSS.highlights.get('find-now')].map((range) => range.toString())), ['Show me']);
   await box.press('Escape');
});

test('lines picked in a file go to the chat box with their place, after what is typed, and are not sent', async () => {
   const box = chat.locator('[data-chat-input]');
   await box.fill('Please check');
   await showTab(pane, 'file', 'sum.ts');
   const row = (number) => pane.locator(`[data-tile="file-tab"] [data-row="${number - 1}"] > span:last-child`);
   await row(12).waitFor();
   const button = pane.getByRole('button', { name: /^Add to chat/ });
   assert.equal(await button.count(), 0);
   const from = await row(12).boundingBox();
   const to = await row(14).boundingBox();
   await pane.mouse.move(from.x + 2, from.y + from.height / 2);
   await pane.mouse.down();
   await pane.mouse.move(to.x + 60, to.y + to.height / 2, { steps: 5 });
   await pane.mouse.up();
   assert.equal((await button.innerText()).replace(/\s+/g, ' '), 'Add to chat 12–14');
   if (process.env.FLOWIE_SHOTS) await pane.screenshot({ path: join(process.env.FLOWIE_SHOTS, 'quote.png') });
   await button.click();
   await box.waitFor();
   const quoted = 'Please check\n\n`sum.ts:12-14`\n```ts\nconst row12 = 12;\nconst row13 = 13;\nconst row14 = 14;\n```\n';
   await until('the quote', async () => (await box.inputValue()) === quoted);
   await until('the box is ready', () => box.evaluate((area) => document.activeElement === area && area.selectionStart === area.value.length));
   assert.equal(await chat.getByText('Show me').count(), 1);

   // A triple click ends the selection before the next line. VI: Bấm ba lần kết thúc phần chọn ở trước dòng kế.
   await row(5).click({ clickCount: 3 });
   assert.equal((await button.innerText()).replace(/\s+/g, ' '), 'Add to chat 5');
});

test('a file and a diff are coloured by the name of the file, over lines and on both sides of a change', async () => {
   const rows = (tile) => pane.locator(`[data-tile="${tile}"] [data-row]`);
   const looks = (tile) => rows(tile).evaluateAll((all) => all.map((row) => {
      const text = row.lastElementChild;
      return [text.innerText.trim(), [...text.querySelectorAll('span[class]')].map((one) => `${one.className.replace('hljs-', '')}:${one.innerText.trim()}`).join('|')];
   }));
   await until('the file', async () => (await rows('shape-tab').count()) === 5);
   assert.deepEqual(await looks('shape-tab'), [
      ['/* a box', 'comment:/* a box'],
      // The words that changed since the index are marked here too. VI: Chữ đã đổi so với index ở đây cũng được tô.
      ['const in comment', 'comment:const|comment:in|comment:comment'],
      ['*/', 'comment:*/'],
      ["const name = 'square';", "keyword:const|string:'|string:square|string:'"],
      ['', ''],
   ]);
   await rows('diff-tab').filter({ hasText: "'box'" }).waitFor();
   if (process.env.FLOWIE_SHOTS) await pane.screenshot({ path: join(process.env.FLOWIE_SHOTS, 'diff.png') });
   assert.deepEqual((await looks('diff-tab')).slice(1, 7), [
      ['/* a box', 'comment:/* a box'],
      ['const old comment', 'comment:const|comment:old|comment:comment'],
      ['const in comment', 'comment:const|comment:in|comment:comment'],
      ['*/', 'comment:*/'],
      // Only the word that changed is marked, inside its string. VI: Chỉ chữ đã đổi được tô, ngay trong chuỗi của nó.
      ["const name = 'box';", "keyword:const|string:'|string:box|string:'"],
      ["const name = 'square';", "keyword:const|string:'|string:square|string:'"],
   ]);
   assert.deepEqual(await rows('diff-tab').locator('mark').allInnerTexts(), ['old', 'in', 'box', 'square']);
});

test('closed chat and file tabs come back, newest first, with what they held', async () => {
   const strip = () => tabRows(pane).allInnerTexts();
   const before = await strip();
   const close = (kind, name) => tabRows(pane, kind, name).click({ button: 'middle' });
   const again = pane.getByRole('option', { name: /^Reopen closed tab/ });
   await close('file', 'sum.ts');
   await close('agent-session');
   await until('two tabs left', async () => (await strip()).length === before.length - 2);
   await pane.keyboard.press('Control+Shift+T');
   await chat.getByText('The last words.').waitFor();
   await pane.keyboard.press('ControlOrMeta+k');
   await again.click();
   await pane.locator('[data-row]:visible', { hasText: 'const row30 = 30;' }).waitFor();
   assert.deepEqual((await strip()).sort(), before.sort());
   await pane.keyboard.press('ControlOrMeta+k');
   await pane.getByRole('option', { name: /^New worktree/ }).waitFor();
   assert.equal(await again.count(), 0, 'nothing left to bring back');
   await pane.keyboard.press('Escape');
});
