// The window buttons over the pane's title bar (DTD-2051): what the main process gives them after a theme, light or dark
// and Developer mode change, and after a renderer crash. The buttons are drawn by the system, outside any screenshot of
// the pane, so the calls to setTitleBarOverlay are recorded. macOS draws its own buttons and is skipped.
// VI: Nút cửa sổ trên thanh tiêu đề của pane (DTD-2051): main process đưa gì cho chúng sau khi đổi theme, sáng/tối và
// VI: Developer mode, và sau khi renderer sập. Nút do hệ thống vẽ, ảnh chụp pane không có, nên ta ghi lại các lần gọi
// VI: setTitleBarOverlay. macOS tự vẽ nút của nó nên bỏ qua.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { join } from 'node:path';
import { after, before, test } from 'node:test';
import { APP, openWorkspaceApp } from './workspace-app.mjs';
import { until } from './wait.mjs';

const skip = process.platform === 'darwin';
let work, pane;
const see = (text) => ({ color: '#00000000', symbolColor: text });
const applied = () => work.app.evaluate(() => globalThis.captions);
const last = async () => (await applied()).at(-1);
const textColour = () => pane.evaluate(() => getComputedStyle(document.querySelector('#root > div')).color);
// The buttons take the pane's text colour, once it is the expected one. VI: Nút nhận màu chữ của pane, khi đã đúng màu chờ đợi.
const follows = (expected) =>
   until(`buttons in ${expected}`, async () => (await textColour()) === expected && (await last())?.symbolColor === expected);
const scheme = (source) => work.app.evaluate(({ nativeTheme }, source) => void (nativeTheme.themeSource = source), source);
const theme = (...args) =>
   execFileSync('node', [join(APP, 'dist', 'cli.js'), 'theme', ...args], { env: { ...process.env, FLOWIE_HOME: work.profile, FLOWIE_THEMES_DIR: join(work.folder, 'themes') } });
const send = (value) =>
   work.app.evaluate(({ webContents }, value) => {
      webContents.getAllWebContents().find((one) => one.getURL().endsWith('ai.html')).ipc.emit('app:caption', {}, value);
   }, value);

before(async () => {
   if (skip) return;
   work = await openWorkspaceApp({ make: async (_repository, git) => git('commit', '-q', '--allow-empty', '-m', 'first') });
   pane = work.pane;
   await work.app.evaluate(({ BaseWindow }) => {
      const window = BaseWindow.getAllWindows()[0];
      const real = window.setTitleBarOverlay.bind(window);
      globalThis.captions = [];
      window.setTitleBarOverlay = (options) => (globalThis.captions.push(options), real(options));
   });
});
after(() => work?.end());

test('the buttons follow light and dark, a theme and Developer mode', { skip }, async () => {
   await scheme('dark');
   await follows('rgb(237, 237, 237)');
   assert.deepEqual(await last(), see('rgb(237, 237, 237)'));
   await scheme('light');
   await follows('rgb(27, 28, 32)');

   theme('apply', 'dracula');
   await follows('rgb(248, 248, 242)');
   // With a theme in use, the system's light or dark never takes over. VI: Đang dùng theme thì sáng/tối của hệ thống không chen vào.
   await work.app.evaluate(() => void (globalThis.captions = []));
   await scheme('dark');
   await until('painted again', async () => (await applied()).length > 0);
   await scheme('light');
   for (const one of await applied()) assert.deepEqual(one, see('rgb(248, 248, 242)'));

   theme('reset');
   await follows('rgb(27, 28, 32)');
   await scheme('dark');
   await follows('rgb(237, 237, 237)');
   await pane.locator('[data-mode]').getByRole('button', { name: 'Developer', exact: true }).click();
   await follows('rgb(237, 237, 237)');
   await pane.locator('[data-mode]').getByRole('button', { name: 'Workspace', exact: true }).click();
   await follows('rgb(237, 237, 237)');
});

test('a value that is not a colour is ignored', { skip }, async () => {
   const before = await applied();
   for (const value of ['red; x', 'url(https://x)', 7, null, { color: 'rgb(0, 0, 0)' }]) await send(value);
   assert.deepEqual(await applied(), before);
});

// The event is sent by hand: forcing a real crash does not raise it while Playwright is attached. The handler then
// reloads the real pane. VI: Sự kiện được phát bằng tay: ép sập thật không tạo ra nó khi Playwright đang gắn vào.
// VI: Handler sau đó tải lại pane thật.
test('a crashed pane gets the system colours until it has drawn again', { skip }, async () => {
   await work.app.evaluate(({ webContents }) => {
      globalThis.captions = [];
      webContents.getAllWebContents().find((one) => one.getURL().endsWith('ai.html')).emit('render-process-gone', {}, { reason: 'crashed' });
   });
   await until('the pane drawn again', async () => (await last())?.color === '#00000000');
   assert.deepEqual((await applied())[0], { color: '#070709', symbolColor: '#ededed' });
});
