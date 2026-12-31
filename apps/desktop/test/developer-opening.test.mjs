// An agent's tile before and after its first message, in the real app (DTD-2062): the opening screen, the box that slides down,
// the box of one line in a tile out of the front, and an agent on the shared desk.
// VI: Ô của agent trước và sau tin nhắn đầu tiên, trong app thật (DTD-2062): màn mở đầu, ô nhập trượt xuống, ô nhập một dòng
// VI: ở ô không ở phía trước, và agent trên Bàn chung.
import assert from 'node:assert/strict';
import { chmod, mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { homedir, tmpdir } from 'node:os';
import { delimiter, join } from 'node:path';
import { after, before, test } from 'node:test';
import { APP, openWorkspaceApp } from './workspace-app.mjs';
import { goToDesk, until } from './wait.mjs';

let work, pane, bin;
const tiles = () => pane.locator('[data-tile]:visible');
const front = () => pane.locator('[data-tile][data-front]:visible');
const chats = () => pane.locator('[data-tile][data-tab-kind="agent-session"]:visible');
const count = (number) => until(`${number} tiles`, async () => (await tiles().count()) === number);
// Off to a desk with nothing on it, and back: the chat is drawn again. VI: Sang một bàn trống rồi quay lại: chat được vẽ lại.
const awayAndBack = async () => {
   await goToDesk(pane, 'Shared desk');
   await pane.locator('[data-chat-input]:visible').waitFor({ state: 'detached' });
   await goToDesk(pane, 'Checkout');
};
const settled = () => pane.evaluate(() => Promise.all(document.getAnimations().filter((one) => one.effect.getTiming().iterations === 1).map((one) => one.finished.catch(() => {}))).then(() => {}));
const middleOf = async (one) => {
   const { y, height } = await one.boundingBox();
   return y + height / 2;
};
const shot = async (name) => {
   if (!process.env.FLOWIE_SHOTS) return;
   await settled();
   await work.shot(`open-${name}-light`);
   await work.theme('dark');
   await pane.waitForTimeout(500);
   await work.shot(`open-${name}-dark`);
   await work.theme('light');
};
// What the landscape shows now, to see whether it moves. VI: Phong cảnh đang hiện gì, để biết nó có chuyển động không.
const picture = (one) => one.locator('[data-landscape]').evaluate((canvas) => canvas.toDataURL());

before(async () => {
   // The agent found on this machine is always the stand-in, version 9.9.9. VI: Agent tìm thấy trên máy luôn là bản giả, phiên bản 9.9.9.
   bin = await mkdtemp(join(tmpdir(), 'flowie-open-'));
   const fake = join(APP, 'test', 'fixtures', 'fake-claude.mjs');
   if (process.platform === 'win32') await writeFile(join(bin, 'claude.cmd'), `@node "${fake}" %*\r\n`);
   else {
      await writeFile(join(bin, 'claude'), `#!/bin/sh\nexec node "${fake}" "$@"\n`);
      await chmod(join(bin, 'claude'), 0o755);
   }
   work = await openWorkspaceApp({
      env: { FLOWIE_CLAUDE_PATH: fake, PATH: `${bin}${delimiter}${process.env.PATH}` },
      settings: { defaultAgent: 'claude', usage: { claude: false, codex: false, antigravity: false, show: 'used' } },
      tabs: [{ contentType: 'agent-session', chatId: '30000000-0000-4000-8000-000000000001', launchAgent: 'claude' }],
      make: async (repository, git) => {
         await writeFile(join(repository, 'readme.md'), '# Read me\n');
         git('add', '-A');
         git('commit', '-q', '-m', 'first version');
      },
   });
   pane = work.pane;
   pane.setDefaultTimeout(10_000);
});
// Plan usage as the app's own process would send it. VI: Mức dùng gói như chính tiến trình của app gửi.
const sendUsage = () =>
   work.app.evaluate(({ webContents }) => webContents.getAllWebContents().find((one) => one.getURL().endsWith('ai.html')).send('ai:usage', [
      { agent: 'claude', windows: [{ key: 'session', label: '5h', usedPercent: 2 }, { key: 'weekly', label: '7d', usedPercent: 18 }], checkedAt: Date.now() },
   ]));
after(async () => {
   await work?.end();
   await rm(bin, { recursive: true, force: true });
});

test('an agent’s tile opens with its name over the landscape and its box in the middle', async () => {
   await count(1);
   const opening = front().locator('[data-opening-name]');
   await opening.waitFor();
   // The installed version comes a moment later. VI: Phiên bản đã cài tới sau một chút.
   await until('its version', async () => /Claude Code\s+checkout · 9\.9\.9/i.test(await opening.innerText()));
   const box = front().locator('.composer');
   const tile = await front().boundingBox();
   const at = ((await middleOf(box)) - tile.y) / tile.height;
   assert.ok(at > 0.4 && at < 0.75, `the box is at ${at}`);
   // The folder and the usage are read apart, and a real read of the usage may come over the one sent, so it is sent until all is there.
   // VI: Thư mục và mức dùng được đọc riêng, và lần đọc mức dùng thật có thể đè lên lần vừa gửi, nên gửi lại tới khi đủ cả.
   await until('the folder and the usage', async () => {
      await sendUsage();
      const facts = (await front().locator('[data-tile-facts]').innerText()).replace(/\s+/g, ' ').toLowerCase();
      return ['checkout', '5h 2%', '7d 18%'].every((word) => facts.includes(word));
   });
   await shot('one');

   const was = await picture(front());
   await until('it moves', async () => (await picture(front())) !== was);
   await pane.emulateMedia({ reducedMotion: 'reduce' });
   await awayAndBack();
   await front().locator('[data-opening] canvas').waitFor();
   await pane.waitForTimeout(300);
   const still = await picture(front());
   await pane.waitForTimeout(700);
   assert.equal(await picture(front()), still);
   assert.equal(await pane.evaluate(() => document.getAnimations().length), 0);
   await pane.emulateMedia({ reducedMotion: 'no-preference' });
});

test('a tile out of the front keeps what is typed in one line, and one press opens it', async () => {
   const first = chats().first();
   const input = first.locator('[data-chat-input]');
   await input.fill('first line\nsecond line\nthird line');
   const open = (await first.locator('.composer').boundingBox()).height;
   await pane.getByRole('button', { name: 'Split right' }).click();
   await front().locator('[data-block="terminal"]').click();
   await until('the terminal', async () => (await front().getAttribute('data-tab-kind')) === 'terminal');
   await front().locator('[data-landscape]').waitFor();
   await first.locator('[data-folded]').waitFor();
   const folded = (await first.locator('.composer').boundingBox()).height;
   assert.ok(folded < 45 && folded < open / 2, `${open} became ${folded}`);
   assert.equal(await input.inputValue(), 'first line\nsecond line\nthird line');
   assert.ok(await first.getByRole('button', { name: 'Send' }).isVisible());
   assert.equal(await first.getByRole('button', { name: 'Attach files' }).isVisible(), false);
   await shot('behind');
   await input.click();
   await until('open again', async () => (await first.locator('[data-folded]').count()) === 0);
   assert.ok((await first.locator('.composer').boundingBox()).height > 90);
   await shot('beside');
});

test('before anything is said, `/` offers commands and the model menu is whole inside the window', async () => {
   const box = () => front().locator('[data-chat-input]');
   const model = () => front().locator('[data-composer-tools] button', { hasText: 'Sonnet 5.5' }).first();
   const typed = await box().inputValue();
   await box().fill('/');
   await front().locator('[data-suggest="command"]', { hasText: '/review' }).waitFor();
   // A low window, where the menu has less room above the box than it is tall. VI: Cửa sổ thấp, nơi khoảng trống trên ô nhập thấp hơn menu.
   const size = await pane.evaluate(() => [innerWidth, innerHeight]);
   await work.app.evaluate(({ BaseWindow }) => BaseWindow.getAllWindows()[0].setContentSize(1000, 520));
   await until('the low window', () => pane.evaluate(() => innerHeight < 600));
   for (const command of ['/effort', '/model']) {
      await box().fill(command);
      await pane.keyboard.press('Enter');
      const first = front().locator('.pop-in button', { hasText: 'Default (fake)' }).first();
      await first.waitFor();
      await settled();
      const [menu, item, height] = [await front().locator('.pop-in').boundingBox(), await first.boundingBox(), await pane.evaluate(() => innerHeight)];
      assert.ok(menu.y >= 0 && menu.y + menu.height <= height, `the menu is at ${menu.y} to ${menu.y + menu.height} of ${height}`);
      assert.ok(item.y >= menu.y, 'Claude’s first model is in sight');
      assert.equal(await box().inputValue(), '');
      if (command === '/model') await shot('model-menu');
      await pane.keyboard.press('Escape');
   }
   await work.app.evaluate(({ BaseWindow }, [width, height]) => BaseWindow.getAllWindows()[0].setContentSize(width, height), size);
   // A model named with the command is picked at once, and nothing was sent. VI: Nêu tên model kèm lệnh thì chọn luôn, và chưa gửi gì.
   await box().fill('/model haiku');
   await pane.keyboard.press('Enter');
   await front().locator('[data-composer-tools] button', { hasText: 'Haiku' }).first().waitFor();
   await box().fill('/model sonnet');
   await pane.keyboard.press('Enter');
   await model().waitFor();
   assert.equal(await front().locator('[data-opening]').count(), 1);
   await box().fill(typed);
});

test('the first message sends the box to the bottom, and only the landscape stays', async () => {
   const first = chats().first();
   await first.locator('[data-chat-input]').fill('hello');
   await pane.keyboard.press('Enter');
   await until('the opening name is gone', async () => (await first.locator('[data-opening-name]').count()) === 0);
   assert.equal(await first.locator('[data-landscape]').count(), 1);
   await settled();
   const tile = await first.boundingBox();
   const box = await first.locator('.composer').boundingBox();
   assert.ok(tile.y + tile.height - (box.y + box.height) < 30);
   await shot('started');
   await awayAndBack();
   await first.locator('.composer').waitFor();
   assert.equal(await pane.locator('[data-opening]').count(), 0);
});

test('an agent opens on the shared desk, in the home folder', async () => {
   await pane.locator('[data-desk-tab]').click();
   await count(1);
   await front().locator('[data-block="agent:claude"]').click();
   await front().locator('[data-choice="home"]').click();
   await front().locator('[data-opening] canvas').waitFor();
   assert.match(await front().locator('[data-tile-facts]').innerText(), /~/);
   await shot('home');
   await front().locator('[data-chat-input]').fill('where are you');
   await pane.keyboard.press('Enter');
   await front().getByText(`In ${homedir().replaceAll('\\', '/')} now.`).waitFor();
});

test('a new agent changes its folder in its box, with what is typed and picked kept, until something is said', async () => {
   const folder = () => front().locator('[data-folder]');
   const pick = async (id) => {
      await folder().click();
      await front().locator(`[data-folder-choice="${id}"] button`).click();
   };
   // Said something in this one, so its folder is only named. VI: Chat này đã nói rồi nên chỉ còn ghi tên thư mục.
   assert.equal(await folder().count(), 0);
   assert.match(await front().locator('[data-tile-facts]').innerText(), /~/);

   await pane.getByRole('button', { name: 'Split right' }).click();
   await front().locator('[data-block="agent:claude"]').click();
   await front().locator('[data-choice="home"]').click();
   await folder().waitFor();
   await count(2);
   await front().locator('[data-chat-input]').fill('where are you');
   await front().getByRole('button', { name: 'Ask for approval' }).click();
   await front().getByRole('button', { name: /^Plan/ }).click();
   await folder().click();
   await shot('folder');
   // Escape closes the list and changes nothing. VI: Escape đóng danh sách và không đổi gì.
   await pane.keyboard.press('Escape');
   assert.equal(await front().locator('[data-folder-choice]').count(), 0);

   // To the project, from the keyboard. VI: Sang dự án, bằng bàn phím.
   await folder().click();
   const choices = await front().locator('[data-folder-choice]').evaluateAll((all) => all.map((one) => one.dataset.folderChoice));
   assert.equal(choices[0], 'home');
   assert.equal(choices.at(-1), 'other');
   await front().locator(`[data-folder-choice="${choices[1]}"] button`).focus();
   await pane.keyboard.press('Enter');
   // In a project the box asks for the branch instead of the folder. VI: Trong dự án, ô nhập hỏi nhánh thay cho thư mục.
   await front().locator('[data-start]').waitFor();
   assert.equal(await folder().count(), 0);
   assert.equal(await front().locator('[data-chat-input]').inputValue(), 'where are you');
   await front().getByRole('button', { name: /^Plan/ }).waitFor();
   await shot('folder-moved');

   // To a folder that was no project yet. VI: Sang một thư mục chưa là dự án.
   await pane.locator('[data-desk-tab]').click();
   await count(1);
   await pane.getByRole('button', { name: 'Split right' }).click();
   await front().locator('[data-block="agent:claude"]').click();
   await front().locator('[data-choice="home"]').click();
   await folder().waitFor();
   await front().locator('[data-chat-input]').fill('where are you');
   const other = join(work.folder, 'other-place');
   await mkdir(other);
   await work.app.evaluate(({ dialog }, path) => void (dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [path] })), other);
   await pick('other');
   await until('the box in the new folder', async () => /other-place/.test(await folder().innerText().catch(() => '')));
   assert.equal(await front().locator('[data-chat-input]').inputValue(), 'where are you');
   await front().locator('[data-chat-input]').press('Enter');
   await front().getByText(/In .*other-place now\./).waitFor();
   assert.equal(await folder().count(), 0);

   // Nothing is left behind on the shared desk. VI: Không để lại gì trên Bàn chung.
   await pane.locator('[data-desk-tab]').click();
   await count(1);
   await front().getByText('where are you').first().waitFor();
});

test('six opening tiles stay smooth, and a landscape out of sight is not drawn', async () => {
   await front().locator('[data-chat-input]').blur();
   while ((await tiles().count()) < 6) {
      const before = await tiles().count();
      await pane.getByRole('button', { name: before % 2 ? 'Split right' : 'Split down' }).click();
      await front().locator('[data-block="agent:claude"]').click();
      await front().locator('[data-choice="home"]').click();
      // A low tile hides the name. VI: Ô thấp ẩn tên.
      await front().locator('[data-opening-name]').waitFor({ state: 'attached' });
      await count(before + 1);
   }
   await settled();
   await shot('six');
   // Nothing of an opening is outside its own tile or over its bar, however low the tile.
   // VI: Không phần nào của màn mở đầu nằm ngoài ô của nó hay đè lên thanh của ô, dù ô thấp tới đâu.
   const outside = await pane.evaluate(() =>
      [...document.querySelectorAll('[data-tile]')].flatMap((tile) => {
         const bar = tile.querySelector('[data-tile-bar]')?.getBoundingClientRect();
         const name = tile.querySelector('[data-opening-name]')?.getBoundingClientRect();
         return name?.height && name.top < bar.bottom ? [`${name.top} is above ${bar.bottom}`] : [];
      })
   );
   assert.deepEqual(outside, []);
   const frames = await pane.evaluate(async () => {
      const times = [];
      let last = await new Promise(requestAnimationFrame);
      const until = last + 3000;
      while (last < until) {
         const now = await new Promise(requestAnimationFrame);
         times.push(now - last);
         last = now;
      }
      return times.sort((a, b) => a - b);
   });
   const at = (part) => frames[Math.floor(frames.length * part)];
   console.log(`# six openings: median ${at(0.5).toFixed(1)} ms, 95% ${at(0.95).toFixed(1)} ms, worst ${frames.at(-1).toFixed(1)} ms`);
   assert.ok(at(0.5) < 250, `median frame ${at(0.5)} ms`);

   // The same landscapes move in sight and stand still while another desk is in front.
   // VI: Cùng những phong cảnh đó chuyển động khi đang thấy, và đứng yên khi một bàn khác ở phía trước.
   // Those in sight are marked: a low tile hides its own, and the project has one too. VI: Đánh dấu các cảnh đang thấy: ô thấp ẩn cảnh của nó, và dự án cũng có một cảnh.
   const pictures = () => pane.evaluate(() => [...document.querySelectorAll('[data-landscape][data-seen]')].map((one) => [one.checkVisibility({ visibilityProperty: true }), one.toDataURL()]));
   await pane.evaluate(() => [...document.querySelectorAll('[data-opening] [data-landscape]')].filter((one) => one.checkVisibility({ visibilityProperty: true })).forEach((one) => (one.dataset.seen = '')));
   const was = await pictures();
   assert.ok(was.length);
   await until('they move', async () => (await pictures())[0][1] !== was[0][1]);
   await pane.locator('[data-worktree-tab]').first().click();
   await chats().first().waitFor();
   await pane.waitForTimeout(300);
   const hidden = await pictures();
   assert.deepEqual(hidden.map(([seen]) => seen), was.map(() => false));
   await pane.waitForTimeout(2500);
   assert.deepEqual(await pictures(), hidden);
});
