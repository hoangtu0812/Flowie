// The process of one terminal (src/terminal.ts), alone and in Node: what it says to the session daemon that started it. An update can
// leave a daemon of 0.46.1 at work, which starts the terminal of the new version and reads each message as text.
// VI: Tiến trình của một terminal (src/terminal.ts), chạy riêng trong Node: nó nói gì với daemon phiên đã mở nó. Sau khi cập nhật có thể
// VI: còn daemon 0.46.1 đang chạy, nó mở terminal của bản mới và đọc mọi tin là chữ.
import assert from 'node:assert/strict';
import { fork } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { until } from './wait.mjs';

const folder = mkdtempSync(join(tmpdir(), 'flowie-terminal-'));
after(() => rmSync(folder, { recursive: true, force: true, maxRetries: 5 }));
const port = join(folder, 'port.cjs');
writeFileSync(port, "process.parentPort = { postMessage: (said) => process.send({ said }), on: (_name, hear) => process.on('message', (data) => hear({ data })) };");

for (const sizes of [undefined, true]) {
   test(`a new size is ${sizes ? 'said to a daemon that asks' : 'not said to a daemon that does not know it'}`, async () => {
      const heard = [];
      const terminal = fork(fileURLToPath(new URL('../dist/terminal.js', import.meta.url)), [JSON.stringify({ cwd: folder, cols: 80, rows: 24, sizes })], { execArgv: ['-r', port], silent: true });
      terminal.on('message', ({ said }) => heard.push(said));
      const gone = new Promise((done) => terminal.once('exit', done));
      await until('the shell', () => heard.length > 0);
      terminal.send({ cols: 100, rows: 30 });
      terminal.send('echo after-it\r');
      await until('its answer', () => heard.filter((said) => typeof said === 'string').join('').includes('after-it'));
      assert.deepEqual(heard.filter((said) => typeof said !== 'string'), sizes ? [{ cols: 100, rows: 30 }] : []);
      terminal.send({ end: true });
      await gone;
   });
}
