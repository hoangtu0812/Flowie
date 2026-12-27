// Choosing a theme by looking at it (DTD-2156), in the real app: moving over the list paints the window at once and writes nothing, Enter
// keeps, Escape and a press outside give the old theme back, and a name is found without its accents.
// VI: Chọn theme bằng cách nhìn (DTD-2156), trong app thật: đi trong danh sách là vẽ lại cửa sổ ngay và không ghi gì, Enter để giữ, Esc và bấm
// VI: ra ngoài trả lại theme cũ, và tìm được tên khi gõ không đúng dấu.
import assert from 'node:assert/strict';
import { existsSync, readFileSync, rmSync } from 'node:fs';
import { mkdtemp, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, test } from 'node:test';
import { openWorkspaceApp } from './workspace-app.mjs';
import { until } from './wait.mjs';

let work, pane, themes;
const kept = () => existsSync(join(themes, 'active.json')) && JSON.parse(readFileSync(join(themes, 'active.json'), 'utf8')).id;
const painted = () => pane.evaluate(() => document.documentElement.style.getPropertyValue('--background'));
const picker = () => pane.getByRole('combobox', { name: 'Find a theme' });
const option = (id) => pane.locator(`[data-theme-option="${id}"]`);
const chosen = () => pane.locator('[data-theme-option][aria-selected=true]').getAttribute('data-theme-option');
const open = async () => {
   await pane.keyboard.press('ControlOrMeta+k');
   await pane.getByRole('combobox', { name: 'Command palette' }).fill('change theme');
   await pane.keyboard.press('Enter');
   await picker().waitFor();
   await option('nord').waitFor();
};
const shot = async (name) => process.env.FLOWIE_SHOTS && pane.screenshot({ path: join(process.env.FLOWIE_SHOTS, `${name}.png`) });

before(async () => {
   themes = await mkdtemp(join(tmpdir(), 'flowie-picker-'));
   work = await openWorkspaceApp({
      env: { FLOWIE_THEMES_DIR: themes },
      settings: { usage: { claude: false, codex: false, antigravity: false, show: 'used' } },
      tabs: [{ contentType: 'terminal', label: 'Server' }, { contentType: 'git', label: 'Git' }, { contentType: 'file', path: 'sum.ts', label: 'sum.ts' }],
      make: async (repository, git) => {
         await writeFile(join(repository, 'sum.ts'), "// Adds.\nexport const sum = (a: number, b: number): string => 'total ' + (a + b + 1);\n");
         git('add', '-A');
         git('commit', '-q', '-m', 'first version');
      },
   });
   pane = work.pane;
   pane.setDefaultTimeout(15_000);
   await pane.locator('.xterm').first().waitFor();
   // Ctrl+K belongs to a terminal that has the keys. VI: Ctrl+K thuộc về terminal đang giữ phím.
   await pane.locator('[data-tile][data-tab-kind="git"] [data-tile-bar]').click({ position: { x: 60, y: 10 } });
});
after(async () => {
   await work?.end();
   if (themes) rmSync(themes, { recursive: true, force: true });
});

test('moving over the list paints the whole window and writes nothing; Escape gives the old look back', async () => {
   await open();
   assert.equal(await chosen(), '', 'it starts on what is in use');
   assert.match(await option('').innerText(), /in use/);
   // The palette's own veil may still be fading out. VI: Lớp phủ của bảng lệnh có thể còn đang mờ dần.
   assert.equal(await pane.locator('.veil:not(.leaving *)').count(), 0, 'nothing lies over the window');
   const order = await pane.locator('[data-theme-option]').evaluateAll((all) => all.map((one) => one.dataset.themeOption));
   assert.equal(new Set(order).size, order.length);
   for (const id of ['deep-night', 'blue-steel']) assert.ok(order.includes(id));
   const looks = new Set();
   for (const id of order.slice(1)) {
      await pane.keyboard.press('ArrowDown');
      await until(id, async () => (await chosen()) === id);
      const look = await pane.evaluate(() => {
         const root = getComputedStyle(document.documentElement);
         return { hot: root.getPropertyValue('--hot'), code: root.getPropertyValue('--code-keyword'), ground: root.getPropertyValue('--background'), text: getComputedStyle(document.querySelector('.xterm')).color, dark: document.documentElement.classList.contains('dark') };
      });
      looks.add(JSON.stringify(look));
      if (id === 'deep-night' || id === 'solarized-light') await shot(`picker-${id}`);
   }
   assert.equal(looks.size, order.length - 1, 'each one looks its own way');
   await pane.keyboard.press('ArrowDown');
   assert.equal(await chosen(), '', 'after the last comes the first');
   await pane.keyboard.press('ArrowUp');
   assert.equal(await chosen(), order.at(-1));
   assert.equal(kept(), false);
   // Read as it fades out: its box must not jump back to the start of coming in. VI: Đọc lúc nó đang mờ dần: hộp không được nhảy về lúc bắt đầu hiện ra.
   await pane.evaluate(() => {
      window.left = [];
      new MutationObserver((all) => all.forEach(({ addedNodes }) => addedNodes.forEach((one) => one.className === 'leaving' && window.left.push(one.querySelectorAll('.pop-in').length)))).observe(document.body, { childList: true });
   });
   await pane.keyboard.press('Escape');
   await picker().waitFor({ state: 'detached' });
   assert.deepEqual(await pane.evaluate(() => window.left), [0]);
   assert.equal(await painted(), '');
   assert.equal(kept(), false);
});

test('a name is found without its accents and by its light or dark; Enter keeps it', async () => {
   await open();
   await picker().pressSequentially('dèep');
   assert.equal(await pane.locator('[data-theme-option]').count(), 1);
   assert.equal(await painted(), '#080b11');
   await pane.keyboard.press('Enter');
   await picker().waitFor({ state: 'detached' });
   assert.equal(await painted(), '#080b11');
   await until('it is written', () => kept() === 'deep-night');
   assert.equal(await painted(), '#080b11');
   assert.equal(await pane.evaluate(() => document.documentElement.style.getPropertyValue('--hot')), '#7db0ff');

   await open();
   assert.equal(await chosen(), 'deep-night');
   await pane.getByRole('button', { name: 'Light', exact: true }).click();
   assert.ok((await pane.locator('[data-theme-option]').evaluateAll((all) => all.map((one) => one.dataset.themeOption))).includes('one-light'));
   assert.equal(await option('nord').count(), 0);
   assert.equal(await pane.evaluate(() => document.documentElement.classList.contains('dark')), false, 'the first of them is looked at');
   await pane.keyboard.press('ArrowDown');
});

test('the pointer looks too, a press outside restores, and a press on a row keeps', async () => {
   await pane.getByRole('button', { name: 'All', exact: true }).click();
   await option('nord').hover();
   await until('Nord', async () => (await painted()) === '#2e3440');
   await pane.mouse.click(5, 400);
   await picker().waitFor({ state: 'detached' });
   assert.equal(await painted(), '#080b11');
   assert.equal(kept(), 'deep-night');
   await open();
   await option('nord').click();
   await until('Nord kept', () => kept() === 'nord');
   await open();
   await option('').click();
   await until('the system again', () => kept() === false);
   assert.equal(await painted(), '');
});
