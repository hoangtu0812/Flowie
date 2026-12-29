// Renaming a session in the real app (DTD-2193): from the bar of its tile, from the list and from the palette, in every layout; an
// empty name gives the automatic one back, and a name stays after the app was closed.
// VI: Đổi tên phiên trong app thật (DTD-2193): từ thanh của ô, từ danh sách và từ bảng lệnh, ở mọi bố cục; để trống thì trở lại tên tự
// VI: động, và tên đã đặt còn nguyên sau khi đóng app.
import assert from 'node:assert/strict';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, test } from 'node:test';
import { pressTile, until } from './wait.mjs';
import { claudeOnPath, openWorkspaceApp } from './workspace-app.mjs';

const KEY = process.platform === 'darwin' ? 'Meta' : 'Control';
let work, bin;
const pane = () => work.pane;
const tile = (id) => pane().locator(`[data-tile="${id}"]:visible`);
const head = (id) => tile(id).locator('[data-tile-bar] strong');
const box = (from) => from.getByRole('textbox', { name: 'Tab name' });
const row = (id) => pane().locator(`[data-desk-list] [data-tab-row="${id}"]`);
const [TERMINAL, CHAT] = ['tab-0', 'tab-1'];
const typing = (id) => pane().evaluate((id) => document.activeElement?.matches(`[data-tile="${id}"] textarea`), id);
const command = async (words) => {
   await pane().keyboard.press(`${KEY}+k`);
   await pane().getByRole('dialog').getByRole('combobox').fill(words);
   await pane().getByRole('dialog').getByRole('option', { name: words }).first().click();
};

before(async () => {
   bin = await mkdtemp(join(tmpdir(), 'flowie-rename-'));
   work = await openWorkspaceApp({
      env: await claudeOnPath(bin),
      settings: { defaultAgent: 'claude' },
      tabs: [
         { contentType: 'terminal', label: 'Terminal' },
         { contentType: 'agent-session', chatId: '50000000-0000-4000-8000-000000002193', launchAgent: 'claude', label: 'Claude Code' },
      ],
      make: async (repository, git) => {
         await writeFile(join(repository, 'readme.md'), '# Read me\n');
         git('add', '-A');
         git('commit', '-q', '-m', 'first version');
      },
   });
   pane().setDefaultTimeout(15_000);
   for (const id of [TERMINAL, CHAT]) await tile(id).waitFor();
});
after(async () => {
   await work?.end();
   await rm(bin, { recursive: true, force: true });
});

test('a terminal and a chat are renamed from the bar of their tile, also when another tile is in front', async () => {
   for (const [id, other, name] of [[TERMINAL, CHAT, 'Dev server'], [CHAT, TERMINAL, 'Fee rules']]) {
      await tile(other).locator('[data-tile-bar]').click({ position: { x: 60, y: 10 } });
      await until('the other tile in front', async () => (await tile(other).getAttribute('data-front')) !== null);
      await pressTile(tile(id), 'Rename');
      await box(tile(id)).fill(name);
      await pane().keyboard.press('Enter');
      await until(`${name} in the bar`, async () => (await head(id).innerText()) === name);
      await until(`${name} in the list`, async () => (await row(id).innerText()).includes(name));
      await until('the keys in the terminal or the message box again', () => typing(id));
   }
   await work.shot('rename-head');
});

test('Escape keeps the name, and an empty one gives the automatic name back', async () => {
   await pressTile(tile(CHAT), 'Rename');
   await work.shot('rename-box');
   await box(tile(CHAT)).fill('Dropped');
   await pane().keyboard.press('Escape');
   await until('the old name', async () => (await head(CHAT).innerText()) === 'Fee rules');
   await pressTile(tile(CHAT), 'Rename');
   await box(tile(CHAT)).fill('   ');
   await pane().keyboard.press('Enter');
   await until('the automatic name', async () => /^Claude/.test(await head(CHAT).innerText()));
   assert.ok((await row(CHAT).innerText()).includes('Claude Code'));
});

test('the palette and the button in the list rename too, by the keyboard alone', async () => {
   await tile(CHAT).locator('[data-tile-bar]').click({ position: { x: 60, y: 10 } });
   await command('Rename this session');
   await box(tile(CHAT)).fill('From the palette');
   await pane().keyboard.press('Enter');
   await until('the name from the palette', async () => (await row(CHAT).innerText()).includes('From the palette'));

   const button = row(CHAT).getByRole('button', { name: 'Rename From the palette' });
   await row(CHAT).getByRole('button', { name: 'From the palette', exact: true }).focus();
   await pane().keyboard.press('Tab');
   assert.ok(await button.evaluate((one) => one === document.activeElement), 'Tab goes from the name to its button');
   await until('the button in sight', async () => (await button.evaluate((one) => getComputedStyle(one).opacity)) === '1');
   const end = row(CHAT).locator('[data-row-end]');
   assert.ok(!(await end.count()) || !(await end.isVisible()), 'the state makes room for the button');
   assert.equal(await row(CHAT).locator('[data-row-open]').evaluate((one) => getComputedStyle(one).paddingRight), '44px');
   await work.shot('rename-list-button');
   await pane().keyboard.press('Enter');
   await box(row(CHAT)).fill(`  ${'x'.repeat(100)}  `);
   await pane().keyboard.press('Enter');
   await until('a name of 80 letters', async () => (await head(CHAT).innerText()) === 'x'.repeat(80));
});

test('every layout offers it in the bar and in the list, and a name stays over a restart', async () => {
   for (const [layout, name] of [['joined', 'Joined'], ['side', 'Tabs at the side'], ['loose', 'Loose tiles']]) {
      await command(`Layout: ${name}`);
      await pressTile(tile(CHAT), 'Rename');
      await box(tile(CHAT)).fill(`Chat ${layout}`);
      await pane().keyboard.press('Enter');
      await until(`Chat ${layout}`, async () => (await head(CHAT).innerText()) === `Chat ${layout}`);
      await row(CHAT).hover();
      await row(CHAT).getByRole('button', { name: `Rename Chat ${layout}` }).click();
      await work.shot(`rename-list-${layout}`);
      await pane().keyboard.press('Escape');
      await until('the box gone, the name kept', async () => !(await box(row(CHAT)).count()) && (await row(CHAT).innerText()).includes(`Chat ${layout}`));
   }
   await work.reopen();
   await until('the names kept', async () => (await row(CHAT).innerText()).includes('Chat loose') && (await row(TERMINAL).innerText()).includes('Dev server'));
});
