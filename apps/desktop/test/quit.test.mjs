// Quitting ends the app at once, also while a program it runs has not read what it was given (DTD-2112).
// VI: Thoát thì app kết thúc ngay, kể cả khi một chương trình nó đang chạy chưa đọc thứ được đưa cho (DTD-2112).
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { chmod, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { after, before, test } from 'node:test';
import { openRight, until } from './wait.mjs';
import { openWorkspaceApp } from './workspace-app.mjs';

let work;
before(async () => {
   work = await openWorkspaceApp({ make: async (_repository, git) => git('commit', '-q', '--allow-empty', '-m', 'first') });
});
after(() => work?.end());

// Starts a program that never reads what it is given, when the app says `event`. VI: Mở một chương trình không bao giờ đọc thứ được đưa cho, khi app báo `event`.
const withSlow = (event) =>
   work.app.evaluate(({ app }, { event, node }) => {
      app.once(event, () => {
         const child = process.mainModule.require('node:child_process').spawn(node, ['-e', 'setTimeout(() => {}, 25_000)'], { windowsHide: true });
         child.stdin.on('error', () => {});
         child.stdin.end('a question');
         globalThis.slow = child;
      });
   }, { event, node: process.execPath });
const quit = async () => {
   const from = Date.now();
   let took = 0;
   await work.reopen(() => (took = Date.now() - from));
   return took;
};

test('a program that reads nothing does not keep the app from ending', async () => {
   await withSlow('before-quit');
   const took = await quit();
   assert.ok(took < 15_000, `the app took ${took} ms to end`);
});

test('an app that cannot end by itself is ended from outside, and what the page kept is there', async () => {
   await work.pane.evaluate(() => localStorage.setItem('kept', 'yes'));
   // Too late for the app to let go of it. VI: Đã quá muộn để app buông nó ra.
   await withSlow('quit');
   const took = await quit();
   assert.ok(took < 15_000, `the app took ${took} ms to end`);
   assert.equal(await work.pane.evaluate(() => localStorage.getItem('kept')), 'yes');
});

// Here because every start of the app passes this moment: its worktree is not known yet, as on the shared desk.
// VI: Đặt ở đây vì lần mở app nào cũng qua lúc này: worktree của app chưa được biết, giống như ở Bàn chung.
test('the right column pressed while the app still loads does not turn to the session history', async () => {
   await work.pane.addInitScript(() => {
      const watching = new MutationObserver(() => {
         const button = [...document.querySelectorAll('[data-title-bar] button')].find((one) => /^(Files, search|File, tìm)/.test(one.getAttribute('aria-label') ?? ''));
         if (!button) return;
         watching.disconnect();
         button.click();
         globalThis.pressed = true;
      });
      watching.observe(document, { childList: true, subtree: true });
   });
   await work.pane.reload();
   await until('the press', () => work.pane.evaluate(() => !!globalThis.pressed));
   await openRight(work.pane);
   await work.pane.locator('[data-right-sidebar] textarea').first().waitFor();
});

// Commits from the app with a hook that takes `seconds`, and is back while it runs. VI: Commit từ app với một hook mất `seconds` giây, và trở lại khi nó đang chạy.
const committing = async (name, seconds) => {
   const hook = join(work.repository, '.git', 'hooks', 'pre-commit');
   await writeFile(hook, `#!/bin/sh\ntouch ../started-${name}\nsleep ${seconds}\n`);
   await chmod(hook, 0o755);
   await writeFile(join(work.repository, `${name}.md`), `${name}\n`);
   await openRight(work.pane);
   await work.pane.locator('[data-right-sidebar]').getByText(`${name}.md`, { exact: true }).first().waitFor();
   const commit = work.pane.locator('[data-right-sidebar]').getByRole('button', { name: /^Commit/ }).first();
   await work.pane.locator('[data-right-sidebar] textarea').first().fill(name);
   await commit.click();
   await until('the hook runs', () => existsSync(join(work.folder, `started-${name}`)));
};
// Answers what the app asks about Git as `pressed`, or leaves the question there until the app takes it away. VI: Trả lời câu hỏi về Git bằng `pressed`, hoặc để yên tới khi app tự bỏ câu hỏi.
const answering = (pressed) =>
   work.app.evaluate(({ dialog }, pressed) => {
      globalThis.asked = [];
      dialog.showMessageBoxSync = () => 0;
      dialog.showMessageBox = (_window, { detail, signal, cancelId }) => {
         globalThis.asked.push(detail);
         return pressed === undefined ? new Promise((resolve) => signal.addEventListener('abort', () => resolve({ response: cancelId }))) : Promise.resolve({ response: pressed });
      };
   }, pressed);
const asked = () => work.app.evaluate(() => globalThis.asked);
const said = () => work.git('log', '-1', '--format=%s');

test('quitting waits for a commit whose hook is slow, and says so only when it takes long', async () => {
   await answering();
   await committing('short', 1);
   await quit();
   assert.equal(said(), 'short');

   await answering(1);
   await committing('stays', 6);
   await work.app.evaluate(({ app }) => void setTimeout(() => app.quit()));
   await until('the question', async () => (await asked()).length === 1);
   assert.match((await asked())[0], /Running: commit\./);
   await until('the commit', () => said() === 'stays');
   assert.equal((await asked()).length, 1, 'asked once, and the app is still open');

   await answering();
   await committing('long', 6);
   const took = await quit();
   assert.equal(said(), 'long');
   assert.ok(took < 25_000, `the app took ${took} ms to end`);

   await answering(0);
   await committing('cut', 20);
   assert.ok((await quit()) < 15_000, 'quit now does not wait');
});
