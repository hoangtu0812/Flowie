// What every Electron test waits with: `until` for a condition and `callDaemon` for the session daemon.
// They used to be copied into 21 and 9 test files, and the copies read state the moment the app opened
// (daemon.json does not exist yet) or gave up after a fixed number of turns whatever the load.
// VI: Thứ mọi test Electron dùng để chờ: `until` cho một điều kiện và `callDaemon` cho daemon phiên. Trước đây
// VI: chúng được chép vào 21 và 9 file test, và bản chép đọc trạng thái ngay khi app vừa mở (daemon.json chưa có)
// VI: hoặc bỏ cuộc sau một số vòng cố định dù máy đang tải thế nào.
import { readFile } from 'node:fs/promises';
import { connect as pipeConnect } from 'node:net';
import { join } from 'node:path';
import { appKeyOf } from './app-key.mjs';

// Polls `read` every `interval` ms until it returns something truthy and returns that value. Gives up after
// `timeout` ms of wall time, not after a count of turns: a read that is slow on a loaded runner (a Playwright
// call, PowerShell on Windows) then uses up the time, not the turns. A `read` that throws ends the wait with
// that error. The message says what was awaited and how long it waited.
// VI: Hỏi `read` mỗi `interval` ms cho đến khi nó trả giá trị đúng, rồi trả giá trị đó. Bỏ cuộc sau `timeout` ms
// VI: theo đồng hồ, không theo số vòng: lệnh đọc chậm trên máy CI đang tải (gọi Playwright, PowerShell trên
// VI: Windows) thì tốn thời gian chứ không tốn số vòng. `read` ném lỗi thì dừng chờ với đúng lỗi đó. Thông báo
// VI: nói đang chờ gì và đã chờ bao lâu.
export async function until(what, read, timeout = 30_000, interval = 100) {
   const started = Date.now();
   for (;;) {
      const value = await read();
      if (value) return value;
      if (Date.now() - started >= timeout) throw new Error(`not seen: ${what} (waited ${timeout} ms)`);
      await new Promise((resolve) => setTimeout(resolve, interval));
   }
}

// Waits until the terminal in front shows `words`, scrolling by `step` pixels while it does not: on Windows a
// restored screen sits in the scrollback, above a fresh one.
// VI: Chờ tới khi terminal ở trước hiện `words`, cuộn `step` pixel mỗi lần khi chưa thấy: trên Windows màn hình
// VI: được khôi phục nằm trong vùng cuộn, phía trên màn hình mới.
export function scrollUntil(what, pane, words, step, timeout) {
   const terminal = pane.locator('[data-tile][data-front]:visible .xterm');
   return until(
      what,
      async () => {
         const text = await terminal.locator('.xterm-rows').innerText().catch(() => '');
         if (words.test(text)) return text;
         await terminal.hover({ timeout: 1000 }).catch(() => {});
         await pane.mouse.wheel(0, step);
      },
      timeout
   );
}

// A JSON file the app writes while the test runs, or `undefined` while it is not there yet or only half
// written. For the `read` of an `until`, which a plain `readFile` would end with ENOENT on the first turn.
// VI: File JSON mà app ghi trong lúc test chạy, hoặc `undefined` khi chưa có hay mới ghi nửa chừng. Dùng cho
// VI: `read` của `until`; `readFile` trần sẽ làm `until` kết thúc bằng ENOENT ngay vòng đầu.
export async function readJson(path) {
   try {
      return JSON.parse(await readFile(path, 'utf8'));
   } catch (error) {
      if (error.code === 'ENOENT' || error instanceof SyntaxError) return undefined;
      throw error;
   }
}

// The daemon's pipe and pid from `daemon.json`, waiting for the app to write it: the app starts the daemon
// after its window is up, so a test that reads the file right after `launch()` can find nothing. A file that
// exists but is half written does not parse yet, which counts as not there yet.
// VI: Pipe và pid của daemon từ `daemon.json`, chờ app ghi ra: app mở daemon sau khi cửa sổ lên, nên test đọc
// VI: file ngay sau `launch()` có thể chưa thấy gì. File có rồi nhưng mới ghi nửa chừng thì chưa parse được, coi
// VI: như chưa có.
export function daemonInfo(profile, timeout) {
   return until('daemon.json', () => readJson(join(profile, 'daemon.json')), timeout);
}

// Calls one method of the session daemon as the app, with the app's own key. Resolves with the method's value
// and rejects with the daemon's error, or when the pipe cannot be opened or closes before answering, so a
// dead daemon fails the test with a reason instead of hanging it until the test timeout.
// VI: Gọi một method của daemon phiên với vai trò app, bằng khoá của chính app. Trả về giá trị của method và
// VI: từ chối với lỗi của daemon, hoặc khi không mở được pipe hay pipe đóng trước khi trả lời, để daemon chết thì
// VI: test hỏng có lý do thay vì treo tới hết giờ của test.
export async function callDaemon(profile, app, method, ...args) {
   const { pipe } = await daemonInfo(profile);
   const token = await appKeyOf(app);
   return new Promise((resolve, reject) => {
      const socket = pipeConnect(pipe);
      let rest = '';
      socket.setEncoding('utf8');
      socket.on('error', reject);
      socket.on('close', () => reject(new Error(`the daemon closed before answering ${method}`)));
      socket.on('connect', () => socket.write(`${JSON.stringify({ type: 'hello', token, role: 'app' })}\n`));
      socket.on('data', (chunk) => {
         rest += chunk;
         for (let end; (end = rest.indexOf('\n')) >= 0; ) {
            const message = JSON.parse(rest.slice(0, end));
            rest = rest.slice(end + 1);
            if (message.type === 'welcome') socket.write(`${JSON.stringify({ type: 'call', id: 1, method, args })}\n`);
            else if (message.type === 'result') (socket.destroy(), resolve(message.value));
            else if (message.type === 'error') (socket.destroy(), reject(new Error(message.error.message)));
         }
      });
   });
}

// Waits until what has just opened is painted: on macOS Playwright's `fill` can write nothing into a box before that. The timer is
// for a window that is covered, where no frame comes.
// VI: Chờ tới khi thứ vừa mở được vẽ: trên macOS `fill` của Playwright có thể không ghi được gì vào ô trước lúc đó. Bộ hẹn giờ dành
// VI: cho cửa sổ bị che, nơi không có khung hình nào.
export const painted = (pane) =>
   pane.evaluate(() => new Promise((done) => {
      requestAnimationFrame(() => requestAnimationFrame(() => done()));
      setTimeout(done, 500);
   }));

// Gives the window of an app that just opened its size. It waits for the window to be shown first: macOS gives a window its earlier size
// back when it is shown just after the call, and it then keeps that size.
// VI: Đặt cỡ cửa sổ cho app vừa mở. Chờ cửa sổ hiện ra trước: macOS trả cửa sổ về cỡ cũ nếu cửa sổ hiện ra ngay sau lời gọi, và từ đó
// VI: nó giữ cỡ cũ.
export async function contentSize(app, pane, width, height) {
   await until('the window shown', () => app.evaluate(({ BaseWindow }) => BaseWindow.getAllWindows()[0]?.isVisible()));
   await app.evaluate(({ BaseWindow }, size) => BaseWindow.getAllWindows()[0].setContentSize(...size), [width, height]);
   await until(`a page of ${width}x${height}`, () => pane.evaluate(([width, height]) => innerWidth === width && innerHeight === height, [width, height]));
}

// Opens "Create worktree" with its key. A terminal in front keeps Ctrl N for the shell (DTD-2013) and takes the focus when it
// starts, so the focus leaves it first, and the key is pressed again until the dialog is there.
// VI: Mở "Tạo worktree" bằng phím của nó. Terminal ở trước giữ Ctrl N cho shell (DTD-2013) và nhận focus khi vừa mở, nên phải
// VI: bỏ focus trước, và bấm lại tới khi có hộp thoại.
export async function newWorktree(pane) {
   const dialog = pane.getByRole('dialog');
   await until('the Create worktree dialog', async () => {
      if (await dialog.count()) return true;
      await pane.evaluate(() => document.activeElement?.blur());
      await pane.keyboard.press('Control+n');
      return dialog.waitFor({ timeout: 1000 }).then(() => true, () => false);
   });
   await painted(pane);
}

// Opens the right column of a worktree and pins it, so it stands beside the tiles where there is room and covers none of them.
// VI: Mở cột phải của một worktree và ghim nó, để nó đứng cạnh các ô khi đủ chỗ và không che ô nào.
export async function openRight(pane) {
   const right = pane.locator('[data-right-sidebar]');
   // After a restart a pinned column comes back by itself, and a press at that moment closes it: then it is pressed again.
   // VI: Sau khi mở lại app, cột đã ghim tự hiện lại, và cú bấm đúng lúc đó sẽ đóng nó: khi đó bấm lại.
   await until('the right column', async () => {
      if (await right.count()) return true;
      await pane.locator('[data-title-bar]').getByRole('button', { name: /^Files, search, Git/ }).click();
      return right.waitFor({ timeout: 1000 }).then(() => true, () => false);
   });
   const pin = right.getByRole('button', { name: 'Pin beside the tiles' });
   if (await pin.count()) await pin.click();
}

// The list on the left (DeskList.tsx): the line of a desk, or of a worktree nothing is open in, by its name, and the rows of the
// open tabs, by what they show and their name. A row is there whether its tab is in a tile or on the shelf.
// VI: Danh sách bên trái (DeskList.tsx): dòng của một bàn, hoặc của worktree chưa mở gì, theo tên, và các dòng của tab đang mở, theo
// VI: nội dung và tên. Tab nằm trong ô hay trong khay đều có dòng.
export const deskLine = (pane, name) => pane.locator('[data-desk-section] > :first-child, [data-worktree-row]', { hasText: name }).first();
export const goToDesk = (pane, name) => deskLine(pane, name).getByRole('button').first().click();
export const tabRows = (pane, kind, hasText) => pane.locator(`[data-tab-row]${kind ? `[data-kind="${kind}"]` : ''}`, { hasText });
export const showTab = (pane, kind, hasText) => tabRows(pane, kind, hasText).first().getByRole('button').first().click();

// Opens the menu of what a tile can show, over the tiles. VI: Mở menu những gì một ô hiện được, phủ trên các ô.
export async function openMenu(pane, words = '') {
   await pane.getByRole('button', { name: 'Open a block', exact: true }).click();
   await pane.locator('[data-launcher]').waitFor();
   if (words) await pane.getByRole('combobox', { name: 'Open another tile…' }).fill(words);
}

// Presses a button that a tile shows while it is pointed at. Tiles that still glide, or the computer's real pointer, can take that away
// between the two, so it points and presses again. A press that took the tile away has worked, also when its answer came too late.
// VI: Bấm một nút mà ô chỉ hiện khi được trỏ vào. Các ô còn đang trượt, hay con trỏ thật của máy, có thể làm mất trạng thái đó giữa hai
// VI: bước, nên trỏ rồi bấm lại. Cú bấm làm ô biến mất là đã ăn, kể cả khi câu trả lời tới quá muộn.
export async function pressTile(tile, name, at) {
   let tried = false;
   await until(`${name} pressed`, async () => {
      if (tried && !(await tile.count())) return true;
      await tile.hover({ ...(tried && { timeout: 2_000 }), ...at }).catch((cause) => { if (!tried) throw cause; });
      tried = true;
      return tile.getByRole('button', { name }).click({ timeout: 2_000 }).then(() => true, () => false);
   });
}

// What the bell counts: agents waiting on the person and results not seen; '' for none.
// VI: Con số trên chuông: agent đang chờ và kết quả chưa xem; '' khi không có gì.
export const bellCount = async (pane) => (await pane.locator('[data-bell-count]').allInnerTexts()).join('').trim();
