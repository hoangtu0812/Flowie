// Typing once into several terminals, in the real app (DTD-2112): each terminal says whether it gets it, an agent does not until asked,
// a paste of several lines asks first, and going to another desk or page, or zooming, ends it.
// VI: Gõ một lần vào nhiều terminal, trong app thật (DTD-2112): mỗi terminal nói rõ nó có nhận không, agent không nhận tới khi được chọn,
// VI: dán nhiều dòng thì hỏi trước, và sang bàn hay trang khác, hoặc phóng to ô, thì tắt.
import assert from 'node:assert/strict';
import { writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { after, before, test } from 'node:test';
import { until } from './wait.mjs';
import { openWorkspaceApp } from './workspace-app.mjs';

const WINDOWS = process.platform === 'win32';
let work, pane;
const tile = (id) => pane.locator(`[data-tile="tab-${id}"]:visible`);
const marks = () => pane.locator('[data-typed-mark]:visible').evaluateAll((all) => all.map((one) => one.dataset.typedMark).join());
const screen = async (id) => (await tile(id).locator('.xterm-rows').innerText()).replaceAll('\n', '');
const has = async (word) => (await Promise.all([0, 1, 2].map(async (id) => (await screen(id)).includes(word)))).map(Number).join('');
const line = async (id, text) => {
   await tile(id).locator('.xterm-screen').click({ position: { x: 20, y: 80 } });
   await pane.keyboard.type(text);
   await pane.keyboard.press('Enter');
};
const start = async () => {
   await tile(0).hover();
   await tile(0).getByRole('button', { name: 'Type into every terminal in sight' }).click();
   await until('the marks', async () => (await marks()).split(',').length === 3);
};
const shot = async (name) => {
   if (!process.env.FLOWIE_SHOTS) return;
   await pane.waitForTimeout(600);
   await work.shot(`together-${name}-light`);
   await work.theme('dark');
   await pane.waitForTimeout(500);
   await work.shot(`together-${name}-dark`);
   await work.theme('light');
   await pane.waitForTimeout(300);
};

before(async () => {
   work = await openWorkspaceApp({
      tabs: [{ contentType: 'terminal', label: 'api' }, { contentType: 'terminal', label: 'web' }, { contentType: 'terminal', label: 'Claude', launchAgent: 'claude' }],
      make: async (repository, git) => {
         await writeFile(join(repository, 'readme.md'), '# Read me\n');
         git('add', '-A');
         git('commit', '-q', '-m', 'first');
      },
   });
   pane = work.pane;
   pane.setDefaultTimeout(15_000);
   await until('three shells', async () => (await has('checkout')) === '111');
});
after(() => work?.end());

test('what is typed in one goes to the marked ones, and only to them', async () => {
   await line(1, 'echo alone');
   await until('it ran', async () => (await has('alone')) === '010');
   await start();
   // The agent's terminal is left out. VI: Terminal của agent không nhận.
   assert.equal(await tile(2).locator('[data-typed-mark]').getAttribute('data-typed-mark'), 'off');
   assert.equal(await tile(0).locator('[data-typed-mark]').innerText(), 'Gets what you type');
   await line(0, 'echo both-of-them');
   await until('it ran in both', async () => (await has('both-of-them')) === '110');
   // The arrows bring back the same command everywhere. VI: Phím mũi tên gọi lại cùng một lệnh ở mọi nơi.
   await pane.keyboard.press('ArrowUp');
   await pane.keyboard.type('-again');
   await pane.keyboard.press('Enter');
   await until('and again', async () => (await has('both-of-them-again')) === '110');
   await shot('on');
   // Typed in one left out, it stays there. VI: Gõ ở terminal không nhận thì chỉ ở đó.
   await line(2, 'echo only-here');
   await until('there only', async () => (await has('only-here')) === '001');
   await tile(2).locator('[data-typed-mark]').click();
   await line(1, 'echo all-three');
   await until('in all', async () => (await has('all-three')) === '111');
   await tile(2).locator('[data-typed-mark]').click();
   assert.equal(await tile(2).locator('[data-typed-mark]').getAttribute('data-typed-mark'), 'off');
});

test('several lines are asked about before they reach a shell that would run each one', { skip: !WINDOWS && 'its shells hold a paste until Enter' }, async () => {
   await tile(0).locator('.xterm-screen').click({ position: { x: 20, y: 80 } });
   await pane.evaluate(() => {
      const data = new DataTransfer();
      data.setData('text/plain', 'echo first-line\necho second-line');
      document.activeElement.dispatchEvent(new ClipboardEvent('paste', { clipboardData: data, bubbles: true, cancelable: true }));
   });
   await pane.getByText('Paste 2 lines into 2 terminals?').waitFor();
   assert.equal(await has('first-line'), '000');
   await pane.getByRole('button', { name: 'Paste', exact: true }).click();
   await until('in both', async () => (await has('second-line')) === '110');
   await pane.keyboard.press('Enter');
});

test('it ends when the desk, the page or the tiles change', async () => {
   await pane.locator('[data-desk-tab]').click();
   await pane.locator('[data-worktree-tab]', { hasText: 'Checkout' }).click();
   await tile(0).waitFor();
   assert.equal(await marks(), '');
   await line(0, 'echo after-the-desk');
   await until('here only', async () => (await has('after-the-desk')) === '100');
   await start();
   await tile(1).hover();
   await tile(1).getByRole('button', { name: 'Zoom tile' }).click();
   await tile(1).hover();
   await tile(1).getByRole('button', { name: 'Leave zoom' }).click();
   await tile(0).waitFor();
   assert.equal(await marks(), '');
   await start();
   // One put on the shelf stops getting it. VI: Terminal được cất vào khay thì thôi nhận.
   await tile(1).hover();
   await tile(1).getByRole('button', { name: /^Put on the shelf/ }).click();
   await line(0, 'echo without-it');
   await until('here only', async () => (await screen(0)).includes('without-it'));
   await pane.locator('[data-shelf]:visible [data-shelved]').getByRole('button').first().click();
   await tile(1).waitFor();
   assert.equal(await tile(1).locator('[data-typed-mark]').getAttribute('data-typed-mark'), 'off');
   assert.equal((await screen(1)).includes('without-it'), false);
   await tile(0).hover();
   await tile(0).getByRole('button', { name: 'Stop typing into several terminals' }).click();
   assert.equal(await marks(), '');
});
