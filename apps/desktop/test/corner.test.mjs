// One agent or terminal kept in the corner, in the real app (DTD-2112): it goes on there while another desk or page is in sight, takes
// no keys by itself, is read and answered in place, and is found again after a restart.
// VI: Một agent hoặc terminal được giữ ở góc, trong app thật (DTD-2112): nó chạy tiếp ở đó khi đang xem bàn hay trang khác, không tự
// VI: giành bàn phím, đọc và trả lời được ngay tại chỗ, và vẫn còn sau khi mở lại app.
import assert from 'node:assert/strict';
import { writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { after, before, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { pressTile, until } from './wait.mjs';
import { openWorkspaceApp } from './workspace-app.mjs';

const CLAUDE = fileURLToPath(new URL('fixtures/fake-claude.mjs', import.meta.url));
const BOTH = process.platform === 'darwin' ? 'Meta+Alt' : 'Control+Alt';
let work, pane;
const corner = () => pane.locator('[data-corner]');
const tile = (kind) => pane.locator(`[data-tile][data-tab-kind="${kind}"]:visible`);
const project = () => pane.locator('[data-worktree-tab]', { hasText: 'Checkout' });
const shared = () => pane.locator('[data-desk-tab]');
const at = () => corner().getAttribute('data-corner');
const counted = async () => Math.max(0, ...[...(await corner().locator('.xterm-rows').innerText()).matchAll(/count (\d+)/g)].map(([, number]) => Number(number)));
const inCorner = () => pane.evaluate(() => !!document.activeElement?.closest('[data-corner]'));
const shot = async (name) => {
   if (!process.env.FLOWIE_SHOTS) return;
   await pane.waitForTimeout(600);
   await work.shot(`corner-${name}-light`);
   await work.theme('dark');
   await pane.waitForTimeout(500);
   await work.shot(`corner-${name}-dark`);
   await work.theme('light');
   await pane.waitForTimeout(300);
};

before(async () => {
   work = await openWorkspaceApp({
      env: { FLOWIE_CLAUDE_PATH: CLAUDE },
      tabs: [
         { contentType: 'terminal', label: 'Server' },
         { contentType: 'agent-session', launchAgent: 'claude', chatId: '50000000-0000-4000-8000-000000000001', label: 'Weekly report', customLabel: 'Weekly report' },
         { contentType: 'git', label: 'Git' },
      ],
      make: async (repository, git) => {
         await writeFile(join(repository, 'readme.md'), '# Read me\n');
         git('add', '-A');
         git('commit', '-q', '-m', 'first');
      },
   });
   pane = work.pane;
   pane.setDefaultTimeout(15_000);
   await writeFile(join(work.folder, 'counts.mjs'), "let count = 0;\nsetInterval(() => console.log('count ' + ++count), 50);\n");
});
after(() => work?.end());

test('a terminal kept in the corner goes on over another desk, takes no keys by itself, and can be typed into', async () => {
   await until('the shell', async () => /checkout/.test((await tile('terminal').locator('.xterm-rows').innerText()).replaceAll('\n', '')));
   await tile('terminal').locator('.xterm-screen').click();
   await pane.keyboard.type(`node "${join(work.folder, 'counts.mjs').replaceAll('\\', '/')}"`);
   await pane.keyboard.press('Enter');
   const places = () => pane.locator('[data-tile]:visible').evaluateAll((all) => all.map((one) => [one.dataset.tabKind, one.style.cssText].join(' ')).sort());
   const before = await places();
   // Pressed on its own desk, it shrinks at once, and goes back to the very same place. VI: Bấm ngay trên bàn của nó thì nó thu lại ngay, và trở về đúng chỗ cũ.
   await pressTile(tile('terminal'), /^Shrink into the corner/);
   await corner().waitFor();
   assert.equal(await tile('terminal').count(), 0);
   await shot('own-desk');
   await corner().getByRole('button', { name: /^Back to its place/ }).click();
   await tile('terminal').waitFor();
   assert.equal(await corner().count(), 0);
   await until('the same places', async () => JSON.stringify(await places()) === JSON.stringify(before));
   // By the key, with the keys in it: they go to the tile now in front, not along to the corner. VI: Bằng phím tắt, khi nó đang giữ bàn phím: phím sang ô nay ở trước, không đi theo tới góc.
   await tile('terminal').locator('.xterm-screen').click();
   await pane.keyboard.press(`${BOTH}+p`);
   await corner().waitFor();
   await until('the keys elsewhere', async () => !(await inCorner()));
   await pane.waitForTimeout(400);
   assert.equal(await inCorner(), false);
   await shared().click();
   await corner().waitFor();
   await until('it goes on', async () => (await counted()) > 5);
   const once = await counted();
   await until('and on', async () => (await counted()) > once);
   assert.equal(await inCorner(), false);
   assert.match(await corner().innerText(), /Checkout/);
   await shot('terminal');
   await corner().locator('.xterm-screen').click();
   assert.equal(await inCorner(), true);
   await pane.keyboard.press('Control+C');
   await until('it stopped', async () => {
      const last = await counted();
      await pane.waitForTimeout(300);
      return last === (await counted());
   });
   // Its name leads to its desk, where the tile has it again. VI: Tên của nó dẫn về bàn của nó, nơi ô lại hiện nó.
   await corner().locator('strong').first().click();
   await until('its tile in front', async () => (await tile('terminal').getAttribute('data-front')) === 'true');
   assert.equal(await corner().count(), 0);
   assert.match(await tile('terminal').locator('.xterm-rows').innerText(), /count/);
});

test('an agent in the corner is answered there, and no second card asks the same', async () => {
   await tile('agent-session').locator('[data-tile-bar]').click({ position: { x: 60, y: 20 } });
   await pane.keyboard.press(`${BOTH}+p`);
   await shared().click();
   await corner().getByText('Weekly report').waitFor();
   assert.equal(await inCorner(), false);
   const box = corner().locator('.composer textarea');
   await box.click();
   await pane.keyboard.type('please write the file');
   await pane.keyboard.press('Enter');
   await corner().getByRole('button', { name: /^Allow/ }).first().waitFor();
   await pane.waitForTimeout(300);
   assert.equal(await pane.locator('[data-reply-card]').count(), 0);
   await shot('agent');
   await corner().getByRole('button', { name: /^Allow/ }).first().click();
   await corner().getByText('Done writing.').waitFor();
});

const settled = () => pane.evaluate(() => Promise.all(document.getAnimations().filter((one) => one.effect.getTiming().iterations === 1).map((one) => one.finished.catch(() => {}))).then(() => {}));
test('it goes to any corner, stays over Settings and after a restart, and leaves when asked or closed', async () => {
   assert.equal(await at(), 'bottom-right');
   const seen = [];
   for (let step = 0; step < 4; step++) {
      await corner().getByRole('button', { name: 'Move to the next corner' }).click();
      seen.push(await at());
      await settled();
      const [box, room] = [await corner().boundingBox(), await pane.locator('main').boundingBox()];
      assert.equal(box.x + box.width / 2 < room.x + room.width / 2, seen.at(-1).endsWith('left'));
   }
   assert.deepEqual(seen, ['bottom-left', 'top-left', 'top-right', 'bottom-right']);
   // Taken by its bar, and that is no press on its name. VI: Cầm bằng thanh của nó, và đó không phải là bấm vào tên.
   const name = await corner().locator('strong').first().boundingBox();
   await pane.mouse.move(name.x + 8, name.y + 8);
   await pane.mouse.down();
   await pane.mouse.move(name.x - 200, name.y - 200, { steps: 4 });
   await pane.mouse.move(200, 160, { steps: 4 });
   await pane.mouse.up();
   await until('the top left corner', async () => (await at()) === 'top-left');
   assert.equal(await shared().getAttribute('aria-selected'), 'true');
   await corner().getByRole('button', { name: 'Move to the next corner' }).click();
   await pane.waitForTimeout(500);
   await pane.locator('[data-title-bar]').getByRole('button', { name: 'Settings' }).or(pane.getByRole('button', { name: 'Settings' })).first().click();
   await corner().waitFor();
   await work.reopen();
   pane = work.pane;
   await corner().getByText('Weekly report').waitFor();
   assert.equal(await at(), 'top-right');
   await corner().getByText('Done writing.').waitFor();
   await corner().getByRole('button', { name: /^Back to its place/ }).click();
   await corner().waitFor({ state: 'detached' });
   await project().click();
   await tile('agent-session').locator('[data-tile-bar]').click({ position: { x: 60, y: 20 } });
   await pane.keyboard.press(`${BOTH}+p`);
   // Its tab stands on the shelf of its own desk meanwhile. VI: Trong lúc đó tab của nó nằm trên khay của chính bàn đó.
   await corner().waitFor();
   const [box, shelf] = [await corner().boundingBox(), await pane.locator('[data-shelf]:visible').boundingBox()];
   assert.ok(box.y + box.height <= shelf.y || box.y > shelf.y + shelf.height);
   await pane.locator('[data-shelf]:visible [data-shelved]', { hasText: 'Weekly report' }).hover();
   await pane.locator('[data-shelf]:visible').getByRole('button', { name: 'Close Weekly report' }).click();
   await corner().waitFor({ state: 'detached' });
});
