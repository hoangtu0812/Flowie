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

test('a program that reads nothing does not keep the app from ending', async () => {
   await work.app.evaluate(({ app }, node) => {
      app.once('before-quit', () => {
         const child = process.mainModule.require('node:child_process').spawn(node, ['-e', 'setTimeout(() => {}, 25_000)'], { windowsHide: true });
         child.stdin.on('error', () => {});
         child.stdin.end('a question');
         globalThis.slow = child;
      });
   }, process.execPath);
   const from = Date.now();
   let took = 0;
   await work.reopen(() => (took = Date.now() - from));
   assert.ok(took < 15_000, `the app took ${took} ms to end`);
});
