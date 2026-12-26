// What a shell prints before the window knows which terminal it belongs to still reaches the screen, in the real app (DTD-2123).
// The daemon's answer to `pty.spawn` is made to reach the window after the output that follows it, as it can when the app is busy while
// a shell starts and both come to it in one piece.
// VI: Những gì shell in ra trước khi cửa sổ biết nó thuộc terminal nào vẫn lên màn hình, trong app thật (DTD-2123). Câu trả lời của
// VI: daemon cho `pty.spawn` được đưa tới cửa sổ sau output theo sau nó, như có thể xảy ra khi app đang bận trong lúc shell khởi động
// VI: và cả hai tới app cùng một lúc.
import assert from 'node:assert/strict';
import { writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { after, before, test } from 'node:test';
import { openWorkspaceApp } from './workspace-app.mjs';
import { callDaemon, openMenu, tabRows, until } from './wait.mjs';

let work, pane;
const screen = async () => (await pane.locator('[data-tile][data-front]:visible .xterm-rows').innerText()).replaceAll('\n', ' ');
const ticks = async () => [...(await screen()).matchAll(/tick (\d+)(?= )/g)].map(([, n]) => Number(n));

// Holds the daemon's answer to the next `pty.spawn` until output with `words` (a pattern) came after it, and `wait` ms more for the
// window to get that output. `during`: the terminal prints while it is asked for, so the call leaves only after `words` came once.
// VI: Giữ câu trả lời của daemon cho `pty.spawn` kế tiếp tới khi có output khớp `words` (một mẫu) đến sau nó, và thêm `wait` ms để cửa sổ
// VI: nhận output đó. `during`: terminal in ra đúng lúc đang được hỏi, nên lời gọi chỉ đi sau khi `words` đã tới một lần.
const answerLate = (words, { during = false, wait = 500 } = {}) => work.app.evaluate((_electron, { words, during, wait }) => {
   const { Socket } = process.getBuiltinModule('node:net');
   const { write } = Socket.prototype;
   const printed = (line) => line.includes('"ai:pty:data"') && new RegExp(words).test(line);
   globalThis.answered = false;
   Socket.prototype.write = function (...sent) {
      if (!String(sent[0]).includes('"method":"pty.spawn"')) return write.apply(this, sent);
      Socket.prototype.write = write;
      const { emit } = this;
      let rest = '';
      let answer;
      let asked = !during;
      let after = false;
      this.emit = (name, ...values) => {
         if (name !== 'data') return emit.call(this, name, ...values);
         const lines = (rest + values[0]).split('\n');
         rest = lines.pop();
         for (const line of lines) {
            if (!answer && line.includes('"type":"result"') && line.includes('"replay"')) {
               answer = line;
               continue;
            }
            emit.call(this, 'data', `${line}\n`);
            if (!printed(line)) continue;
            if (!asked) {
               asked = true;
               write.apply(this, sent);
            } else if (answer && !after) {
               after = true;
               setTimeout(() => {
                  this.emit = emit;
                  emit.call(this, 'data', `${answer}\n${rest}`);
                  globalThis.answered = true;
               }, wait);
            }
         }
         return true;
      };
      if (asked) write.apply(this, sent);
      return true;
   };
}, { words, during, wait });
const answered = () => until('the answer came after the output', () => work.app.evaluate(() => globalThis.answered), 60_000);

before(async () => {
   work = await openWorkspaceApp({
      tabs: [{ contentType: 'terminal', label: 'First' }],
      make: async (repository, git) => {
         await writeFile(join(repository, 'readme.md'), '# Read me\n');
         git('add', '-A');
         git('commit', '-q', '-m', 'first');
      },
   });
   pane = work.pane;
   pane.setDefaultTimeout(15_000);
   await until('the first shell', async () => (await screen()).includes('checkout'), 60_000);
});
after(() => work?.end());

// As when the app opens: the tile keeps its size, for a new size makes the shell draw its prompt again and hides the loss.
// VI: Như lúc app mở: ô giữ nguyên cỡ, vì cỡ mới khiến shell vẽ lại dấu nhắc và che mất chỗ bị rơi.
test('a terminal shows its prompt although the app was busy while its shell started', async () => {
   const { roots } = await callDaemon(work.profile, work.app, 'sessions.processes');
   // A busy computer can take longer than one try allows. VI: Máy bận có thể cần lâu hơn thời gian của một lần thử.
   await until('the old shell stopped', () => callDaemon(work.profile, work.app, 'pty.kill', roots[0].ptyId).then(() => true, () => false));
   await answerLate('checkout.{0,20}[>%$#]');
   await pane.reload();
   await answered();
   await until('the prompt', async () => (await screen()).includes('checkout'), 10_000);
});

test('a window that loads again misses nothing of a terminal that goes on printing, and shows nothing twice', async () => {
   await pane.locator('[data-tile][data-front]:visible .xterm-screen').click({ position: { x: 20, y: 40 } });
   await pane.keyboard.type(process.platform === 'win32' ? 'for($i=0;;$i++){ "tick $i "; Start-Sleep -Milliseconds 300 }' : 'i=0; while true; do echo "tick $i "; i=$((i+1)); sleep 0.3; done');
   await pane.keyboard.press('Enter');
   await until('it runs', async () => (await ticks()).length > 2);
   await answerLate('tick ', { during: true });
   await pane.reload();
   await answered();
   const from = (await until('the terminal is back', async () => ((await ticks()).length > 2 ? ticks() : undefined))).at(-1);
   const seen = await until('it goes on', async () => ((await ticks()).at(-1) > from + 3 ? ticks() : undefined));
   await pane.locator('[data-tile][data-front]:visible .xterm-screen').click({ position: { x: 20, y: 40 } });
   await pane.keyboard.press('Control+C');
   assert.deepEqual(seen, seen.map((_, at) => seen[0] + at));
});

test('a terminal closed before its shell has answered leaves no shell behind', async () => {
   const running = async () => (await callDaemon(work.profile, work.app, 'sessions.processes')).roots.map(({ ptyId }) => ptyId);
   const before = await running();
   await answerLate('checkout.{0,20}[>%$#]', { wait: 5000 });
   await openMenu(pane, 'New terminal');
   await pane.keyboard.press('Enter');
   await until('its shell', async () => (await running()).length === before.length + 1);
   const row = tabRows(pane, 'terminal').nth(1);
   await row.hover();
   await row.getByRole('button', { name: /^Close/ }).click();
   await until('the tab closed', async () => (await tabRows(pane, 'terminal').count()) === 1);
   assert.equal(await work.app.evaluate(() => globalThis.answered), false, 'closed before the answer');
   await answered();
   await until('its shell stopped', async () => (await running()).join() === before.join());
});
