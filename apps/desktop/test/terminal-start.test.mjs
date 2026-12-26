// What a shell prints before the window knows which terminal it belongs to still reaches the screen, in the real app (DTD-2123).
// The order is forced, not timed: the daemon's answer to `pty.spawn` and the output that follows it arrive in one piece, as they
// do when the app is busy while a shell starts.
// VI: Những gì shell in ra trước khi cửa sổ biết nó thuộc terminal nào vẫn lên màn hình, trong app thật (DTD-2123). Thứ tự được ép,
// VI: không dựa vào thời gian: câu trả lời của daemon cho `pty.spawn` và output theo sau tới cùng một lúc, như khi app đang bận
// VI: trong lúc shell khởi động.
import assert from 'node:assert/strict';
import { writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { after, before, test } from 'node:test';
import { openWorkspaceApp } from './workspace-app.mjs';
import { callDaemon, until } from './wait.mjs';

let work, pane;
const screen = async () => (await pane.locator('[data-tile][data-front]:visible .xterm-rows').innerText()).replaceAll('\n', ' ');
const ticks = async () => [...(await screen()).matchAll(/tick (\d+)(?= )/g)].map(([, n]) => Number(n));

// Holds what the daemon says from the next `pty.spawn` on, until its answer and the output `words` (a pattern) after it are there, and hands it
// over at once. `during`: the terminal prints while it is asked for, so the call leaves only after `words` came once more.
// VI: Giữ lại những gì daemon nói từ `pty.spawn` kế tiếp, tới khi có câu trả lời và output `words` (một mẫu) sau nó, rồi đưa ra cùng lúc.
// VI: `during`: terminal in ra đúng lúc đang được hỏi, nên lời gọi chỉ đi sau khi `words` tới thêm một lần.
const inOnePiece = (words, during = false) => work.app.evaluate((_electron, { words, during }) => {
   const { Socket } = process.getBuiltinModule('node:net');
   const write = Socket.prototype.write;
   const printed = (line) => line.includes('"ai:pty:data"') && new RegExp(words).test(line);
   globalThis.inOnePiece = false;
   Socket.prototype.write = function (...sent) {
      if (!String(sent[0]).includes('"method":"pty.spawn"')) return write.apply(this, sent);
      Socket.prototype.write = write;
      const { emit } = this;
      let held = '';
      let asked = !during;
      this.emit = (name, ...values) => {
         if (name !== 'data') return emit.call(this, name, ...values);
         held += values[0];
         const lines = held.split('\n').slice(0, -1);
         if (!asked && lines.some(printed)) {
            asked = true;
            write.apply(this, sent);
         }
         const answer = lines.findIndex((line) => line.includes('"type":"result"') && line.includes('"replay"'));
         if (answer < 0 || !lines.slice(answer).some(printed)) return true;
         this.emit = emit;
         globalThis.inOnePiece = true;
         return emit.call(this, 'data', held);
      };
      if (asked) write.apply(this, sent);
      return true;
   };
}, { words, during });
const handedOver = () => until('the answer and the output came in one piece', () => work.app.evaluate(() => globalThis.inOnePiece), 60_000);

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
   await callDaemon(work.profile, work.app, 'pty.kill', roots[0].ptyId);
   await inOnePiece('checkout ?[>%$#]');
   await pane.reload();
   await handedOver();
   await until('the prompt', async () => (await screen()).includes('checkout'), 10_000);
});

test('a window that loads again misses nothing of a terminal that goes on printing, and shows nothing twice', async () => {
   await pane.locator('[data-tile][data-front]:visible .xterm-screen').click({ position: { x: 20, y: 40 } });
   await pane.keyboard.type(process.platform === 'win32' ? 'for($i=0;;$i++){ "tick $i "; Start-Sleep -Milliseconds 300 }' : 'i=0; while true; do echo "tick $i "; i=$((i+1)); sleep 0.3; done');
   await pane.keyboard.press('Enter');
   await until('it runs', async () => (await ticks()).length > 2);
   await inOnePiece('tick ', true);
   await pane.reload();
   await handedOver();
   const from = (await until('the terminal is back', async () => ((await ticks()).length > 2 ? ticks() : undefined))).at(-1);
   const seen = await until('it goes on', async () => ((await ticks()).at(-1) > from + 3 ? ticks() : undefined));
   await pane.locator('[data-tile][data-front]:visible .xterm-screen').click({ position: { x: 20, y: 40 } });
   await pane.keyboard.press('Control+C');
   assert.deepEqual(seen, seen.map((_, at) => seen[0] + at));
});
