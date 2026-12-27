// Typing once into several terminals, in the real app (DTD-2112): each terminal says whether it gets it, an agent does not until asked,
// a paste of several lines asks first, and going to another desk or page, or zooming, ends it.
// VI: Gõ một lần vào nhiều terminal, trong app thật (DTD-2112): mỗi terminal nói rõ nó có nhận không, agent không nhận tới khi được chọn,
// VI: dán nhiều dòng thì hỏi trước, và sang bàn hay trang khác, hoặc phóng to ô, thì tắt.
import assert from 'node:assert/strict';
import { writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { after, before, test } from 'node:test';
import { pressTile, until } from './wait.mjs';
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
   await pressTile(tile(0), 'Type into every terminal in sight');
   await until('the marks', async () => (await marks()).split(',').length === 3);
};
// On a slow computer a shell may still be busy with the last command, and is then left out of the next line. VI: Trên máy chậm, shell có thể còn bận với lệnh trước, khi đó nó bị bỏ qua ở dòng kế tiếp.
const even = (all) => until('all at their prompt', async () => (await marks()) === all);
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

test('each terminal’s bar says its name, above its screen', async () => {
   for (const [id, name] of ['api', 'web', 'Claude'].entries()) {
      const bar = tile(id).locator('[data-tile-bar]');
      assert.equal(await bar.locator('strong').innerText(), name);
      const [{ y, height }, screen] = [await bar.boundingBox(), await tile(id).locator('.xterm-screen').boundingBox()];
      assert.ok(y + height <= screen.y, `${name}: the bar covers the screen`);
   }
});

test('what is typed in one goes to the marked ones, and only to them', async () => {
   await line(1, 'echo alone');
   await until('it ran', async () => (await has('alone')) === '010');
   await start();
   // The agent's terminal is left out. VI: Terminal của agent không nhận.
   assert.equal(await tile(2).locator('[data-typed-mark]').getAttribute('data-typed-mark'), 'off');
   assert.equal(await tile(0).locator('[data-typed-mark]').innerText(), 'Gets what you type');
   await even('on,on,off');
   await line(0, 'echo both-of-them');
   await until('it ran in both', async () => (await has('both-of-them')) === '110');
   await even('on,on,off');
   // The arrows bring back the same command everywhere. VI: Phím mũi tên gọi lại cùng một lệnh ở mọi nơi.
   await pane.keyboard.press('ArrowUp');
   await pane.keyboard.type('-again');
   await pane.keyboard.press('Enter');
   await until('and again', async () => (await has('both-of-them-again')) === '110');
   await shot('on');
   // Typed in one left out, it stays there. VI: Gõ ở terminal không nhận thì chỉ ở đó.
   await line(2, 'echo only-here');
   await until('there only', async () => (await has('only-here')) === '001');
   // Its mark would say "on" at once, but a shell still busy with that line is left out of the next one.
   // VI: Dấu của nó sẽ báo "on" ngay, nhưng shell còn bận với dòng đó thì bị bỏ qua ở dòng kế tiếp.
   await until('back at its prompt', async () => /[>$%#]\s*$/.test(await screen(2)));
   await tile(2).locator('[data-typed-mark]').click();
   await even('on,on,on');
   await line(1, 'echo all-three');
   await until('in all', async () => (await has('all-three')) === '111');
   await tile(2).locator('[data-typed-mark]').click();
   assert.equal(await tile(2).locator('[data-typed-mark]').getAttribute('data-typed-mark'), 'off');
});

test('several lines are asked about before they reach a shell that would run each one', { skip: !WINDOWS && 'its shells hold a paste until Enter' }, async () => {
   await tile(0).locator('.xterm-screen').click({ position: { x: 20, y: 80 } });
   // By the key: PowerShell would read the clipboard by itself, in each terminal and unasked. VI: Bằng phím: PowerShell sẽ tự đọc clipboard, ở từng terminal và không hỏi.
   // Copied right before each press: other test files use the same clipboard at the same time. VI: Chép ngay trước mỗi lần bấm: các file test khác dùng chung clipboard cùng lúc.
   const pasted = async () => {
      await work.app.evaluate(({ clipboard }) => clipboard.writeText('echo first-line\necho second-line'));
      await pane.keyboard.press('Control+V');
   };
   await even('on,on,off');
   await pasted();
   const question = pane.getByRole('dialog').filter({ hasText: 'Paste 2 lines into 2 terminals?' });
   await question.waitFor();
   assert.equal(await has('first-line'), '000');
   // The question has the keys, whole window and all: nothing typed now reaches a shell. VI: Câu hỏi giữ bàn phím và nằm trên cả cửa sổ: chữ gõ lúc này không tới shell nào.
   const focused = () => question.evaluate((box) => (box.contains(document.activeElement) ? document.activeElement.textContent : ''));
   assert.equal(await focused(), 'Cancel');
   assert.equal(await question.evaluate((box) => !box.closest('[data-tile]')), true);
   await shot('question');
   await pane.keyboard.type('qq');
   await pane.keyboard.press('Tab');
   assert.equal(await focused(), 'Paste');
   await pane.keyboard.press('Tab');
   assert.equal(await question.getByRole('checkbox').evaluate((box) => box === document.activeElement), true);
   await tile(1).locator('.xterm-helper-textarea').evaluate((box) => box.focus());
   assert.equal(await question.evaluate((box) => box.contains(document.activeElement)), true);
   await pane.keyboard.press('Escape');
   await question.waitFor({ state: 'detached' });
   assert.equal(await has('qq'), '000');
   assert.equal(await tile(0).evaluate((box) => box.contains(document.activeElement)), true);
   await pasted();
   await question.getByRole('button', { name: 'Paste', exact: true }).click();
   await until('in both', async () => (await has('second-line')) === '110');
   await pane.keyboard.press('Enter');
});

test('a password typed at a prompt of one terminal reaches no other, and words typed into several name no tab', async () => {
   const names = () => pane.locator('[data-tab-row]').allInnerTexts();
   assert.doesNotMatch((await names()).join(), /all-three|both-of-them|second-line/);
   // The shell gets to the second command only after typing together is off. VI: Shell chỉ tới lệnh thứ hai sau khi đã tắt gõ chung.
   await even('on,on,off');
   await line(0, WINDOWS ? 'Start-Sleep 4' : 'sleep 4');
   await line(0, 'echo typed-ahead');
   await pressTile(tile(0), 'Stop typing into several terminals');
   await until('it ran late', async () => (await screen(1)).split('typed-ahead').length > 2);
   assert.doesNotMatch((await names()).join(), /typed-ahead/);
   await line(0, WINDOWS ? '$x = Read-Host -AsSecureString asks' : 'printf asks; read -s x');
   await until('it asks', async () => /asks:?\s*$/.test((await screen(0)).trimEnd()));
   await start();
   await until('the other is left out', async () => (await tile(1).locator('[data-typed-mark]').innerText()).includes('Left out for now'));
   assert.equal(await marks(), 'on,left,off');
   await shot('password');
   await line(0, 'hunter2');
   await until('the shell is back', async () => (await tile(1).locator('[data-typed-mark]').innerText()).includes('Gets what you type'));
   await line(0, 'echo after-it');
   await until('both again', async () => (await has('after-it')) === '110');
   assert.equal(await has('hunter2'), '000');
   assert.doesNotMatch((await names()).join(), /hunter2|after-it/);
});

test('a terminal that is done in the middle of a line is still left out of it, and its mark says so', async () => {
   await even('on,on,off');
   await tile(1).locator('[data-typed-mark]').click();
   await line(1, WINDOWS ? 'Start-Sleep 3' : 'sleep 3');
   await tile(1).locator('[data-typed-mark]').click();
   await tile(0).locator('.xterm-screen').click({ position: { x: 20, y: 80 } });
   await even('on,left,off');
   await pane.keyboard.type('echo kept-');
   await until('it is done', async () => /checkout\S*( [%$#])?$/.test((await screen(1)).trimEnd()));
   await pane.waitForTimeout(500);
   assert.equal(await marks(), 'on,left,off');
   await pane.keyboard.type('half');
   assert.equal(await marks(), 'on,left,off');
   await until('here only', async () => (await has('half')) === '100');
   await pane.keyboard.press('Enter');
   await even('on,on,off');
   await line(0, 'echo next-line');
   await until('in both', async () => (await has('next-line')) === '110');
   assert.equal(await has('kept-'), '100');
});

test('it ends when the desk, the page or the tiles change', async () => {
   await pane.locator('[data-desk-tab]').click();
   await pane.locator('[data-worktree-tab]', { hasText: 'Checkout' }).click();
   await tile(0).waitFor();
   assert.equal(await marks(), '');
   await line(0, 'echo after-the-desk');
   await until('here only', async () => (await has('after-the-desk')) === '100');
   await start();
   await pressTile(tile(1), 'Zoom tile');
   await pressTile(tile(1), 'Leave zoom');
   await tile(0).waitFor();
   assert.equal(await marks(), '');
   await start();
   // One put on the shelf stops getting it. VI: Terminal được cất vào khay thì thôi nhận.
   await pressTile(tile(1), /^Put on the shelf/);
   await line(0, 'echo without-it');
   await until('here only', async () => (await screen(0)).includes('without-it'));
   await pane.locator('[data-shelf]:visible [data-shelved]').getByRole('button').first().click();
   await tile(1).waitFor();
   assert.equal(await tile(1).locator('[data-typed-mark]').getAttribute('data-typed-mark'), 'off');
   assert.equal((await screen(1)).includes('without-it'), false);
   await pressTile(tile(0), 'Stop typing into several terminals');
   assert.equal(await marks(), '');
});
