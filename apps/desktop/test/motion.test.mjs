// What floats comes and goes as the approved mockup has it (DTD-2154), in the real app: readable from the first frame, gone in 150 ms,
// never in the way of the next key or press, and still when the system asks for reduced motion.
// VI: Thứ nổi lên hiện ra và rút đi đúng như bản mẫu đã duyệt (DTD-2154), trong app thật: đọc được từ khung hình đầu, rút đi trong 150 ms,
// VI: không bao giờ cản phím hay cú bấm kế tiếp, và đứng yên khi hệ thống yêu cầu giảm chuyển động.
import assert from 'node:assert/strict';
import { writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { after, before, test } from 'node:test';
import { openWorkspaceApp } from './workspace-app.mjs';
import { pressTile, until } from './wait.mjs';

const KEY = process.platform === 'darwin' ? 'Meta' : 'Control';
let work, pane;
// Does something and returns every animation that began meanwhile: on what, its times and its frames.
// VI: Làm một việc và trả về mọi hiệu ứng bắt đầu trong lúc đó: trên thứ gì, thời gian và các khung hình của nó.
const watch = () => pane.evaluate(() => {
   window.seen = [];
   const known = new WeakSet(document.getAnimations());
   const look = () => {
      for (const one of document.getAnimations()) {
         // A tile that steps forward brightens; that is a colour, not a movement. VI: Ô bước lên trước thì sáng lên; đó là màu, không phải chuyển động.
         if (known.has(one) || !one.effect.target || (one instanceof CSSTransition && one.effect.pseudoElement)) continue;
         known.add(one);
         const { duration, easing: whole, delay } = one.effect.getTiming();
         // An effect from the style sheet has its curve on its frames. VI: Hiệu ứng từ file style giữ đường cong ở các khung hình.
         const easing = one instanceof CSSAnimation ? one.effect.getKeyframes()[0].easing : whole;
         const target = one.effect.target;
         const frames = one.effect.getKeyframes().map(({ opacity, transform }) => ({ opacity, transform }));
         window.seen.push({ on: `${target.className}`, tile: target.dataset?.tile, chip: target.dataset?.shelved, ghost: target.dataset?.ghost !== undefined, leaving: !!target.closest('.leaving'), duration, easing, delay, frames, words: target.textContent.slice(0, 60) });
      }
      window.looking = requestAnimationFrame(look);
   };
   look();
});
const seen = async () => {
   await pane.waitForTimeout(400);
   return pane.evaluate(() => (cancelAnimationFrame(window.looking), window.seen));
};
const came = (all) => all.find(({ on, leaving }) => on.includes('pop-in') && !leaving);
const went = (all) => all.filter(({ leaving }) => leaving);
const gone = () => until('nothing left on the page', async () => (await pane.locator('.leaving').count()) === 0);

before(async () => {
   work = await openWorkspaceApp({
      settings: { usage: { claude: false, codex: false, antigravity: false, show: 'used' } },
      tabs: [{ contentType: 'terminal', label: 'Server' }, { contentType: 'git', label: 'Git' }, { contentType: 'file', path: 'readme.md', label: 'readme.md' }],
      make: async (repository, git) => {
         await writeFile(join(repository, 'readme.md'), '# Read me\n');
         git('add', '-A');
         git('commit', '-q', '-m', 'first version');
      },
   });
   pane = work.pane;
   pane.setDefaultTimeout(15_000);
   await pane.locator('[data-tile][data-tab-kind="terminal"] .xterm').waitFor();
   await pane.locator('[data-tile][data-tab-kind="git"] [data-tile-bar]').click({ position: { x: 60, y: 10 } });
   await pane.locator('[data-tile][data-tab-kind="git"][data-front]').waitFor();
});
after(() => work?.end());

const palette = () => pane.locator('[aria-modal]');
test('a dialog can be read from its first frame and fades out in 150 ms, out of reach on the way', async () => {
   await watch();
   await pane.keyboard.press(`${KEY}+k`);
   await palette().waitFor();
   const opening = came(await seen());
   assert.equal(opening.duration, 300);
   assert.match(opening.easing, /^linear\(/);
   assert.equal(opening.frames[0].opacity, '0.55');
   assert.match(opening.frames[0].transform, /translateY\(-8px\) scale\(0\.97\)/);

   await watch();
   await pane.keyboard.press('Escape');
   // Closed at once for everything but the eye. VI: Đã đóng ngay với mọi thứ, trừ con mắt.
   assert.equal(await pane.locator('[aria-modal]').count(), 0);
   const leaving = went(await seen());
   assert.equal(leaving.length, 2, 'the dim layer and the dialog');
   assert.ok(leaving.every(({ duration, easing }) => duration === 150 && easing === 'ease-in'), JSON.stringify(leaving));
   assert.deepEqual(leaving.find(({ on }) => on.includes('veil')).frames.map(({ opacity }) => opacity), ['1', '0']);
   assert.match(leaving.find(({ on }) => !on.includes('veil')).frames[1].transform, /translateY\(-5px\) scale\(0\.98\)/);
   await gone();
});

test('a menu goes the same way, from where it stood', async () => {
   const head = pane.locator('[data-desk-list] [data-desk-section]').last();
   await head.locator('button').first().hover();
   await head.getByRole('button', { name: /^(Worktree|Desk) actions$/ }).click();
   const menu = pane.locator('.pop-in');
   await menu.waitFor();
   await pane.waitForTimeout(350);
   const at = await menu.boundingBox();
   // Held at its first frame, to look at it. VI: Giữ ở khung hình đầu để nhìn nó.
   const left = pane.evaluate(() => new Promise((done) => {
      const look = () => {
         const one = document.querySelector('.leaving > *');
         if (!one) return requestAnimationFrame(look);
         for (const animation of one.getAnimations()) (animation.pause(), (animation.currentTime = 0));
         const { left: x, top: y, width, height } = one.getBoundingClientRect();
         const found = { x, y, width, height, inert: !!one.closest('[inert]'), hidden: !!one.closest('[aria-hidden=true]'), role: one.getAttribute('role'), over: document.elementFromPoint(x + 10, y + 10)?.closest('.leaving') !== null };
         for (const animation of one.getAnimations()) animation.play();
         done(found);
      };
      look();
   }));
   await pane.keyboard.press('Escape');
   const { inert, hidden, role, over, ...place } = await left;
   for (const side of ['x', 'y', 'width', 'height']) assert.ok(Math.abs(place[side] - at[side]) < 1, `${side}: ${place[side]} for ${at[side]}`);
   assert.deepEqual({ inert, hidden, role, over }, { inert: true, hidden: true, role: null, over: false });
   await gone();
});

test('keys and presses are not lost while something still fades', async () => {
   for (let turn = 0; turn < 4; turn++) {
      await pane.keyboard.press(`${KEY}+k`);
      await palette().waitFor();
      await pane.keyboard.press('Escape');
   }
   await pane.keyboard.press(`${KEY}+k`);
   await pane.keyboard.type('processes', { delay: 0 });
   assert.equal(await pane.locator('[aria-modal] input').first().inputValue(), 'processes');
   await pane.keyboard.press('Escape');
   await until('closed', async () => (await pane.locator('[aria-modal]').count()) === 0);
   await gone();
});

const tile = (kind) => pane.locator(`[data-tile][data-tab-kind="${kind}"]:visible`);
const button = (kind, name) => pressTile(tile(kind), name);
const idOf = (kind) => tile(kind).getAttribute('data-tile');
const ghosts = () => until('no tile still leaving', async () => (await pane.locator('[data-ghost]').count()) === 0);

test('a tile put on the shelf flies to its chip, and the others wait for it', async () => {
   const file = await idOf('file');
   await watch();
   await button('file', /^Put on the shelf/);
   const all = await seen();
   const flight = all.find(({ ghost }) => ghost);
   assert.equal(flight.duration, 280);
   assert.equal(flight.easing, 'cubic-bezier(0.4, 0, 0.2, 1)');
   assert.equal(flight.frames[1].opacity, '0.2');
   assert.match(flight.words, /readme/, 'its content goes with it');
   const chip = all.find((one) => one.chip === file && one.duration === 260);
   assert.equal(chip.delay, 280, 'the chip comes once the tile is there');
   assert.deepEqual([chip.frames[0].opacity, chip.frames[0].transform], ['0.3', 'scale(0.92)']);
   const others = all.filter((one) => one.tile);
   assert.ok(others.length, 'the others take its room');
   assert.ok(others.every(({ duration, delay }) => duration === 460 && delay === 280), JSON.stringify(others));
   await ghosts();
});

test('it grows back out of its chip', async () => {
   const chip = await pane.locator('[data-shelved]').boundingBox();
   await watch();
   await pane.locator('[data-shelved]').getByRole('button').first().click();
   const all = await seen();
   const file = await idOf('file');
   const grown = all.find((one) => one.tile === file);
   assert.equal(grown.duration, 380);
   assert.equal(grown.frames[0].opacity, '0.3');
   const width = (await tile('file').boundingBox()).width;
   assert.ok(Math.abs(Number(/scale\(([\d.]+)/.exec(grown.frames[0].transform)[1]) - chip.width / width) < 0.02, `${grown.frames[0].transform}: ${chip.width} of ${width}`);
});

test('a zoomed tile covers the others, which neither close nor open again', async () => {
   await watch();
   await button('git', 'Zoom tile');
   const under = (await seen()).filter(({ ghost }) => ghost);
   assert.ok(under.length && under.every(({ frames }) => frames[1].opacity === '1'), JSON.stringify(under));
   await ghosts();
   await watch();
   await button('git', 'Leave zoom');
   assert.deepEqual((await seen()).filter((one) => one.tile && one.duration !== 460), []);
});

test('a zoomed tile that is closed fades away over the others', async () => {
   await button('git', 'Zoom tile');
   await ghosts();
   await watch();
   await button('git', 'Close tile');
   const fades = (await seen()).filter(({ ghost }) => ghost);
   assert.deepEqual(fades.map(({ duration, frames }) => [duration, frames.at(-1).opacity]), [[150, '0']]);
   await ghosts();
   await pane.keyboard.press(`${KEY}+Shift+t`);
   await tile('git').waitFor();
});

test('a closed tile fades where it is, with its content, then the others slide; a new one rises', async () => {
   await watch();
   await button('file', 'Close tile');
   const all = await seen();
   const closed = all.find(({ ghost }) => ghost);
   assert.deepEqual([closed.duration, closed.easing, closed.frames[1].opacity], [150, 'ease-in', '0']);
   assert.equal(closed.frames[1].transform, 'scale(0.95)');
   assert.match(closed.words, /readme/);
   const others = all.filter((one) => one.tile);
   assert.ok(others.length && others.every(({ duration, delay }) => duration === 460 && delay === 150), JSON.stringify(others));
   await ghosts();

   await watch();
   await pane.getByRole('button', { name: 'Split right' }).click();
   const opened = (await seen()).find((one) => one.tile?.startsWith('empty:'));
   assert.equal(opened.duration, 300);
   assert.match(opened.frames[0].transform, /translateY\(10px\) scale\(0\.97\)/);
});

test('a double press closes one tile, not also the one that takes its room', async () => {
   const count = () => pane.locator('[data-tile]:visible').count();
   const before = await count();
   assert.ok(before > 2);
   await tile('git').hover({ position: { x: 60, y: 20 } });
   const { x, y, width, height } = await tile('git').getByRole('button', { name: 'Close tile' }).boundingBox();
   await pane.mouse.dblclick(x + width / 2, y + height / 2);
   await ghosts();
   assert.equal(await count(), before - 1);
   await pane.keyboard.press(`${KEY}+Shift+t`);
   await tile('git').waitFor();
});

test('a notice rises, stays while it is pointed at, and then goes by itself', async () => {
   // Copying is refused, so there is something to tell. VI: Việc chép bị từ chối, nên có chuyện để báo.
   await work.app.evaluate(({ webContents }) => {
      const { session } = webContents.getAllWebContents().find((one) => one.getURL().endsWith('ai.html'));
      session.setPermissionCheckHandler(() => false);
      session.setPermissionRequestHandler((_contents, _permission, respond) => respond(false));
   });
   await tile('git').getByText('first version').first().click();
   await watch();
   await tile('git').getByTitle('Copy the commit hash').click();
   const notice = pane.locator('[data-problem]');
   await notice.waitFor();
   assert.match(came(await seen()).frames[0].transform, /translateY\(14px\)/);
   await notice.hover();
   await pane.waitForTimeout(6500);
   assert.equal(await notice.count(), 1, 'still there under the pointer');
   await pane.mouse.move(300, 300);
   await notice.waitFor({ state: 'detached' });
});

test('with reduced motion nothing moves and nothing stays behind', async () => {
   await gone();
   await pane.emulateMedia({ reducedMotion: 'reduce' });
   await watch();
   await pane.keyboard.press(`${KEY}+k`);
   await palette().waitFor();
   await pane.keyboard.press('Escape');
   assert.equal(await pane.locator('.leaving').count(), 0);
   await button('git', /^Put on the shelf/);
   await pane.locator('[data-shelved]').waitFor();
   assert.equal(await pane.locator('[data-ghost]').count(), 0);
   await pane.locator('[data-shelved]').getByRole('button').first().click();
   assert.deepEqual(await seen(), []);
   await pane.emulateMedia({ reducedMotion: null });
});
