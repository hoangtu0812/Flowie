// The chat's cards, working line, answered request, diagram and table, as in the approved prototype (DTD-2155), in the real app with a
// stand-in for Claude Code. VI: Thẻ, dòng đang làm, câu trả lời cho yêu cầu, sơ đồ và bảng của chat, đúng bản mẫu đã duyệt (DTD-2155),
// VI: trong app thật với bản giả của Claude Code.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { once } from 'node:events';
import { chmod, mkdir, mkdtemp, readFile, realpath, writeFile } from 'node:fs/promises';
import { flowieServer } from './flowie-server.mjs';
import { tmpdir } from 'node:os';
import { delimiter, join } from 'node:path';
import { after, before, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { _electron } from '@playwright/test';
import { endApp } from './stop-daemon.mjs';
import { newWorktree, until } from './wait.mjs';

const APP = fileURLToPath(new URL('..', import.meta.url)).slice(0, -1);
const FAKE = join(APP, 'test', 'fixtures', 'fake-claude.mjs');
const server = flowieServer();
const git = (cwd, ...args) => execFileSync('git', args, { cwd, stdio: 'pipe' }).toString().trim();
let FLOWIE, home, profile, bin, folder, app, pane, running;

async function launch() {
   app = await _electron.launch({
      args: [APP, `--user-data-dir=${profile}`],
      env: {
         ...process.env,
         FLOWIE_DESKTOP_URL: FLOWIE,
         FLOWIE_CLAUDE_PATH: FAKE,
         FLOWIE_THEMES_DIR: join(home, 'themes'),
         FAKE_CLAUDE_LOG: join(home, 'fake.log'),
         FAKE_CLAUDE_HOLD: join(home, 'hold'),
         // `claude --version` finds the stand-in first. VI: `claude --version` gặp bản giả trước.
         PATH: `${bin}${delimiter}${process.env.PATH}`,
      },
   });
   running = app.process();
   pane = await app.firstWindow();
   await pane.waitForURL('**/ai.html');
   await pane.waitForLoadState('domcontentloaded');
   pane.on('pageerror', (error) => console.log('[pane error]', error.message));
   await app.evaluate(({ webContents }) => {
      const view = webContents.getAllWebContents().find((one) => one.getURL().endsWith('ai.html'));
      view.send('app:theme', { scheme: 'dark', lang: 'en' });
   });
}

async function quit() {
   // "Stop all and quit": these tests want every session to end with the app.
   // VI: "Dừng hết và thoát": các test này muốn mọi phiên kết thúc cùng app.
   await app.evaluate(({ dialog }) => void (dialog.showMessageBoxSync = () => 1));
   const ended = once(running, 'exit');
   await app.evaluate(({ app: electron }) => void setTimeout(() => electron.quit()));
   await ended;
}

const chat = () => pane.locator('[data-chat]').first();
const input = () => pane.locator('[data-chat-input]').first();
// The step the stand-in stays at until the next call. VI: Bước mà agent giả dừng lại cho tới lần gọi sau.
const hold = (tool) => writeFile(join(home, 'hold'), tool);
async function send(text) {
   await input().fill(text);
   await input().press('Enter');
}

before(async () => {
   server.listen(0, '127.0.0.1');
   await once(server, 'listening');
   FLOWIE = `http://127.0.0.1:${server.address().port}/flowie`;
   home = await realpath(await mkdtemp(join(tmpdir(), 'flowie-cards-')));
   bin = join(home, 'bin');
   await mkdir(bin);
   if (process.platform === 'win32') {
      await writeFile(join(bin, 'claude.cmd'), `@node "${FAKE}" %*\r\n`);
   } else {
      await writeFile(join(bin, 'claude'), `#!/bin/sh\nexec node "${FAKE}" "$@"\n`);
      await chmod(join(bin, 'claude'), 0o755);
   }
   const origin = join(home, 'origin');
   await mkdir(origin);
   git(origin, 'init', '-q', '-b', 'main');
   git(
      origin,
      '-c',
      'user.name=T',
      '-c',
      'user.email=t@e.com',
      'commit',
      '-q',
      '--allow-empty',
      '-m',
      'first'
   );
   const repository = join(home, 'acme-web');
   git(home, 'clone', '-q', origin, repository);
   git(repository, 'config', 'user.name', 'Tu Pham');
   profile = join(home, 'profile');
   await mkdir(profile);
   // The workspaces folder exists, as one chosen in Settings would. VI: Thư mục workspaces có sẵn, như thư mục chọn trong Settings.
   await mkdir(join(home, 'workspaces'), { recursive: true });
   await writeFile(
      join(profile, 'ai-workspace.json'),
      JSON.stringify({
         schemaVersion: 1,
         repos: [
            {
               id: 'acme',
               path: repository.replaceAll('\\', '/'),
               displayName: 'acme-web',
               badgeColor: '#3b82f6',
               addedAt: 1,
               kind: 'git',
            },
         ],
         settings: { workspaceDir: join(home, 'workspaces') },
      })
   );
   folder = join(home, 'workspaces', 'acme-web', 'Say-hello');
});

after(() => endApp({ profile, running, server, folder: home }));

// Pictures for the person who compares with the prototype. VI: Ảnh cho người so với bản mẫu.
const shot = (name) => process.env.FLOWIE_SHOTS && pane.screenshot({ path: join(process.env.FLOWIE_SHOTS, `${name}.png`) });
const card = (words) => chat().locator('[data-tool-card]', { hasText: words }).last();
const colour = (locator, name) => locator.evaluate((one, name) => getComputedStyle(one)[name], name);
const variable = (name) => pane.evaluate((name) => {
   const probe = document.body.appendChild(document.createElement('i'));
   probe.style.color = `var(${name})`;
   const { color } = getComputedStyle(probe);
   probe.remove();
   return color;
}, name);

test('a step runs in a 35 px card, slides in, and the line over the box says what is done', async () => {
   await launch();
   await pane.getByText('acme-web', { exact: true }).first().waitFor();
   await newWorktree(pane);
   await pane.getByRole('dialog').waitFor();
   await pane.locator('[role=dialog] select').nth(1).selectOption('claude');
   await pane.locator('[role=dialog] input').first().fill('Cards');
   await pane.keyboard.press('Control+Enter');
   await pane.getByRole('dialog').waitFor({ state: 'detached' });
   await chat().getByText(/Echo: Cards/).waitFor();
   await app.evaluate(({ webContents }) => webContents.getAllWebContents().find((one) => one.getURL().endsWith('ai.html')).send('app:theme', { scheme: 'dark', lang: 'vi' }));
   // Every slide that starts, since each is over in 300 ms. Its length is read from the style: on a slow machine the slide is over, and no longer
   // listed, before this is told. VI: Mọi lần trượt bắt đầu, vì mỗi lần chỉ kéo dài 300 ms. Thời lượng đọc từ style: ở máy chậm, lần trượt đã
   // VI: xong và không còn trong danh sách trước khi có tin báo.
   await pane.evaluate(() => {
      globalThis.slides = [];
      addEventListener('animationstart', ({ animationName, target }) => globalThis.slides.push([animationName, parseFloat(getComputedStyle(target).animationDuration) * 1000]), true);
   });
   await hold('Read');
   await send('split the fee');
   const read = card('Đọc');
   await read.waitFor();
   assert.equal(await read.getAttribute('data-tool-card'), 'running');
   assert.equal(await read.locator('button').first().evaluate((one) => one.offsetHeight), 35);
   assert.equal(await read.getByRole('img', { name: 'Đang chạy' }).count(), 1);
   assert.equal(await read.locator('[data-tool-tag]').count(), 0);
   // Told with the next frame, which a slow machine draws later. VI: Được báo ở khung hình kế tiếp, máy chậm thì vẽ muộn hơn.
   assert.deepEqual(await until('the card slides in', () => pane.evaluate(() => globalThis.slides.find(([name]) => name === 'chat-card-in'))), ['chat-card-in', 300]);

   const line = chat().locator('[data-working-for]');
   await line.getByText('Đang đọc code').waitFor();
   assert.equal(await line.getByText('Esc để dừng').count(), 1);
   assert.deepEqual(await line.locator('.chat-beat i').evaluateAll((all) => all.map((one) => [getComputedStyle(one).animationDuration, getComputedStyle(one).animationDelay])), [['1.2s', '0s'], ['1.2s', '0.16s'], ['1.2s', '0.32s']]);
   // Right over the box. VI: Ngay trên ô nhập.
   const [above, box] = [await line.boundingBox(), await chat().locator('.composer').boundingBox()];
   assert.ok(box.y - above.y - above.height < 12, JSON.stringify([above, box]));
   const clock = line.locator('.font-mono');
   assert.match(await clock.innerText(), /^\d+\.\ds$/);
   const at = Number.parseFloat(await clock.innerText());
   await until('the clock moves by tenths', async () => { const now = Number.parseFloat(await clock.innerText()); return now > at && now < at + 1; }, 5000, 20);

   const status = chat().locator('[data-chat-status]');
   assert.equal(await status.innerText(), 'Đang làm');
   assert.equal(await colour(status, 'color'), await variable('--agent-working'));
   await hold('Edit');
   await line.getByText('Đang sửa').waitFor();
   await shot('run');
   await hold('Bash');
});

test('an edit stays one line until it is pressed, then shows its lines with their numbers, colours, edge and changed words', async () => {
   const edit = card('Sửa');
   const head = edit.locator('button').first();
   await edit.getByText('Xong').waitFor();
   assert.equal(await head.getAttribute('aria-expanded'), 'false');
   assert.equal(await edit.evaluate((one) => one.offsetHeight), 37);
   await shot('closed');
   await head.click();
   await edit.locator('[data-chat-diff]').waitFor();
   // By key too: closed, then open again. VI: Bằng phím cũng được: đóng, rồi mở lại.
   await head.press('Enter');
   await edit.locator('[data-chat-diff]').waitFor({ state: 'detached' });
   await head.press('Enter');
   await edit.locator('[data-chat-diff]').waitFor();
   assert.match(await edit.locator('button').first().innerText(), /phi-van-chuyen\.ts\s*\+3 −2\s*\d+,\d s\s*Xong/);
   const rows = await edit.locator('.chat-code [data-kind]').evaluateAll((all) => all.map((row) => [row.dataset.kind, row.querySelector('u').textContent, row.querySelector('s').textContent, [...row.querySelectorAll('mark')].map((one) => one.textContent)]));
   assert.deepEqual(rows.map((row) => row.slice(0, 3)), [['same', '6', ''], ['del', '7', '−'], ['del', '8', '−'], ['add', '7', '+'], ['add', '8', '+'], ['add', '9', '+'], ['same', '10', '']]);
   assert.ok(/\bphi\b/.test(rows[1][3].join()) && !rows[1][3].join().includes('PHI_MAC_DINH'), JSON.stringify(rows[1]));
   assert.ok(/\bcacPhi\b/.test(rows[4][3].join()) && !rows[4][3].join().includes('PHI_MAC_DINH'), JSON.stringify(rows[4]));
   assert.ok(await edit.locator('.hljs-keyword').count());
   const added = edit.locator('[data-kind=add]').first();
   assert.equal(await colour(added, 'borderLeftWidth'), '2px');
   assert.equal(await colour(added, 'borderLeftColor'), await variable('--added'));
   await chat().locator('[data-working-for]').getByText('Đang chạy test').waitFor();
   await shot('test');
   await hold('');
});

test('a test run stays one line too, and shows coloured ticks and faint times once pressed', async () => {
   const run = card('pnpm test');
   const output = run.locator('[data-output]');
   await run.getByText('Xong').waitFor();
   assert.equal(await output.count(), 0);
   // The card the person opened stays open while the turn goes on. VI: Thẻ người dùng đã mở vẫn mở khi lượt chạy tiếp.
   assert.equal(await card('Sửa').locator('[data-chat-diff]').count(), 1);
   await run.locator('button').first().click();
   await output.waitFor();
   assert.doesNotMatch(await output.innerText(), /\[3/);
   assert.deepEqual(await output.locator('.text-added').allInnerTexts(), [' ✓', ' ✓', '7 passed']);
   assert.deepEqual(await output.locator('.text-muted-foreground').allInnerTexts(), ['4 ms', '1 ms', '(7)']);
});

test('an answered request stays 420 ms with its answer, leaves in 150 ms, then the command slides in', async () => {
   const request = pane.locator('[data-approval]').first();
   await request.waitFor();
   assert.equal(await chat().locator('[data-chat-status]').innerText(), 'Cần bạn');
   assert.equal(await colour(chat().locator('[data-chat-status]'), 'color'), await variable('--agent-question'));
   assert.equal(await chat().locator('[data-tool-card]', { hasText: 'git push' }).count(), 0);
   await shot('ask');
   await pane.evaluate(() => {
      // With the time of the frame before: what is first seen in one frame came at some moment after the one before it, and frames are far
      // apart on a loaded machine. VI: Kèm giờ của khung hình trước đó: thứ thấy lần đầu ở một khung hình đã xuất hiện vào lúc nào đó sau khung
      // VI: hình trước, mà máy đang tải thì các khung hình cách nhau xa.
      // Every change of the page is looked at too: what stays 150 ms can come and go between two frames.
      // VI: Mỗi thay đổi của trang cũng được xem: thứ chỉ ở lại 150 ms có thể đến rồi đi giữa hai khung hình.
      const seen = (globalThis.seen = []);
      let last = performance.now();
      const note = (name) => seen.some(([one]) => one === name) || seen.push([name, performance.now(), last]);
      const look = () => {
         const answered = document.querySelector('[data-answered]');
         if (answered) note(answered.dataset.leaving ? 'leaving' : answered.innerText.trim());
         if ([...document.querySelectorAll('[data-tool-card]')].some((one) => one.textContent.includes('git push'))) note('card');
         last = performance.now();
      };
      const changes = new MutationObserver(look);
      changes.observe(document.body, { subtree: true, childList: true, attributeFilter: ['data-leaving'] });
      const frame = () => {
         look();
         if (seen.some(([one]) => one === 'card')) changes.disconnect();
         else requestAnimationFrame(frame);
      };
      frame();
   });
   await request.getByRole('button', { name: /^Cho phép/ }).first().click();
   await card('git push').waitFor();
   // The card is there before the frame that notes it. VI: Thẻ có mặt trước khung hình ghi nhận nó.
   const seen = await until('the card, noted', () => pane.evaluate(() => globalThis.seen.some(([one]) => one === 'card') && globalThis.seen));
   assert.deepEqual(seen.map(([name]) => name), ['Đã cho phép', 'leaving', 'card']);
   assert.ok(seen[1][1] - seen[0][2] >= 418, JSON.stringify(seen));
   assert.ok(seen[2][1] - seen[1][2] >= 148, JSON.stringify(seen));
   await chat().getByText('Đã đẩy lên').waitFor();
   const status = chat().locator('[data-chat-status]');
   await until('done', async () => (await status.innerText()) === 'Xong');
   assert.equal(await colour(status, 'color'), await variable('--added'));
   assert.equal(await chat().locator('[data-working-for]').count(), 0);
});

test('a diagram has the theme colours, its first and last steps in the accent, and lights on its lines', async () => {
   const block = chat().locator('[data-language=mermaid]').last();
   const image = block.locator('img[data-diagram]');
   await image.waitFor();
   assert.match(await block.locator('header').innerText(), /mermaid\s*flowchart\s*Chép/);
   const hex = async (name) => '#' + (await variable(name)).match(/\d+/g).slice(0, 3).map((one) => Number(one).toString(16).padStart(2, '0')).join('');
   const [hot, text] = [await hex('--hot'), await hex('--foreground')];
   const drawn = await image.evaluate((one) => {
      const root = new DOMParser().parseFromString(decodeURIComponent(one.src.split(',').slice(1).join(',')), 'image/svg+xml');
      const lights = [...root.querySelectorAll('[data-light]')];
      return { accents: [...root.querySelectorAll('.node')].filter((node) => [...node.querySelectorAll('*')].some((part) => part.style?.stroke)).map((node) => node.textContent.trim()), lights: lights.map((light) => light.getAttribute('style')), style: root.querySelector('style').textContent };
   });
   assert.deepEqual(drawn.accents, ['Đơn hàng', '58.000']);
   assert.equal(drawn.lights.length, 4);
   assert.match(drawn.lights[0], /light 2\.4s linear infinite/);
   assert.ok(drawn.style.includes(text), text);
   assert.match(hot, /^#[0-9a-f]{6}$/);
   await image.scrollIntoViewIfNeeded();
   await image.evaluate((one) => one.decode());
   await shot('end');
});

test('a table has flat lines and numbers on the right, and code in a sentence wears the accent', async () => {
   const table = chat().locator('table').last();
   assert.deepEqual(await table.locator('th').evaluateAll((all) => all.map((one) => getComputedStyle(one).textAlign)), ['left', 'right', 'right']);
   const cell = table.locator('td').nth(1);
   assert.equal(await colour(cell, 'borderLeftWidth'), '0px');
   assert.equal(await colour(cell, 'borderBottomWidth'), '1px');
   assert.match(await colour(cell, 'fontFamily'), /Mono/);
   const word = chat().locator('.chat-word', { hasText: 'phiVanChuyen' }).last();
   assert.equal(await colour(word, 'color'), await variable('--hot'));
});

test('the newest turn stays open, and folds when the next one begins', async () => {
   assert.equal(await chat().locator('[data-tool-card]').count(), 4);
   assert.equal(await chat().getByRole('button', { name: /^Worked for/ }).count(), 0);
   await send('say nothing');
   await chat().getByRole('button', { name: /^Worked for/ }).waitFor();
   assert.equal(await chat().locator('[data-tool-card]').count(), 0);
});

test('a refused command says so on its card, and Escape stops a turn', async () => {
   await send('split the fee');
   const request = pane.locator('[data-approval]').first();
   await request.waitFor();
   await request.getByRole('button', { name: /^Từ chối/ }).first().click();
   await chat().locator('[data-answered=denied]').waitFor();
   const refused = chat().locator('[data-tool-card=denied]');
   await refused.waitFor();
   assert.equal(await refused.locator('[data-tool-tag]').innerText(), 'Đã từ chối');
   assert.equal(await refused.locator('[data-took]').count(), 0);
   await chat().getByText('Tôi chưa đẩy lên').waitFor();
   await chat().locator('[data-working-for]').waitFor({ state: 'detached' });

   // The turn stays at its first step: further on it asks, which hides its working line as if it had stopped, and what is sent then waits.
   // VI: Lượt dừng ở bước đầu: đi tiếp thì nó hỏi quyền, dòng đang làm bị ẩn như thể lượt đã dừng, và tin gửi lúc đó phải chờ.
   await hold('Read');
   const floating = pane.locator('[data-desk-list][data-floating]');
   const listKey = `${process.platform === 'darwin' ? 'Meta' : 'Control'}+b`;
   if (!(await pane.locator('[data-desk-list]').count())) await pane.keyboard.press(listKey);
   if (!(await floating.count())) await pane.locator('[data-desk-list]').getByRole('button', { name: /^(Bỏ ghim|Unpin)/ }).click();
   if (!(await floating.count())) await pane.keyboard.press(listKey);
   await floating.waitFor();
   await send('split the fee');
   await card('Đọc').waitFor();
   await chat().locator('[data-working-for]').waitFor();
   // A list floating over the tiles goes first and keeps the key, also with nothing in focus.
   // VI: Danh sách đang nổi trên các ô đóng trước và giữ phím đó, kể cả khi không gì giữ bàn phím.
   assert.equal(await floating.count(), 1);
   await pane.evaluate(() => document.activeElement.blur());
   await pane.keyboard.press('Escape');
   await floating.waitFor({ state: 'detached' });
   await pane.waitForTimeout(300);
   assert.equal(await chat().locator('[data-working-for]').count(), 1);
   await input().press('Escape');
   await chat().locator('[data-working-for]').waitFor({ state: 'detached' });
   assert.match(await readFile(join(home, 'fake.log'), 'utf8'), /in control_request interrupt/);
   await hold('');
});

test('with reduced motion nothing slides, beats or runs', async () => {
   await pane.emulateMedia({ reducedMotion: 'reduce' });
   await pane.evaluate(() => (globalThis.slides = []));
   await send('split the fee');
   await chat().locator('.chat-beat').waitFor();
   assert.deepEqual(await chat().locator('.chat-beat i').evaluateAll((all) => all.map((one) => getComputedStyle(one).animationName)), ['none', 'none', 'none']);
   const request = pane.locator('[data-approval]').first();
   await request.waitFor();
   await request.getByRole('button', { name: /^Cho phép/ }).first().click();
   await chat().getByText('Đã đẩy lên').last().waitFor();
   assert.equal(await chat().locator('[data-answered]').count(), 0);
   assert.deepEqual(await pane.evaluate(() => globalThis.slides.filter(([name]) => name.startsWith('chat-'))), []);
   const image = chat().locator('img[data-diagram]').last();
   await image.waitFor();
   await until('a still diagram', async () => !decodeURIComponent(await image.getAttribute('src')).includes('data-light'));
   await quit();
});
