// The bar of a terminal's tile, in the real app (DTD-2151), one line of the approved list at a time: the state's icon, the command,
// the folder, the branch, what changed and what waits to be pushed or pulled, the size, what a narrow tile leaves out, and the same
// name and mark in the list and on the shelf.
// VI: Thanh của ô terminal, trong app thật (DTD-2151), theo từng dòng của danh sách đã duyệt: biểu tượng trạng thái, lệnh, thư mục,
// VI: nhánh, thứ đã đổi và commit chưa đẩy hoặc chưa kéo, cỡ, phần ô hẹp bỏ đi, và cùng tên, cùng dấu ở danh sách và khay.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { after, before, test } from 'node:test';
import { pressTile, tabRows, until } from './wait.mjs';
import { openWorkspaceApp } from './workspace-app.mjs';

let work, pane, second, secondId;
const slashes = (path) => path.replaceAll('\\', '/');
const tile = (id) => pane.locator(`[data-tile]:has([data-pane="${id}"]):visible`);
const part = (id, name) => tile(id).locator(`[data-tile-bar] [data-head-${name}]`);
const name = (id) => tile(id).locator('[data-tile-bar] strong');
const screen = async (id) => (await tile(id).locator('.xterm-rows').innerText()).replaceAll('\n', '');
const type = async (id, line) => {
   await tile(id).locator('.xterm-screen').click();
   await pane.keyboard.type(line);
   await pane.keyboard.press('Enter');
};
const script = (file) => `node "${slashes(join(work.folder, file))}"`;
const css = (locator, ...keys) => locator.evaluate((node, keys) => Object.fromEntries(keys.map((key) => [key, getComputedStyle(node)[key]])), keys);
// A colour of the theme as the page computes it. VI: Màu của theme như trang tính ra.
const colour = (token) => pane.evaluate((token) => {
   const one = document.createElement('i');
   one.style.color = `var(${token})`;
   document.body.append(one);
   const { color } = getComputedStyle(one);
   one.remove();
   return color;
}, token);
const said = async (id) => ({ name: await name(id).innerText(), folder: await part(id, 'folder').getAttribute('title').then(slashes), branch: (await part(id, 'branch').innerText()).trim() });
// Sets a tile's width as its app would, and gives back what it had. VI: Đặt bề rộng của ô như app sẽ đặt, và trả lại bề rộng cũ.
const wide = (id, width) => tile(id).evaluate((node, width) => {
   node.dataset.was ??= node.style.width;
   node.style.width = width ? `${width}px` : node.dataset.was;
}, width);
const gitIn = (folder, ...args) => execFileSync('git', ['-c', 'user.name=Test', '-c', 'user.email=t@example.com', '-C', folder, ...args], { encoding: 'utf8' });
const shot = async (one, file) => process.env.FLOWIE_SHOTS && one.screenshot({ path: join(process.env.FLOWIE_SHOTS, `head-${file}.png`) });

before(async () => {
   work = await openWorkspaceApp({
      settings: { prompt: undefined },
      tabs: [{ contentType: 'terminal', label: 'Terminal' }, { contentType: 'terminal', label: 'Terminal' }],
      make: async (repository, git) => {
         await mkdir(join(repository, 'apps', 'web'), { recursive: true });
         await writeFile(join(repository, 'apps', 'web', 'readme.md'), '# Read me\n');
         git('add', '-A');
         git('commit', '-q', '-m', 'first');
         // Two commits not pushed yet and three not pulled. VI: Hai commit chưa đẩy và ba commit chưa kéo.
         git('clone', '-q', '--bare', '.', '../origin.git');
         git('remote', 'add', 'origin', '../origin.git');
         for (const count of [1, 2, 3]) git('commit', '-q', '--allow-empty', '-m', `theirs ${count}`);
         git('push', '-q', 'origin', 'main');
         git('reset', '-q', '--hard', 'HEAD~3');
         git('fetch', '-q', 'origin');
         git('branch', '-q', '--set-upstream-to=origin/main');
         for (const count of [1, 2]) git('commit', '-q', '--allow-empty', '-m', `mine ${count}`);
      },
      seed: async (profile, worktreeId) => {
         second = join(profile, '..', 'second');
         await mkdir(second);
         gitIn(second, 'init', '-q', '-b', 'stock');
         gitIn(second, 'commit', '-q', '--allow-empty', '-m', 'the second project');
         secondId = `other::${slashes(second)}`;
         const file = join(profile, 'ai-workspace.json');
         const kept = JSON.parse(await readFile(file, 'utf8'));
         kept.repos.push({ ...kept.repos[0], id: 'other', path: slashes(second), displayName: 'Warehouse' });
         kept.session.tabsByWorktree[secondId] = ['tab-2', 'tab-3'].map((id) => ({ ...kept.session.tabsByWorktree[worktreeId][0], id, worktreeId: secondId }));
         kept.session.activeTabByWorktree[secondId] = 'tab-2';
         await writeFile(file, JSON.stringify(kept));
      },
   });
   pane = work.pane;
   pane.setDefaultTimeout(15_000);
   await writeFile(join(work.folder, 'waits.mjs'), "console.log('waiting');\nsetInterval(() => {}, 1000);\n");
   await writeFile(join(work.folder, 'fails.mjs'), 'process.exit(3);\n');
   // Every read of Git's state is counted. VI: Đếm mọi lần đọc trạng thái Git.
   await work.app.evaluate(({ webContents }) => {
      const handlers = webContents.getAllWebContents().find((one) => one.getURL().endsWith('ai.html')).ipc._invokeHandlers;
      globalThis.reads = [];
      for (const channel of ['git:status', 'git:head']) {
         const read = handlers.get(channel);
         handlers.set(channel, (event, id) => (globalThis.reads.push([channel, id]), read(event, id)));
      }
   });
});
after(() => work?.end());

test('four terminals of two projects are told apart by their bars', async () => {
   for (const id of ['tab-0', 'tab-1']) await until(`the shell of ${id}`, async () => /❯/.test(await screen(id)));
   await type('tab-0', 'echo one');
   await type('tab-1', `cd '${join(work.repository, 'apps', 'web')}'`);
   await until('the first', async () => (await name('tab-0').innerText()) === 'echo one');
   await until('the folder of the second', async () => (await part('tab-1', 'folder').innerText()).endsWith('web'));
   const here = slashes(work.repository);
   assert.deepEqual(await said('tab-0'), { name: 'echo one', folder: here, branch: 'main' });
   assert.deepEqual({ ...(await said('tab-1')), name: undefined }, { name: undefined, folder: `${here}/apps/web`, branch: 'main' });
   await tabRows(pane, 'terminal').nth(2).getByRole('button').first().click();
   for (const id of ['tab-2', 'tab-3']) await until(`the shell of ${id}`, async () => (await tile(id).count()) === 1 && /❯/.test(await screen(id)));
   await type('tab-3', 'echo four');
   await until('the fourth', async () => (await name('tab-3').innerText()) === 'echo four');
   assert.deepEqual(await said('tab-2'), { name: 'Terminal', folder: slashes(second), branch: 'stock' });
   await tabRows(pane, 'terminal').first().getByRole('button').first().click();
   await tile('tab-0').waitFor();
});

test('the icon says that a command runs, that it failed, or neither', async () => {
   // Alone, so there is room for all of the bar. VI: Một mình một ô, để đủ chỗ cho cả thanh.
   await pressTile(tile('tab-0'), 'Zoom tile');
   const icon = part('tab-0', 'state');
   assert.equal(await icon.getAttribute('data-head-state'), 'ready');
   assert.equal((await css(icon.locator('svg'), 'color')).color, await colour('--hot'));
   await type('tab-0', script('waits.mjs'));
   await until('it runs', async () => (await icon.getAttribute('data-head-state')) === 'working');
   assert.match(await name('tab-0').innerText(), /waits\.mjs/);
   const dots = icon.locator('svg[data-running]');
   const turning = await css(dots, 'width', 'height', 'color', 'animationName', 'animationDuration', 'animationIterationCount');
   assert.deepEqual(turning, { width: '14px', height: '14px', color: await colour('--agent-working'), animationName: 'spin', animationDuration: '1s', animationIterationCount: 'infinite' });
   // The light goes from dot to dot: every angle is that of a dot, and between two looks it moved by whole steps, no more than the time
   // allows (DTD-2363). A slow computer draws so seldom that several steps lie between two looks, so the looks are not counted.
   // VI: Điểm sáng đi từ chấm này sang chấm kia: góc nào cũng là góc của một chấm, và giữa hai lần xem nó đi trọn số nấc, không nhiều hơn
   // VI: thời gian cho phép (DTD-2363). Máy chậm vẽ thưa tới mức giữa hai lần xem có nhiều nấc, nên không đếm số lần xem.
   assert.equal(await dots.locator('circle').count(), 8);
   const looks = await dots.evaluate(async (one) => {
      const [turn] = one.getAnimations();
      const seen = [];
      for (const end = performance.now() + 2500; performance.now() < end; await new Promise(requestAnimationFrame)) {
         const { a, b } = new DOMMatrix(getComputedStyle(one).transform);
         if (turn.playState === 'paused') seen.push({ at: performance.now(), time: turn.currentTime, angle: (Math.atan2(b, a) * 180) / Math.PI });
      }
      return seen;
   });
   const whole = (steps) => Math.abs(steps - Math.round(steps)) < 0.001;
   const moves = looks.slice(1).map(({ at, time, angle }, n) => ({ took: at - looks[n].at, steps: (time - looks[n].time) / 125, angle })).filter(({ steps }) => steps);
   const told = JSON.stringify(moves);
   console.log(`looks ${looks.length}, moves ${moves.length}, most steps between two looks ${Math.max(...moves.map(({ steps }) => steps))}`);
   assert.ok(moves.length > 2, told);
   assert.ok(looks.every(({ angle }) => whole(angle / 45)), told);
   assert.ok(moves.every(({ steps, took }) => whole(steps) && steps > 0 && steps <= took / 125 + 2), told);
   // The same mark in the list. VI: Cùng dấu đó ở danh sách.
   const row = tabRows(pane, 'terminal').first();
   assert.match(await row.innerText(), /waits\.mjs/);
   assert.deepEqual(await css(row.locator('svg[data-running]'), 'width', 'color', 'animationDuration'), { width: '14px', color: turning.color, animationDuration: '1s' });
   await shot(pane, 'running');
   await until('its program is there', async () => /waiting/.test(await screen('tab-0')));
   await pane.keyboard.press('Control+C');
   await until('stopped is no failure', async () => (await icon.getAttribute('data-head-state')) === 'ready');
   await type('tab-0', script('fails.mjs'));
   await until('it failed', async () => (await icon.getAttribute('data-head-state')) === 'failed');
   for (const place of [icon, row]) assert.deepEqual(await css(place.locator('.lucide-circle-x'), 'width', 'color'), { width: '15px', color: await colour('--removed') });
   await shot(pane, 'failed');
   await type('tab-0', 'echo fine');
   await until('all is well', async () => (await icon.getAttribute('data-head-state')) === 'ready');
   assert.equal(await row.locator('svg').count(), 4, 'its icon, that of its branch and those of its two buttons');
});

test('the name, the folder, the branch and the numbers look as approved, and follow what happens', async () => {
   assert.deepEqual(await css(name('tab-0'), 'fontSize', 'fontWeight', 'textOverflow'), { fontSize: '13px', fontWeight: '500', textOverflow: 'ellipsis' });
   assert.match((await css(name('tab-0'), 'fontFamily')).fontFamily, /^"?Ioskeley Mono/);
   assert.equal(await part('tab-0', 'ahead').innerText(), '↑2');
   assert.equal(await part('tab-0', 'behind').innerText(), '↓3');
   assert.equal((await css(part('tab-0', 'ahead'), 'color')).color, await colour('--hot'));
   assert.equal((await css(part('tab-0', 'behind'), 'color')).color, await colour('--agent-question'));
   assert.equal(await part('tab-0', 'changed').count(), 0);
   // A file saved by something else shows within seconds. VI: File do thứ khác lưu thì hiện trong vài giây.
   await writeFile(join(work.repository, 'apps', 'web', 'readme.md'), '# Changed\n');
   await writeFile(join(work.repository, 'new.txt'), 'new\n');
   await until('two files changed', async () => (await part('tab-0', 'changed').count()) === 1 && (await part('tab-0', 'changed').innerText()) === '±2', 10_000);
   assert.equal((await css(part('tab-0', 'changed'), 'color')).color, await colour('--agent-working'));
   const tag = part('tab-0', 'branch');
   assert.deepEqual(await css(tag, 'height', 'borderRadius', 'fontSize', 'paddingLeft'), { height: '24px', borderRadius: '7px', fontSize: '12px', paddingLeft: '8px' });
   await tile('tab-0').locator('.xterm-screen').hover();
   const before = (await css(tag, 'backgroundColor')).backgroundColor;
   await tag.hover();
   await until('a stronger ground under the pointer', async () => (await css(tag, 'backgroundColor')).backgroundColor !== before);
   await shot(tile('tab-0'), 'bar');
   for (const [part_, words] of [['state', 'Terminal'], ['ahead', '2 to push'], ['behind', '3 to pull'], ['changed', '2 changed files. Open Diff']]) assert.equal(await part('tab-0', part_).getAttribute('aria-label'), words);
   // The git of macOS looks for its tools the first time it runs, up to nine seconds on a new machine; the label is timed without that.
   // VI: Git của macOS tìm bộ công cụ của nó ở lần chạy đầu, tới chín giây trên máy mới; nhãn được đo không tính phần đó.
   await type('tab-0', 'git --version');
   await until('git has run once', async () => /git version \d/.test(await screen('tab-0')), 60_000);
   // Another branch, from the terminal itself, is told as the command ends. VI: Đổi nhánh ngay trong terminal thì thấy khi lệnh vừa xong.
   await type('tab-0', 'git switch -q -c feat/several-addresses-in-one-order');
   await until('the new branch', async () => /several-addresses/.test(await tag.innerText()), 10_000);
   await until('the list follows', async () => /several-addresses/.test(await pane.locator('[data-desk-section]').first().innerText().catch(() => '')) || (await pane.locator('[data-desk-section] [title*="several-addresses"]').count()) > 0);
});

test('the size on the right is the terminal’s own, also as the tile changes', async () => {
   const real = () => tile('tab-0').evaluate((node) => node.querySelectorAll('.xterm-rows > div').length);
   const size = async () => (await part('tab-0', 'size').innerText()).split('×').map(Number);
   const [cols, rows] = await size();
   assert.equal(rows, await real());
   await wide('tab-0', (await tile('tab-0').boundingBox()).width - 120);
   await until('fewer columns', async () => (await size())[0] < cols - 10, 3_000);
   await type('tab-0', process.platform === 'win32' ? '"cols=$($Host.UI.RawUI.WindowSize.Width)."' : 'echo "cols=$(tput cols)."');
   await until('the shell says the same', async () => new RegExp(`cols=${(await size())[0]}\\.`).test(await screen('tab-0')));
   await wide('tab-0');
});

test('a narrow tile leaves the parts out one by one, by its own width, and keeps the name', async () => {
   const parts = ['size', 'changed', 'branch', 'folder'];
   const long = `echo '${'a long command '.repeat(12).trim()}'`;
   await type('tab-0', long);
   await until('its name', async () => (await name('tab-0').innerText()) === long);
   // Under the pointer the bar also has the tile's buttons, and then the folder gives way too. The tile shrinks away from the pointer only at
   // some width, and a slow computer hears of that late: so the pointer goes first.
   // VI: Khi con trỏ ở trên ô, thanh có thêm các nút của ô, và khi đó thư mục cũng co lại. Ô chỉ thu ra khỏi con trỏ ở một bề rộng nào đó, và
   // VI: máy chậm biết việc ấy trễ: nên cho con trỏ rời đi trước.
   await pane.mouse.move(2, 2);
   await until('the buttons are away', () => tile('tab-0').evaluate((node) => !node.hasAttribute('data-pointed') && node.querySelector('[data-tile-buttons]').getBoundingClientRect().width === 0));
   const sizes = () => tile('tab-0').locator('[data-tile-bar]').evaluate((bar) => Object.fromEntries(['state', 'name', 'folder', 'branch'].map((name) => {
      const one = bar.querySelector(name === 'name' ? 'strong' : `[data-head-${name}]`);
      const { left, width } = one.getBoundingClientRect();
      return [name, { left, width, scroll: one.scrollWidth, client: one.clientWidth, ...(name === 'state' && { is: one.dataset.headState }) }];
   })));
   try {
      for (const [width, shown] of [[700, 'size,changed,branch,folder'], [641, 'size,changed,branch,folder'], [639, 'changed,branch,folder'], [546, 'changed,branch,folder'], [544, 'branch,folder'], [451, 'branch,folder'], [449, 'folder'], [351, 'folder'], [349, ''], [200, '']]) {
         await wide('tab-0', width);
         const seen = async () => (await Promise.all(parts.map(async (one) => (await part('tab-0', one).isVisible()) && one))).filter(Boolean).join();
         await until(`${width} px: ${shown || 'the name only'}`, async () => (await seen()) === shown, 3_000);
         const bar = await tile('tab-0').locator('[data-tile-bar]').evaluate((node) => {
            const box = node.getBoundingClientRect();
            const strong = node.querySelector('strong');
            return { name: strong.getBoundingClientRect().width, cut: strong.scrollWidth > strong.clientWidth, title: strong.title, out: [...node.querySelectorAll('strong, button, [role=img]')].filter((one) => one.checkVisibility({ opacityProperty: true }) && one.getBoundingClientRect().right > box.right + 1).length };
         });
         if (width > 350) {
            const now = await sizes();
            if (now.folder.scroll > now.folder.client) {
               await pane.waitForTimeout(1000);
               assert.fail(`${width} px: a short folder is cut: ${JSON.stringify(now)}, and a second later ${JSON.stringify(await sizes())}`);
            }
         }
         assert.ok(bar.name >= 40 && bar.cut && bar.title === long && !bar.out, `${width} px: ${JSON.stringify(bar)}`);
         await shot(tile('tab-0'), `width-${width}`);
      }
   } finally {
      // The tests after this one need its own width again. VI: Các test sau cần ô trở lại đúng bề rộng của nó.
      await wide('tab-0');
   }
});

test('the menu of the branch opens Git and the number of files opens Diff, at the desk of the worktree the terminal is in', async () => {
   await part('tab-0', 'changed').click();
   await pane.locator('[data-tile][data-tab-kind="diff"]:visible').waitFor();
   await until('the terminal beside it', async () => (await tile('tab-0').count()) === 1);
   await type('tab-0', `cd '${second}'`);
   await until('the other project', async () => /stock/.test(await part('tab-0', 'branch').textContent()));
   assert.equal(await part('tab-0', 'ahead').count(), 0);
   await pressTile(tile('tab-0'), 'Zoom tile');
   await part('tab-0', 'branch').click();
   await pane.locator('[data-branch-menu]').getByRole('button', { name: 'See the changes' }).click();
   await until('the desk of the other project', async () => /stock|Warehouse|second/.test(await pane.locator('[role=tab][aria-selected=true]').first().innerText()));
   await pane.locator('[data-tile][data-tab-kind="git"]:visible').getByText('the second project').first().waitFor();
   await shot(pane, 'two-projects');
   await work.theme('dark');
   await pane.waitForTimeout(400);
   await shot(pane, 'two-projects-dark');
   await work.theme('light');
});

test('the shelf names a terminal as its bar did, with the same mark', async () => {
   await type('tab-2', script('fails.mjs'));
   await until('it failed', async () => (await part('tab-2', 'state').getAttribute('data-head-state')) === 'failed');
   const called = await name('tab-2').innerText();
   await pressTile(tile('tab-2'), /Put on the shelf/);
   const kept = pane.locator('[data-shelf]:visible [data-shelved="tab-2"]');
   await until('it is on the shelf', async () => (await kept.count()) === 1);
   assert.equal((await kept.innerText()).trim(), called);
   assert.equal(await kept.locator('.lucide-circle-x').count(), 1);
   await shot(pane, 'shelf');
});

test('terminals of one worktree and its Git tab share one read, and a hidden desk asks for none', async () => {
   await pane.locator('[data-shelf]:visible [data-shelved="tab-2"]').getByRole('button').first().click();
   await tile('tab-2').waitFor();
   await work.app.evaluate(() => void (globalThis.reads.length = 0));
   await pane.waitForTimeout(15_500);
   const reads = await work.app.evaluate(() => globalThis.reads);
   assert.deepEqual([...new Set(reads.map(([, id]) => id))], [secondId]);
   assert.ok(reads.length >= 2 && reads.length <= 4 && reads.every(([channel]) => channel === 'git:status'), JSON.stringify(reads));
});

test('outside every project a bar has the command and the folder only', async () => {
   const loose = join(work.folder, 'loose');
   await mkdir(loose);
   await type('tab-2', `cd '${loose}'`);
   await until('the folder', async () => (await part('tab-2', 'folder').textContent()).endsWith('loose'));
   assert.equal(await part('tab-2', 'branch').count(), 0);
   assert.match(await name('tab-2').innerText(), /^cd /);
   await type('tab-2', `cd '${second}'`);
   await rm(loose, { recursive: true, force: true });
});
