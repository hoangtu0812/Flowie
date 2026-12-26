// Quitting ends the app at once, also while a program it runs has not read what it was given (DTD-2112).
// VI: Thoát thì app kết thúc ngay, kể cả khi một chương trình nó đang chạy chưa đọc thứ được đưa cho (DTD-2112).
import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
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
