// Leaving a file while something about it still waits (DTD-2185), in the real app: a double press, an edit or a tick must not reach the
// file that is shown next, nor a tile that is closed; and a file that could not be read once is read again. Each test has files and a tab
// of its own.
// VI: Rời một file khi việc của nó còn đang chờ (DTD-2185), trong app thật: bấm đúp, việc sửa hay việc tích không được chạm tới file hiện
// VI: ra sau đó, cũng không tới ô đã đóng; và file một lần đọc không được thì được đọc lại. Mỗi test có file và tab riêng.
import assert from 'node:assert/strict';
import { readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { after, before, test } from 'node:test';
import { showTab, until } from './wait.mjs';
import { openWorkspaceApp } from './workspace-app.mjs';

const HOME = (n) => `# Home\n\n- [ ] Home task\n- [ ] Second home task\n\n[Code](code${n}.ts) and [tasks](tasks${n}.md)\n`;
const TASKS = '# Tasks\n\n- [ ] One\n- [ ] Two\n';
const CODE = 'export const one = 1;\nexport const two = 2;\nexport const three = 3;\n';
const ALL = [1, 2, 3, 4, 5, 6, 7];
const MAC = process.platform === 'darwin';
const SAVE = MAC ? 'Meta+s' : 'Control+s';
let work, pane;
const file = (name) => pane.locator(`[data-file="${name}"]:visible`);
const box = (name) => file(name).getByRole('textbox');
const ticks = (name) => file(name).getByRole('checkbox');
const second = (name) => file(name).locator('[data-line="2"] .file-text');
const onDisk = (name) => readFile(join(work.repository, name), 'utf8');
const write = (name, text) => writeFile(join(work.repository, name), text);
const back = () => pane.keyboard.press(MAC ? 'Meta+[' : 'Alt+ArrowLeft');
const later = (ms) => new Promise((done) => setTimeout(done, ms));
// A call of this channel about this file waits so long, or until it is let go, or fails so many times. VI: Lần gọi kênh này cho file này phải chờ chừng ấy, hoặc tới khi được thả, hoặc lỗi chừng ấy lần.
const hold = (channel, name, how) => work.app.evaluate((_electron, [key, how]) => void (globalThis.held[key] = how), [`${channel} ${name}`, how]);
const open = async (n, name) => {
   await showTab(pane, 'file', `home${n}.md`);
   await ticks(`home${n}.md`).first().waitFor();
   await file(`home${n}.md`).getByRole('link', { name: name.startsWith('code') ? 'Code' : 'tasks' }).click();
   await file(name).getByText(name.startsWith('code') ? 'three' : 'Two').first().waitFor();
};
const untouched = async (n) => {
   assert.equal(await box(`home${n}.md`).count(), 0, 'the file shown next is not being edited');
   assert.equal(await file(`home${n}.md`).getByRole('alert').count(), 0);
   assert.equal(await ticks(`home${n}.md`).count(), 2);
   assert.equal(await onDisk(`home${n}.md`), HOME(n));
};
// From the page itself, so nothing that waits is over yet. VI: Bấm ngay từ trang, để những việc đang chờ chưa kịp xong.
const close = (name) =>
   pane.locator('[data-tile]:visible').filter({ has: file(name) }).getByRole('button', { name: 'Close tile' }).evaluate((button) => button.click());
const reopen = async (name) => {
   await pane.keyboard.press(MAC ? 'Meta+Shift+t' : 'Control+Shift+t');
   await file(name).waitFor();
};

before(async () => {
   work = await openWorkspaceApp({
      tabs: ALL.map((n) => ({ contentType: 'file', path: `home${n}.md` })),
      make: async (repository, git) => {
         for (const n of ALL) for (const [name, text] of [[`home${n}.md`, HOME(n)], [`tasks${n}.md`, TASKS], [`code${n}.ts`, CODE]]) await writeFile(join(repository, name), text);
         git('add', '-A');
         git('commit', '-q', '-m', 'first');
      },
   });
   ({ pane } = work);
   pane.setDefaultTimeout(15_000);
   await work.app.evaluate(({ webContents }) => {
      const handlers = webContents.getAllWebContents().find((one) => one.getURL().endsWith('ai.html')).ipc._invokeHandlers;
      globalThis.held = {};
      for (const channel of ['files:open', 'files:save']) {
         const call = handlers.get(channel);
         handlers.set(channel, async (event, id, name, ...rest) => {
            const how = globalThis.held[`${channel} ${name}`];
            if (how?.fails > 0) {
               how.fails -= 1;
               throw new Error('EBUSY: resource busy or locked');
            }
            const answer = call(event, id, name, ...rest);
            if (how?.wait) await new Promise((done) => setTimeout(done, how.wait));
            while (how?.kept && globalThis.held[`${channel} ${name}`] === how) await new Promise((done) => setTimeout(done, 20));
            return answer;
         });
      }
   });
   // The wait of a double press is made longer, so the next file is there in time on a slow computer too.
   // VI: Khoảng chờ của bấm đúp được kéo dài, để trên máy chậm file kế tiếp cũng hiện kịp.
   await pane.evaluate(() => {
      const real = window.setTimeout.bind(window);
      window.setTimeout = (run, ms, ...rest) => real(run, ms === 300 ? 2000 : ms, ...rest);
   });
});
after(() => work?.end());

test('a double press and then another file: nothing is edited, and both files are as they were', async () => {
   await open(1, 'code1.ts');
   await second('code1.ts').dblclick();
   await back();
   await ticks('home1.md').first().waitFor();
   await later(2500);
   await untouched(1);
   assert.equal(await onDisk('code1.ts'), CODE);
   // Alone it still edits, and saves into its own file. VI: Bấm đúp bình thường thì vẫn sửa, và lưu vào đúng file của nó.
   await open(1, 'code1.ts');
   await second('code1.ts').dblclick();
   await box('code1.ts').waitFor();
   await pane.keyboard.press('Home');
   await pane.keyboard.type('// two\n');
   await pane.keyboard.press(SAVE);
   await until('it is saved', async () => (await onDisk('code1.ts')) === CODE.replace('export const two', '// two\nexport const two'));
   assert.equal(await onDisk('home1.md'), HOME(1));
});

test('an edit that waits for the reading after a save does not begin in the next file', async () => {
   await open(2, 'code2.ts');
   await second('code2.ts').click();
   await pane.keyboard.press('Enter');
   await box('code2.ts').waitFor();
   await pane.keyboard.type('// two\n');
   await hold('files:open', 'code2.ts', { wait: 3000 });
   await pane.keyboard.press(SAVE);
   await until('the rows are back', async () => (await box('code2.ts').count()) === 0);
   const saved = await onDisk('code2.ts');
   assert.match(saved, /\/\/ two/);
   await second('code2.ts').click();
   await pane.keyboard.press('Enter');
   await back();
   await ticks('home2.md').first().waitFor();
   await later(3200);
   await untouched(2);
   assert.equal(await onDisk('code2.ts'), saved);
});

test('a double press and then the tab closed: it comes back unedited', async () => {
   await open(3, 'code3.ts');
   await second('code3.ts').dblclick();
   await close('code3.ts');
   await later(2500);
   await reopen('code3.ts');
   await second('code3.ts').waitFor();
   assert.equal(await box('code3.ts').count(), 0);
   assert.equal(await onDisk('code3.ts'), CODE);
});

test('a tick that waits its turn does not reach the next file', async () => {
   await open(4, 'tasks4.md');
   // The first save ends only once the file is left: on a slow computer the second tick would else be saved before that, as it should.
   // VI: Lần lưu đầu chỉ xong khi đã rời file: trên máy chậm, nếu không thì tick thứ hai được lưu trước lúc đó, và như vậy là đúng.
   await hold('files:save', 'tasks4.md', { kept: true });
   await ticks('tasks4.md').nth(0).click();
   await ticks('tasks4.md').nth(1).click();
   await back();
   await ticks('home4.md').first().waitFor();
   await hold('files:save', 'tasks4.md', {});
   await later(2000);
   await untouched(4);
   assert.equal(await onDisk('tasks4.md'), TASKS.replace('[ ] One', '[x] One'));
});

test('a tick refused after its tab was closed leaves no edit behind', async () => {
   await open(5, 'tasks5.md');
   const other = `${TASKS}- [ ] Three\n`;
   await hold('files:save', 'tasks5.md', { wait: 1500 });
   // The page asks the disk every second: the press comes before it does. VI: Trang hỏi đĩa mỗi giây: cú bấm tới trước lần hỏi đó.
   await pane.evaluate(() => Object.defineProperty(document, 'hidden', { configurable: true, get: () => true }));
   await write('tasks5.md', other);
   await ticks('tasks5.md').first().click();
   await close('tasks5.md');
   await later(2000);
   await pane.evaluate(() => delete document.hidden);
   await reopen('tasks5.md');
   await file('tasks5.md').getByText('Three').first().waitFor();
   assert.equal(await file('tasks5.md').getByRole('alert').count(), 0);
   assert.equal(await onDisk('tasks5.md'), other);
});

test('a tick refused after the page shows what changed on disk still says so', async () => {
   await open(7, 'tasks7.md');
   const other = TASKS.replace('# Tasks', '# Other tasks');
   // Pressed on the old page, answered on the new one. VI: Bấm trên trang cũ, có câu trả lời khi đã là trang mới.
   for (const channel of ['files:open', 'files:save']) await hold(channel, 'tasks7.md', { kept: true });
   await write('tasks7.md', other);
   await ticks('tasks7.md').first().click();
   await hold('files:open', 'tasks7.md');
   await file('tasks7.md').getByText('Other tasks').waitFor();
   assert.equal(await file('tasks7.md').getByRole('alert').count(), 0);
   await hold('files:save', 'tasks7.md');
   await file('tasks7.md').getByRole('alert').getByText('This file changed on disk').waitFor();
   assert.equal(await onDisk('tasks7.md'), other);
   await file('tasks7.md').getByRole('button', { name: 'Use the file on disk' }).click();
   await file('tasks7.md').getByText('Other tasks').waitFor();
   assert.equal(await ticks('tasks7.md').first().isChecked(), false);
   assert.equal(await onDisk('tasks7.md'), other);
});

test('a file that could not be read once is read again by itself', async () => {
   await open(6, 'tasks6.md');
   await hold('files:open', 'tasks6.md', { fails: 1 });
   await write('tasks6.md', `${TASKS}- [ ] Four\n`);
   await file('tasks6.md').getByText('Four').waitFor({ timeout: 8000 });
});
