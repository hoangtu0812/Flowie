// The bars of a narrow tile: whatever the tile shows, zoom, shelf and close are there, and every button in sight lies inside the
// tile with nothing over it. What has no room goes away or into a menu.
// VI: Các thanh của ô hẹp: ô đang hiện gì thì nút phóng to, cất vào khay và đóng cũng có, và mọi nút đang thấy đều nằm trong ô,
// VI: không bị gì che. Thứ không đủ chỗ thì ẩn đi hoặc vào menu.
import assert from 'node:assert/strict';
import { readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { after, before, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { callDaemon, pressTile, showTab, until } from './wait.mjs';
import { openWorkspaceApp } from './workspace-app.mjs';

const CLAUDE = fileURLToPath(new URL('fixtures/fake-claude.mjs', import.meta.url));
const chat = (chatId) => ({ contentType: 'agent-session', launchAgent: 'claude', chatId, label: 'Weekly report' });
let work, pane;

before(async () => {
   work = await openWorkspaceApp({
      make: async (repository, git) => {
         await writeFile(join(repository, 'readme.md'), '# Read me\n');
         await writeFile(join(repository, 'logo.svg'), '<svg xmlns="http://www.w3.org/2000/svg" width="40" height="40"><rect width="40" height="40"/></svg>\n');
         git('add', '-A');
         git('commit', '-q', '-m', 'first');
         await writeFile(join(repository, 'readme.md'), '# Read me\nchanged\n');
      },
      env: { FLOWIE_CLAUDE_PATH: CLAUDE },
      tabs: [
         { contentType: 'file', path: 'readme.md' },
         { contentType: 'file', path: 'logo.svg' },
         { contentType: 'diff', path: 'readme.md', untracked: false },
         { contentType: 'git', label: 'Git' },
         { contentType: 'checks', label: 'Checks' },
         { contentType: 'processes', label: 'Processes' },
         { contentType: 'workers', label: 'Workers', path: 'chat:40000000-0000-4000-8000-000000000001' },
         { contentType: 'tasks', label: 'Tasks' },
         { contentType: 'browser', path: 'http://localhost:1/', label: 'Browser' },
         chat('40000000-0000-4000-8000-000000000001'),
         { contentType: 'terminal', label: 'Server' },
      ],
   });
   pane = work.pane;
   await pane.locator('[data-tile]').first().waitFor();
});
after(() => work?.end());

test('zoom, shelf and close can be pressed in every kind of tile, 200 to 520 px wide, in both languages', { timeout: 600_000 }, async () => {
   const wrong = [];
   for (const kind of ['file readme.md', 'file readme.md source', 'file logo.svg', 'file logo.svg source', 'diff', 'git', 'checks', 'processes', 'workers', 'tasks', 'browser', 'agent-session', 'terminal']) {
      await showTab(pane, kind.split(' ')[0], kind.split(' ')[1]);
      const tile = pane.locator(`[data-tile][data-tab-kind="${kind.split(' ')[0]}"][data-front]`);
      await tile.waitFor();
      // It slides into place first, and a slow machine may still move it out from under the pointer: then it is pointed at again.
      // VI: Ô trượt vào chỗ trước đã, và máy chậm có thể vẫn đang dời nó khỏi con trỏ: khi đó trỏ lại.
      await pane.waitForTimeout(700);
      // Zoomed, so a wider tile meets neither a neighbour nor the window's edge. VI: Phóng to, để ô rộng ra không chạm ô bên cạnh hay mép cửa sổ.
      await pressTile(tile, 'Zoom tile', { position: { x: 60, y: 23 } });
      // It grows from under a clip, which hides its right side until it is done. VI: Ô lớn dần dưới một vùng cắt, vùng này che phía phải tới khi xong.
      await until(`${kind} is zoomed`, () => tile.evaluate((node) => !node.getAnimations().length));
      if (kind.startsWith('file')) await tile.getByRole('button', { name: kind.endsWith('source') ? 'Source' : kind.includes('.md') ? 'Rendered' : 'Preview' }).click();
      await tile.hover({ position: { x: 60, y: 23 } });
      // The words of one language are wider than the other's. VI: Chữ của ngôn ngữ này rộng hơn của ngôn ngữ kia.
      for (const [lang, width] of ['vi', 'en'].flatMap((lang) => [522, 440, 400, 360, 330, 301, 244, 200].map((width) => [lang, width]))) {
         await work.theme('light', lang);
         await until(lang, () => pane.evaluate((lang) => document.documentElement.lang === lang, lang));
         await tile.evaluate((node, width) => (node.style.width = `${width}px`), width);
         await pane.waitForTimeout(150);
         const point = () => tile.hover({ position: { x: 60, y: 23 } });
         await point();
         if (process.env.FLOWIE_SHOTS) await tile.screenshot({ path: join(process.env.FLOWIE_SHOTS, `narrow-${kind}-${lang}-${width}.png`) });
         // A picture taken, a new language or the computer's real pointer can tell the page that the pointer left: then it points again.
         // VI: Chụp hình, đổi ngôn ngữ hay con trỏ thật của máy có thể báo cho trang là con trỏ đã rời đi: khi đó trỏ lại.
         wrong.push(
            ...(await until(`${kind} is pointed at`, async () => (await point(), tile.evaluate((node, [kind, lang, width]) => {
               if (!node.matches('[data-pointed]')) return undefined;
               const { left, right } = node.getBoundingClientRect();
               const shown = [...node.querySelectorAll(':is([data-tile-bar], [data-tile-buttons], [data-composer-tools], [role=tablist]) :is(button, input, [data-may])')].filter((one) => one.checkVisibility({ opacityProperty: true }) && one.getBoundingClientRect().width > 1);
               const bad = shown.flatMap((one) => {
                  const box = one.getBoundingClientRect();
                  const name = one.getAttribute('aria-label') || one.title || one.textContent;
                  if (one.matches('input') && box.width < 40) return [`${name}: ${Math.round(box.width)} px`];
                  if (box.left < left - 1 || box.right > right + 1) return [`${name}: outside`];
                  const clear = [box.left + 4, (box.left + box.right) / 2, box.right - 4].every((x) => {
                     const top = document.elementFromPoint(x, (box.top + box.bottom) / 2);
                     return one.contains(top);
                  });
                  return clear ? [] : [`${name}: covered`];
               });
               const own = shown.filter((one) => one.closest('[data-tile-buttons]')).length;
               const edge = Math.round(right - node.querySelector('[data-tile-buttons]').getBoundingClientRect().right);
               if (edge > 14) bad.push(`the buttons end ${edge} px before the edge`);
               // What runs can be renamed and go to the corner too, where there is room. VI: Thứ đang chạy còn đổi tên và đưa vào góc được, khi đủ chỗ.
               if (own !== (width > 260 && /^(?:agent-session|terminal)$/.test(kind) ? 5 : 3)) bad.push(`${own} buttons`);
               return bad.map((one) => `${kind} ${lang} ${width}: ${one}`);
            }, [kind, lang, width]))))
         );
      }
      await pressTile(tile, 'Leave zoom', { position: { x: 60, y: 23 } });
   }
   assert.deepEqual(wrong, []);
});

test('a tile told the pointer left shows its buttons again as the pointer moves in it', async () => {
   await showTab(pane, 'checks');
   const tile = pane.locator('[data-tile][data-tab-kind="checks"][data-front]');
   const pointed = () => tile.evaluate((node) => node.matches('[data-pointed]'));
   await until('it is pointed at', async () => (await tile.hover({ position: { x: 60, y: 23 } }), pointed()));
   await pane.evaluate(() => document.documentElement.dispatchEvent(new PointerEvent('pointerleave')));
   await until('it is not', async () => !(await pointed()));
   await tile.hover({ position: { x: 61, y: 23 } });
   await until('it is again', pointed);
});

test('a narrow Workers tile says whose workers it shows', async () => {
   await showTab(pane, 'workers');
   const tile = pane.locator('[data-tile][data-tab-kind="workers"][data-front]');
   const name = tile.locator('[data-workers-count]');
   for (const width of [300, 245]) {
      await tile.evaluate((node, width) => (node.style.width = `${width}px`), width);
      await tile.hover({ position: { x: 60, y: 23 } });
      await pane.waitForTimeout(150);
      assert.match(await name.innerText(), /^Weekly report/);
      const { width: room } = await name.boundingBox();
      assert.ok(room > 70, `${room} px for the name at ${width}`);
      if (process.env.FLOWIE_SHOTS) await tile.screenshot({ path: join(process.env.FLOWIE_SHOTS, `workers-whose-${width}.png`) });
   }
});

test('what a narrow browser tile has no room for is in its menu', async () => {
   await showTab(pane, 'browser');
   const tile = pane.locator('[data-tile][data-tab-kind="browser"][data-front]');
   await tile.evaluate((node) => (node.style.width = '310px'));
   await tile.getByRole('button', { name: 'More', exact: true }).click();
   const menu = tile.locator('.pop-in');
   await menu.getByText('Agents ask first').waitFor();
   for (const name of ['Back', 'Reload', 'Pick elements', 'Put the selected text in chat', 'Open in your browser']) assert.equal(await menu.getByRole('button', { name }).count(), 1, name);
   await menu.getByRole('button', { name: 'Phone size' }).click();
   await menu.waitFor({ state: 'detached' });
   assert.equal(await tile.locator('[data-slot]').evaluate((node) => node.className.includes('bg-foreground/6')), true);
});

test('a full shelf scrolls with the wheel, says there is more, and tells one chat from another', async () => {
   // Eight chats with something said in each, and what the tiles before left. VI: Tám chat, chat nào cũng đã có lời, cùng những gì các ô trước để lại.
   const ids = Array.from({ length: 8 }, (_, index) => `50000000-0000-4000-8000-00000000000${index}`);
   for (const [index, id] of ids.entries()) {
      await callDaemon(work.profile, work.app, 'chat.open', id, work.worktreeId, 'claude');
      await callDaemon(work.profile, work.app, 'chat.message', id, `Question ${index + 1} about the report`);
   }
   const file = join(work.profile, 'ai-workspace.json');
   await work.reopen(async () => {
      const saved = JSON.parse(await readFile(file, 'utf8'));
      const mine = saved.session.tabsByWorktree[work.worktreeId];
      mine.push(...ids.map((chatId, index) => ({ ...chat(chatId), id: `many-${index}`, worktreeId: work.worktreeId, createdAt: 1, label: 'Claude Code' })));
      await writeFile(file, JSON.stringify(saved));
   });
   pane = work.pane;
   const shelf = pane.locator('[data-shelf]:visible');
   // The shelf shows a few until the rest are asked for. VI: Khay chỉ hiện vài thẻ cho tới khi được yêu cầu hiện nốt.
   await shelf.locator('[data-shelf-rest]').waitFor();
   assert.equal(await shelf.locator('[data-shelved]').count(), 6);
   await shelf.locator('[data-shelf-rest]').click();
   for (let index = 1; index <= 8; index++) await shelf.locator('[data-shelved]', { hasText: `Question ${index} about the report` }).waitFor({ state: 'attached' });
   const more = (side) => shelf.locator(`[data-shelf-more="${side}"]`);
   await more('right').waitFor();
   assert.equal(await more('left').isVisible(), false);
   if (process.env.FLOWIE_SHOTS) await work.shot('shelf-full');
   const at = () => shelf.evaluate((node) => node.scrollLeft);
   await shelf.hover();
   await pane.mouse.wheel(0, 300);
   await until('the shelf scrolled', async () => (await at()) > 200);
   await more('left').waitFor();
   await pane.mouse.wheel(0, 5000);
   await more('right').waitFor({ state: 'hidden' });
   await more('left').click();
   await more('right').waitFor();
});
