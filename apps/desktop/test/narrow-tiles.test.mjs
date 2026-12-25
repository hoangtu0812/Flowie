// The bar of a narrow tile: whatever the tile shows, zoom, shelf and close lie inside it with nothing over them.
// VI: Thanh của ô hẹp: ô đang hiện gì thì nút phóng to, cất vào khay và đóng cũng nằm trong ô và không bị gì che.
import assert from 'node:assert/strict';
import { writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { after, before, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { showTab } from './wait.mjs';
import { openWorkspaceApp } from './workspace-app.mjs';

const CLAUDE = fileURLToPath(new URL('fixtures/fake-claude.mjs', import.meta.url));
const chat = (chatId) => ({ contentType: 'agent-session', launchAgent: 'claude', chatId, label: 'Weekly report' });
let work, pane;

before(async () => {
   work = await openWorkspaceApp({
      make: async (repository, git) => {
         await writeFile(join(repository, 'readme.md'), '# Read me\n');
         git('add', '-A');
         git('commit', '-q', '-m', 'first');
         await writeFile(join(repository, 'readme.md'), '# Read me\nchanged\n');
      },
      env: { FLOWIE_CLAUDE_PATH: CLAUDE },
      tabs: [
         { contentType: 'file', path: 'readme.md' },
         { contentType: 'diff', path: 'readme.md', untracked: false },
         { contentType: 'git', label: 'Git' },
         { contentType: 'checks', label: 'Checks' },
         { contentType: 'processes', label: 'Processes' },
         { contentType: 'browser', url: 'http://localhost:1/', label: 'Browser' },
         chat('40000000-0000-4000-8000-000000000001'),
         { contentType: 'terminal', label: 'Server' },
      ],
   });
   pane = work.pane;
   await pane.locator('[data-tile]').first().waitFor();
});
after(() => work?.end());

test('zoom, shelf and close can be pressed in every kind of tile, 200 to 440 px wide', { timeout: 180_000 }, async () => {
   const wrong = [];
   for (const kind of ['file', 'diff', 'git', 'checks', 'processes', 'browser', 'agent-session', 'terminal']) {
      await showTab(pane, kind);
      const tile = pane.locator(`[data-tile][data-tab-kind="${kind}"][data-front]`);
      await tile.waitFor();
      await tile.hover({ position: { x: 60, y: 150 } });
      // Zoomed, so a wider tile meets neither a neighbour nor the window's edge. VI: Phóng to, để ô rộng ra không chạm ô bên cạnh hay mép cửa sổ.
      await tile.getByRole('button', { name: 'Zoom tile' }).click();
      await tile.hover({ position: { x: 60, y: 150 } });
      for (const width of [440, 360, 316, 244, 200]) {
         await tile.evaluate((node, width) => (node.style.width = `${width}px`), width);
         await pane.waitForTimeout(150);
         wrong.push(
            ...(await tile.evaluate((node, [kind, width]) => {
               const { left, right } = node.getBoundingClientRect();
               const shown = [...node.querySelectorAll('[data-tile-buttons] button')].filter((one) => one.checkVisibility({ opacityProperty: true }) && one.getBoundingClientRect().width);
               const bad = shown.flatMap((one) => {
                  const box = one.getBoundingClientRect();
                  const name = one.getAttribute('aria-label') ?? one.textContent;
                  if (box.left < left - 1 || box.right > right + 1) return [`${name}: outside`];
                  const top = document.elementFromPoint((box.left + box.right) / 2, (box.top + box.bottom) / 2);
                  return one.contains(top) ? [] : [`${name}: covered`];
               });
               if (shown.length !== 3) bad.push(`${shown.length} buttons`);
               return bad.map((one) => `${kind} ${width}: ${one}`);
            }, [kind, width]))
         );
      }
      if (process.env.FLOWIE_SHOTS) await pane.screenshot({ path: join(process.env.FLOWIE_SHOTS, `narrow-${kind}.png`) });
      await tile.getByRole('button', { name: 'Leave zoom' }).click();
   }
   assert.deepEqual(wrong, []);
});
