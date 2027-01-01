// Errors recorded on this computer (DTD-2043): a line never holds what a chat, a key or a path said; every process's
// errors end up in the saved file; and a tab that fails to draw leaves the others working.
// VI: Lỗi ghi trên máy này (DTD-2043): dòng ghi không bao giờ chứa chữ trong chat, khoá hay đường dẫn; lỗi của mọi tiến trình đều có
// VI: trong file đã lưu; và tab vẽ lỗi thì các tab khác vẫn dùng được.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, test } from 'node:test';
import { until } from './wait.mjs';
import { APP, openWorkspaceApp } from './workspace-app.mjs';

const { describeError, readCrashes, recordCrash } = createRequire(import.meta.url)('../dist/crash-log.js');
const SECRET = 'sk-ant-secret0123456789';

test('a line holds the kind of error and its place, never what the error quotes', () => {
   const caught = (work) => {
      try {
         work();
      } catch (cause) {
         return describeError(cause);
      }
   };
   const parsed = caught(() => JSON.parse(`${SECRET} my chat`));
   assert.equal(parsed.name, 'SyntaxError');
   assert.equal(parsed.message, undefined);
   assert.match(parsed.stack.at(-1) ?? '', /:\d+:\d+$/);
   assert.equal(caught(() => undefined.title).message, "Cannot read properties of undefined (reading 'title')");
   const missing = caught(() => readFileSync(join(tmpdir(), SECRET)));
   assert.equal(missing.code, 'ENOENT');
   const said = Object.assign(new Error(`first\n    at ${SECRET} (${SECRET}:1:1)\n${SECRET}`), { name: `Bad ${SECRET}`, code: SECRET });
   for (const line of [parsed, missing, describeError(said), describeError(SECRET), describeError(null), caught(() => 'x' in SECRET)])
      assert.doesNotMatch(JSON.stringify(line), new RegExp(`${SECRET}|my chat|${tmpdir()}`));
});

test('the files stay small, and an error that repeats stops being written', () => {
   const home = mkdtempSync(join(tmpdir(), 'flowie-crash-'));
   try {
      writeFileSync(join(home, 'crashes.log'), `${'x'.repeat(300 * 1024)}\n`);
      for (let turn = 0; turn < 300; turn += 1) recordCrash(home, 'app', '1.0.0', { cause: new Error('again') });
      assert.equal(readFileSync(join(home, 'crashes.log'), 'utf8').trim().split('\n').length, 100);
      assert.ok(existsSync(join(home, 'crashes.log.1')));
      assert.ok(readCrashes(home).startsWith('xxx'));
      if (process.platform !== 'win32') assert.equal(statSync(join(home, 'crashes.log')).mode & 0o777, 0o600);
   } finally {
      rmSync(home, { recursive: true, force: true });
   }
});

let work;
before(async () => {
   work = await openWorkspaceApp({
      env: { FLOWIE_FLOW_TICK_MS: '300' },
      make: (repository, git) => {
         writeFileSync(join(repository, 'notes.txt'), 'still here\n');
         git('add', '.');
         git('commit', '-qm', 'first');
      },
      tabs: [
         { contentType: 'file', path: 'notes.txt', label: 'notes.txt' },
         // A saved tab without a path is left out as it is read (old-session.ts), so what cannot be drawn is a commit that is no text.
         // VI: Tab đã lưu mà thiếu đường dẫn thì bị bỏ ngay khi đọc (old-session.ts), nên thứ không vẽ được ở đây là một commit không phải chữ.
         { contentType: 'diff', path: 'notes.txt', commit: { not: 'text' }, label: 'Broken' },
      ],
   });
});
after(() => work?.end());

const lines = () => readCrashes(work.profile).trim().split('\n').filter(Boolean).map((line) => JSON.parse(line));

test('a tab that fails to draw says so in its place, and the others go on', async () => {
   await work.tab('Broken').click();
   await work.pane.locator('[data-failed-part]').waitFor();
   await work.shot('tab-error');
   await work.pane.getByRole('button', { name: 'Try again' }).click();
   await work.pane.locator('[data-failed-part]').waitFor();
   await work.tab('notes.txt').click();
   await work.pane.getByText('still here').waitFor();
   assert.ok(lines().some(({ part, stack }) => part === 'window' && stack?.length));
});

test('a saved workspace the session daemon cannot read is recorded once for each kind of failure, without its words (DTD-2423)', async () => {
   const file = join(work.profile, 'ai-workspace.json');
   const kept = readFileSync(file, 'utf8');
   const told = () => lines().filter(({ part, name }) => part === 'sessions' && name === 'SyntaxError');
   try {
      // The app may save over it at any moment, so it is damaged again until it is read. VI: App có thể ghi đè bất cứ lúc nào, nên làm hỏng lại tới khi nó được đọc.
      await until('it is recorded', () => (writeFileSync(file, `{"${SECRET}`), told().length));
      for (let turn = 0; turn < 8; turn += 1) {
         writeFileSync(file, turn % 2 ? kept : `${' '.repeat(turn)}${SECRET}`);
         await new Promise((next) => setTimeout(next, 400));
      }
   } finally {
      writeFileSync(file, kept);
   }
   assert.equal(told().length, 1);
   assert.ok(told()[0].stack.some((line) => line.startsWith('savedWorkspace daemon.js:')));
   assert.ok(!readCrashes(work.profile).includes(SECRET));
});

test('errors of the app, of a lost page and of the session daemon are in the saved file', async () => {
   const daemon = () => JSON.parse(readFileSync(join(work.profile, 'daemon.json'), 'utf8')).pid;
   await until('the daemon runs', () => existsSync(join(work.profile, 'daemon.json')));
   await work.app.evaluate((_electron, secret) => {
      // Electron would ask about it in a dialog. VI: Nếu không, Electron sẽ hỏi bằng hộp thoại.
      process.once('uncaughtException', () => {});
      setTimeout(() => {
         throw new RangeError(secret);
      });
      void Promise.reject(new EvalError(secret));
   }, SECRET);
   await until('the app errors', () => ['RangeError', 'EvalError'].every((name) => lines().some((line) => line.part === 'app' && line.name === name)));

   const old = daemon();
   process.kill(old, 'SIGKILL');
   await until('the daemon is missed', () => lines().some(({ part, gone }) => part === 'sessions' && gone));

   const saved = join(work.folder, 'saved.txt');
   await work.app.evaluate(({ dialog }, filePath) => void (dialog.showSaveDialog = async () => ({ canceled: false, filePath })), saved);
   await work.pane.getByRole('button', { name: 'Settings menu' }).click();
   await work.pane.locator('[data-gear-menu]').getByRole('menuitem', { name: 'Settings', exact: true }).click();
   await work.pane.getByRole('button', { name: 'Save file…' }).click();
   // It is there, still empty, before its words are written. VI: File có mặt khi còn trống, rồi chữ mới được ghi vào.
   await until('the file', () => existsSync(saved) && statSync(saved).size);
   await work.shot('settings-errors');
   const text = readFileSync(saved, 'utf8');
   assert.match(text, /^Flowie .* · Electron /);
   for (const word of ['RangeError', 'EvalError', 'connection closed']) assert.ok(text.includes(word), word);
   assert.ok(!text.includes(SECRET) && !text.includes(work.folder));

   // Last: the test cannot use the page after this, though the app draws it again. VI: Để cuối: sau đó test không dùng được trang nữa, dù app vẽ lại.
   await work.app.evaluate(({ webContents }) => webContents.getAllWebContents().find((one) => one.getURL().endsWith('ai.html')).forcefullyCrashRenderer());
   await until('the lost page', () => lines().some(({ part, gone }) => part === 'window' && gone?.startsWith('page ')));
   await until('the window is drawn again', () =>
      work.app.evaluate(({ webContents }) => webContents.getAllWebContents().find((one) => one.getURL().endsWith('ai.html')).executeJavaScript(`!!document.querySelector('[data-title-bar]')`))
   );
});

test('the session daemon records its own errors', () => {
   // The same call as entry.ts makes for it, in a process that then fails. VI: Đúng lời gọi entry.ts làm cho nó, trong một tiến trình rồi bị lỗi.
   const home = join(work.folder, 'daemon-errors');
   assert.throws(() =>
      execFileSync(process.execPath, ['-e', `require(${JSON.stringify(join(APP, 'dist/crash-log.js'))}).watchErrors(${JSON.stringify(home)}, 'sessions', '1.0.0'); null.x`], { stdio: 'pipe' })
   );
   assert.match(readCrashes(home), /"part":"sessions","name":"TypeError","message":"Cannot read properties of null \(reading 'x'\)"/);
});
