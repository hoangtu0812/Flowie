// The main process of the package that terminal.mjs checks. It opens terminals the way Flowie will.
// VI: Tiến trình chính của gói mà terminal.mjs kiểm tra. Nó mở terminal đúng cách Flowie sẽ làm.
import { once } from 'node:events';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { stripVTControlCharacters } from 'node:util';
import { app, utilityProcess } from 'electron';

const [ending, node, script] = process.argv.slice(-3);
const windows = process.platform === 'win32';
const alive = (pid) => {
   try {
      return process.kill(pid, 0);
   } catch {
      return false;
   }
};

function open() {
   const size = JSON.stringify({ cwd: tmpdir(), cols: 80, rows: 24 });
   const terminal = utilityProcess.fork(join(import.meta.dirname, '../dist/terminal.js'), [size]);
   const exit = once(terminal, 'exit');
   let seen = '';
   terminal.on('message', (text) => (seen += text));
   return {
      terminal,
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
}

async function check() {
   const first = open();
   first.send('echo "sum-$(echo 42)"\r');
   await first.see('a command and its result', /sum-42/);
   first.send('echo "Tiếng Việt: $(echo được)"\r');
   await first.see('Vietnamese, typed and shown', /Tiếng Việt: \$[^]*Tiếng Việt: được/);
   first.send(`echo "path ${windows ? '$env:PATH UTF-8' : '$PATH $LANG'} end"\r`);
   await first.see("the person's PATH and a language", /path [^$]*flowie-path[^$]*UTF-8 end/);

   const pids = await first.screen();
   first.send('ế');
   await first.see('a Vietnamese key in a full-screen program', /phím ế\./);
   first.send({ cols: 100, rows: 30 });
   await first.see('the new size', /size 100x30\./);
   first.send('q');
   first.send('echo "back-$(echo 42)"\r');
   await first.see('the shell after the program', /back-42/);
   first.send('exit 7\r');
   const [code] = await first.exit;
   if (code !== 7) throw new Error(`exit code ${code}`);
   if (pids.some(alive)) throw new Error('the program is still running');
   console.log('ok: leaving the shell closes the terminal');

   const second = open();
   const open2 = await second.screen();
   second.terminal.kill();
   for (let turn = 0; turn < 150 && open2.some(alive); turn += 1) {
      await new Promise((resolve) => setTimeout(resolve, 100));
   }
   if (open2.some(alive)) throw new Error('still running after the terminal was closed');
   console.log('ok: closing the terminal stops everything in it');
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
