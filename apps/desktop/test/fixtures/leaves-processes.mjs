// A test file that leaves a detached process running, as a daemon is, and never ends: test/sweep-unit.test.mjs kills it.
// VI: File test để lại một tiến trình tách rời, như daemon, và không bao giờ kết thúc: test/sweep-unit.test.mjs kill nó.
import { spawn } from 'node:child_process';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';

test('leaves a process', async () => {
   const profile = mkdtempSync(join(tmpdir(), 'left-'));
   // The process under it does not name the folder. VI: Tiến trình bên dưới nó không nêu tên thư mục.
   const script = `const c = require('node:child_process').spawn(process.execPath, ['-e', 'setTimeout(() => {}, 120000)'], { stdio: 'ignore' });
      const fs = require('node:fs');
      fs.writeFileSync(process.env.LEFT_PIDS + '.new', JSON.stringify({ file: ${process.pid}, left: [process.pid, c.pid], folder: ${JSON.stringify(tmpdir())} }));
      fs.renameSync(process.env.LEFT_PIDS + '.new', process.env.LEFT_PIDS);
      setTimeout(() => {}, 120000);`;
   spawn(process.execPath, ['-e', script, '--', `--profile=${profile}`], { detached: true, stdio: 'ignore' }).unref();
   await new Promise((resolve) => setTimeout(resolve, 120_000));
});
