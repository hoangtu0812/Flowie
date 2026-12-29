// Stands in for wsl.exe (FLOWIE_WSL_PATH): the Linux "Test" is the folder FAKE_LINUX, whose git is this computer's. `state.json` in it says
// how it fails, and the file `on` that it runs; every call is written down in `calls.jsonl`, and starting anything in it turns it on.
// VI: Đóng vai wsl.exe (FLOWIE_WSL_PATH): bản Linux "Test" là thư mục FAKE_LINUX, có git là git của máy này. `state.json` trong đó nói nó
// VI: hỏng kiểu nào, và file `on` là nó đang chạy; mọi lời gọi được ghi vào `calls.jsonl`, và chạy bất cứ gì trong đó cũng bật nó lên.
import { spawnSync } from 'node:child_process';
import { appendFileSync, chmodSync, copyFileSync, existsSync, lstatSync, mkdirSync, readFileSync, rmdirSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const root = process.env.FAKE_LINUX;
const args = process.argv.slice(2);
const onFile = join(root, 'on');
const state = JSON.parse(readFileSync(join(root, 'state.json'), 'utf8'));
const env = Object.fromEntries((process.env.WSLENV ?? '').split(':').filter(Boolean).map((name) => [name, process.env[name]]));
appendFileSync(join(root, 'calls.jsonl'), `${JSON.stringify({ args, env })}\n`);
const own = (text) => {
   process.stdout.write(state.utf16 ? Buffer.from(text, 'utf16le') : text);
   process.exitCode = 0xffffffff;
};
if (args[0] === '--list') process.stdout.write(Buffer.from(existsSync(onFile) ? 'Khac\r\nTest\r\n' : 'Khac\r\n', state.utf16 ? 'utf16le' : 'utf8'));
else if (args[1] !== 'Test') own('Không có bản phân phối nào với tên đã cho.\r\n');
else {
   writeFileSync(onFile, '');
   const [program, ...rest] = args.slice(args.indexOf('--exec') + 1);
   const files = rest.slice(rest.indexOf('--') + 1);
   if (state.noGit) {
      process.stderr.write('<3>WSL (452 - Relay) ERROR: CreateProcessCommon:818: execvpe(git) failed: No such file or directory\n');
      process.exitCode = 1;
   } else if (state.says) {
      process.stderr.write(state.says);
      process.exitCode = 128;
   } else if (program === 'stat') {
      for (const file of files) {
         const about = lstatSync(join(root, file), { throwIfNoEntry: false });
         if (about) process.stdout.write(`${about.mode.toString(16)} ${file}\n`);
         else process.exitCode = 1;
      }
   } else if (program === 'chmod') for (const file of files) chmodSync(join(root, file), parseInt(rest[0], 8));
   else if (program === 'mkdir') {
      if (state.readOnly) {
         process.stderr.write(`mkdir: cannot create directory '${files[0]}': Permission denied\n`);
         process.exitCode = 1;
      } else mkdirSync(join(root, files[0]));
   } else if (program === 'rmdir') {
      try {
         rmdirSync(join(root, files[0]));
      } catch {
         process.exitCode = 1;
      }
   } else if (program === 'cp') copyFileSync(join(root, files[0]), join(root, files[1]));
   // The shell of a setup command is only written down, with the folder it starts in. VI: Shell của lệnh chuẩn bị chỉ được ghi lại, cùng thư mục nó bắt đầu.
   else if (program === 'bash') {
      process.stdout.write('ran in Linux\n');
      if (state.stays && rest[0] === '-lc') setInterval(() => {}, 1000);
   }
   else if (program === 'find' || program === 'grep') process.stdout.write(state[program] ?? '');
   else if (program === 'rm') for (const file of files) rmSync(join(root, file), { recursive: true, force: true });
   else {
      const here = root.replaceAll('\\', '/');
      const at = rest.indexOf('-C') + 1;
      rest[at] = here + rest[at];
      const target = rest.lastIndexOf('--') + 1;
      if ((rest.includes('remove') || rest.includes('add')) && rest[target]?.startsWith('/')) rest[target] = here + rest[target];
      const { stdout, stderr, status } = spawnSync(program, rest, { input: readFileSync(0), maxBuffer: 2 ** 26 });
      // Paths come back as Linux names them. VI: Đường dẫn trả về theo cách Linux gọi.
      const text = stdout.toString('latin1');
      process.stdout.write(Buffer.from(rest.some((one) => ['worktree', 'rev-parse'].includes(one)) ? text.replaceAll(Buffer.from(here).toString('latin1'), '') : text, 'latin1'));
      process.stderr.write(stderr);
      process.exitCode = status ?? 1;
   }
}
