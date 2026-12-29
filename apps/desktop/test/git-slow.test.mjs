// The Git tab of a repository git reads slowly, as one inside WSL (DTD-2301): the commits show at once, the tab says it still reads the
// changes, and no second read of them starts beside the first, however many tiles ask.
// VI: Tab Git của repository mà git đọc chậm, như khi nằm trong WSL (DTD-2301): commit hiện ngay, tab nói vẫn đang đọc thay đổi, và không có
// VI: lần đọc thứ hai bắt đầu cạnh lần đầu, dù bao nhiêu ô cùng hỏi.
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { after, before, test } from 'node:test';
import { openWorkspaceApp } from './workspace-app.mjs';
import { openRight, until } from './wait.mjs';

let work, pane, log;
// How many slow comparisons began, and the most that ran at once. VI: Bao nhiêu lần so chậm đã bắt đầu, và nhiều nhất mấy lần chạy cùng lúc.
const seen = () => {
   let now = 0, most = 0, began = 0;
   for (const one of readFileSync(log, 'utf8').split(/\s+/)) {
      if (one === 'begin') began++, (most = Math.max(most, ++now));
      else if (one === 'end') now--;
   }
   return { began, most };
};

before(async () => {
   work = await openWorkspaceApp({
      tabs: [{ contentType: 'git', label: 'Git' }, { contentType: 'file', path: 'readme.md' }],
      make: async (repository, git) => {
         log = join(repository, '..', 'reads.log');
         writeFileSync(log, '');
         const put = (file, text) => writeFileSync(join(repository, file), text);
         put('.gitattributes', '*.big filter=slow\n');
         put('readme.md', '# Read me\n');
         put('data.big', 'one\n');
         git('add', '-A');
         git('commit', '-q', '-m', 'the first commit');
         // Longer than the five seconds between two reads of the tab. VI: Lâu hơn năm giây giữa hai lần đọc của tab.
         git('config', 'filter.slow.clean', `echo begin >> '${log.replaceAll('\\', '/')}'; sleep 6; echo end >> '${log.replaceAll('\\', '/')}'; cat`);
         put('data.big', 'one\ntwo\n');
      },
   });
   ({ pane } = work);
});
after(() => work?.end());

test('commits show while the changes are still being read, one read at a time', async () => {
   const tile = pane.locator('[data-git]:visible');
   await tile.locator('[data-commit]', { hasText: 'the first commit' }).waitFor();
   await tile.getByText('Reading changes…').waitFor();
   assert.equal(await tile.locator('[data-tile-name]').innerText(), 'main');
   assert.equal(await tile.locator('[data-commit]').count(), 1);
   await work.shot('git-slow-reading');
   // The Git column asks for the same. VI: Cột Git hỏi cùng một thứ.
   await openRight(pane);
   await until('the changes are read', async () => (await tile.locator('[data-commit]').count()) === 2, 40_000);
   await tile.getByText('Reading changes…').waitFor({ state: 'detached' });
   await work.shot('git-slow-read');
   await until('a second read', () => seen().began >= 3, 40_000);
   assert.equal(seen().most, 1);
});

test('a folder git does not open says why and what to run, in the list and in the tab', async () => {
   await work.end();
   work = await openWorkspaceApp({
      tabs: [{ contentType: 'git', label: 'Git' }],
      // Git's own switch for its tests. VI: Công tắc của chính git dành cho test của nó.
      env: { GIT_TEST_ASSUME_DIFFERENT_OWNER: '1' },
      make: async (repository, git) => {
         writeFileSync(join(repository, 'readme.md'), '# Read me\n');
         git('add', '-A');
         git('commit', '-q', '-m', 'the first commit');
      },
   });
   ({ pane } = work);
   const words = /belongs to another account.*git config --global --add safe\.directory .*checkout/;
   await pane.locator('[data-git]:visible [role=alert]', { hasText: words }).waitFor();
   await pane.locator('p.text-destructive', { hasText: words }).last().waitFor();
   assert.ok((await pane.getByText(words).count()) >= 2);
   await work.shot('git-not-owned');
});
