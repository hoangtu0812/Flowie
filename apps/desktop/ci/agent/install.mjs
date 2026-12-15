import { copyFile, mkdir, mkdtemp, realpath, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

// Puts the stand-in where only the person's shell finds it, as with an app opened from the Dock.
// VI: Đặt chương trình đóng vai ở nơi chỉ shell của người dùng tìm thấy, như khi app mở từ Dock.
export async function installAgent(t) {
   const home = await realpath(await mkdtemp(join(tmpdir(), 'flowie-agent-')));
   t.after(() => rm(home, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 }));
   const bin = join(home, 'bin');
   const folder = join(home, 'work');
   await mkdir(bin);
   await mkdir(folder);
   const program = join(bin, 'claude.mjs');
   await copyFile(join(import.meta.dirname, 'claude.mjs'), program);
   await writeFile(join(bin, 'claude.cmd'), `@"${process.execPath}" "${program}" %*\r\n`);
   await writeFile(
      join(bin, 'claude'),
      `#!/bin/sh\nexec "${process.execPath}" "${program}" "$@"\n`,
      { mode: 0o755 }
   );
   for (const name of ['.zprofile', '.bash_profile']) {
      await writeFile(join(home, name), `export PATH="${bin}:$PATH"\n`);
   }
   await writeFile(join(home, '.zshrc'), '');
   const windows = process.platform === 'win32';
   return {
      home,
      folder,
      env: windows ? { PATH: `${bin};${process.env.PATH}` } : { HOME: home },
      missing: (name) => writeFile(join(bin, 'missing'), name),
   };
}
