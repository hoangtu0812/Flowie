// The main process of the package that terminal.mjs checks. It opens terminals the way Flowie will.
// VI: Tiến trình chính của gói mà terminal.mjs kiểm tra. Nó mở terminal đúng cách Flowie sẽ làm.
import { once } from 'node:events';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { stripVTControlCharacters } from 'node:util';
import { app, utilityProcess } from 'electron';
import colours from '../dist/ai/colours.js';

const [ending, node, script] = process.argv.slice(-3);
const windows = process.platform === 'win32';
const alive = (pid) => {
   try {
      return process.kill(pid, 0);
   } catch {
      return false;
   }
};
async function gone(what, pids) {
   for (let turn = 0; turn < 150 && pids.some(alive); turn += 1) {
      await new Promise((resolve) => setTimeout(resolve, 100));
   }
   if (pids.some(alive)) throw new Error(`still running: ${what}`);
   console.log(`ok: ${what}`);
}

function open() {
   const size = JSON.stringify({ cwd: tmpdir(), cols: 80, rows: 24 });
   const terminal = utilityProcess.fork(join(import.meta.dirname, '../dist/terminal.js'), [size]);
   const exit = once(terminal, 'exit');
   let seen = '';
   const one = {
      terminal,
      received: 0,
      reading: true,
      exit,
      send: (data) => terminal.postMessage(data),
      // Waits for text that arrived after the previous one.
      // VI: Chờ đoạn chữ đến sau đoạn đã chờ lần trước.
      async see(what, pattern) {
         for (let turn = 0; turn < 300; turn += 1) {
            const text = stripVTControlCharacters(seen);
            const found = pattern.exec(text);
            if (found) {
               seen = '';
               console.log(`ok: ${what}`);
               return found;
            }
            await new Promise((resolve) => setTimeout(resolve, 100));
         }
         throw new Error(`not seen: ${what}\n${JSON.stringify(seen)}`);
      },
      async screen() {
         this.send(`${windows ? '& ' : ''}"${node}" "${script}" screen\r`);
         const found = await this.see('a full-screen program', /pids (\d+) (\d+) (\d+)\./);
         return found.slice(1).map(Number);
      },
   };
   terminal.on('message', (text) => {
      // A new size is said back as an object, between the pieces of output. VI: Cỡ mới được báo lại bằng một object, xen giữa các đoạn output.
      if (typeof text !== 'string') return;
      seen += text;
      one.received += text.length;
      if (one.reading) terminal.postMessage(text.length);
   });
   return one;
}

async function check() {
   // The colours of code come from a thread, which reads a file outside the archive and says nothing when it cannot: code would only stay plain.
   // VI: Màu của code đến từ một luồng riêng, luồng này đọc một file nằm ngoài gói và im lặng khi không đọc được: code chỉ hiện chữ thường.
   const runs = await colours.inThread('colourRuns', ['a.ts', [{ kind: 'same', text: 'const a = 1;' }]], 20_000);
   if (!runs?.looks.flat().includes('hljs-keyword')) throw new Error('no colours from the package');
   console.log('ok: the colours of code');

   const first = open();
   first.send('echo "sum-$(echo 42)"\r');
   await first.see('a command and its result', /sum-42/);
   first.send('echo "Tiếng Việt: $(echo được)"\r');
   await first.see('Vietnamese, typed and shown', /Tiếng Việt: \$[^]*Tiếng Việt: được/);
   first.send(`echo "path ${windows ? '$env:PATH UTF-8' : '$PATH $LANG'} end"\r`);
   await first.see("the person's PATH and a language", /path [^$]*flowie-path[^$]*UTF-8 end/);

   const [shell, ...program] = await first.screen();
   first.send('ế');
   await first.see('a Vietnamese key in a full-screen program', /phím ế\./);
   first.send({ cols: 100, rows: 30 });
   await first.see('the new size', /size 100x30\./);
   first.send('q');
   await gone('the program ends', program);
   first.send('echo "back-$(echo 42)"\r');
   await first.see('the shell after the program', /back-42/);
   first.send('exit 7\r');
   const [code] = await first.exit;
   if (code !== 7) throw new Error(`exit code ${code}`);
   await gone('leaving the shell closes the terminal', [shell]);

   // A program that prints faster than the screen shows has to wait, and then goes on to its end.
   // VI: Chương trình in nhanh hơn màn hình hiện kịp thì phải chờ, rồi in tiếp cho tới hết.
   const fast = open();
   await fast.see('a shell', /[%$>#] *$/);
   fast.reading = false;
   const before = fast.received;
   fast.send(`${windows ? '& ' : ''}"${node}" "${script}" fast\r`);
   for (let last = -1; last !== fast.received || last - before < 10_000;) {
      last = fast.received;
      await new Promise((resolve) => setTimeout(resolve, 2000));
   }
   const unread = fast.received - before;
   if (unread > 1_000_000) throw new Error(`not held back: ${unread}`);
   console.log(`ok: held back after ${unread} characters`);
   fast.reading = true;
   fast.terminal.postMessage(unread);
   await fast.see('the rest', /the-end/);
   fast.terminal.kill();
   await fast.exit;

   const second = open();
   const pids = await second.screen();
   second.terminal.kill();
   await gone('closing the terminal stops everything in it', pids);
}

async function main() {
   try {
      if (ending === 'quit') await check();
      console.log(`left ${(await open().screen()).join(' ')}`);
      if (ending === 'quit') app.quit();
   } catch (error) {
      console.error(error);
      app.exit(1);
   }
}

app.whenReady().then(main);
