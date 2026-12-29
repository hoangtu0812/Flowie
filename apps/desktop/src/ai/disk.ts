// What git does not do itself to the files of a worktree: seeing their kind and permission, putting a permission back, removing one. A
// folder inside WSL has this done in its Linux: from Windows a link cannot be read or removed there, and no permission is seen or kept.
// VI: Những gì git không tự làm với file của worktree: xem loại và quyền của file, trả lại quyền, xoá file. Thư mục trong WSL thì làm việc
// VI: này trong bản Linux của nó: từ Windows không đọc hay xoá được symlink ở đó, và không thấy hay giữ được quyền nào.
import { execFile } from 'node:child_process';
import { chmod, lstat, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { Problem } from './git';
import { linuxOf, linuxPath } from './wsl';
import { inLinux, linuxEnv, wordsOf, wslFailed } from './wsl-program';

// Fewer names than a command line of Windows holds. VI: Ít tên hơn mức một dòng lệnh của Windows chứa được.
const AT_ONCE = 100;

function linux(folder: string, name: string, args: string[], fine = [0]) {
   const distro = linuxOf(folder)!;
   const [program, all] = inLinux(distro, name, args);
   return new Promise<string>((done, fail) =>
      execFile(program, all, { encoding: 'buffer', windowsHide: true, timeout: 60_000, maxBuffer: 2 ** 26, env: linuxEnv(process.env, {}) }, (error, out, err) => {
         const said = wordsOf(err) || (error && wordsOf(out)) || '';
         // 1 is also what wsl.exe ends with when the program is not there. VI: 1 cũng là mã thoát của wsl.exe khi không có chương trình đó.
         if (!error || (fine.includes(error.code as number) && !wslFailed(error.code) && !said.includes('execvpe('))) return done(out.toString('utf8'));
         fail(new Problem(`${distro} không làm được \`${name}\`: ${said || error.message}`, `${distro} could not do \`${name}\`: ${said || error.message}`));
      })
   );
}

// A file of a folder inside WSL as Linux names it. Not through `join`, which changes the `//` of such a folder outside Windows and may
// change the name itself.
// VI: File của một thư mục trong WSL theo cách Linux gọi. Không dùng `join`, vì ngoài Windows nó đổi `//` của thư mục kiểu này và có thể
// VI: đổi cả tên file.
const inside = (root: string, file: string) => `${linuxPath(root).replace(/\/+$/, '')}/${file}`;

// Kind and permission of each file that is there, as `lstat` gives them. VI: Loại và quyền của từng file đang có, như `lstat` trả về.
export async function modesOf(root: string, files: string[]) {
   const modes = new Map<string, number>();
   if (!linuxOf(root)) {
      for (const file of files) await lstat(join(root, file)).then(({ mode }) => modes.set(file, mode), () => {});
      return modes;
   }
   for (let at = 0; at < files.length; at += AT_ONCE) {
      const names = new Map(files.slice(at, at + AT_ONCE).map((file) => [inside(root, file), file]));
      for (const line of (await linux(root, 'stat', ['-c', '%f %n', '--', ...names.keys()], [0, 1])).split('\n')) {
         const file = names.get(line.slice(line.indexOf(' ') + 1));
         if (file !== undefined) modes.set(file, parseInt(line, 16));
      }
   }
   return modes;
}
export const isFile = (mode: number) => (mode & 0o170000) === 0o100000;
export const isFolder = (mode: number) => (mode & 0o170000) === 0o040000;

export const setMode = async (root: string, file: string, mode: number) =>
   linuxOf(root) ? void (await linux(root, 'chmod', [(mode & 0o7777).toString(8), '--', inside(root, file)])) : chmod(join(root, file), mode);

// The programs in Linux that run in `folder` or from it, as "<name> (<pid>)". Those of another account are not seen, as in its terminal.
// VI: Các chương trình trong Linux đang chạy trong `folder` hoặc từ đó, dạng "<tên> (<pid>)". Không thấy chương trình của tài khoản khác, như trong terminal.
export async function programsIn(folder: string) {
   const path = linuxPath(folder).replace(/(?!^)\/+$/, '').replace(/[\\*?[\]]/g, '\\$&');
   const at = (await linux(folder, 'find', ['/proc', '-maxdepth', '2', '(', '-name', 'cwd', '-o', '-name', 'exe', ')', '(', '-lname', path, '-o', '-lname', `${path}/*`, ')', '-printf', '%h\n'], [0, 1])).split('\n');
   const found = [...new Set(at.filter((line) => /^\/proc\/\d+$/.test(line)))];
   if (!found.length) return [];
   // One that ended meanwhile is left out. VI: Chương trình vừa kết thúc thì được bỏ qua.
   const names = await linux(folder, 'grep', ['-H', '', '--', ...found.slice(0, AT_ONCE).map((one) => `${one}/comm`)], [0, 1, 2]);
   return [...names.matchAll(/^\/proc\/(\d+)\/comm:(.*)$/gm)].map(([, pid, name]) => `${name} (${pid})`);
}

// Three things done in Linux alone, for folders inside WSL. A folder goes only when nothing is in it; whether it went is the answer.
// VI: Ba việc chỉ làm trong Linux, cho thư mục trong WSL. Thư mục chỉ bị xoá khi không còn gì bên trong; kết quả cho biết nó có bị xoá không.
export const makeFolder = (folder: string) => linux(folder, 'mkdir', ['--', linuxPath(folder)]);
export const removeEmpty = (folder: string) => linux(folder, 'rmdir', ['--', linuxPath(folder)]).then(() => true, () => false);
// With its permission: a copy made from Windows can be read by everyone. VI: Kèm quyền của file: bản chép từ Windows thì ai cũng đọc được.
export const copyInLinux = (from: string, to: string) => linux(to, 'cp', ['-p', '--', linuxPath(from), linuxPath(to)]);

// Ends every program in Linux that was started with `name=value` in its environment, and what it started. Ending wsl.exe only closes
// their terminal, which `nohup` and the like live through. No other program has that value, unlike a pid that is used again.
// VI: Dừng mọi chương trình trong Linux được mở với `name=value` trong môi trường, và những gì nó mở. Dừng wsl.exe chỉ đóng terminal của
// VI: chúng, mà `nohup` và các lệnh tương tự vẫn sống qua được. Không chương trình nào khác có giá trị đó, khác với pid có thể được dùng lại.
const END = 'for i in {1..20}; do found=$(grep -lzxF -- "$1" /proc/[0-9]*/environ 2>/dev/null); [ "$found" ] || break; kill -9 $(tr -dc "0-9\\n" <<< "$found") 2>/dev/null; sleep 0.05; done';
export const endMarked = (folder: string, mark: string) => linux(folder, 'bash', ['-c', END, 'bash', mark]);

// A link goes, not what it points to. VI: Symlink bị xoá, không phải thứ nó trỏ tới.
export const remove = async (root: string, file: string) =>
   linuxOf(root) ? void (await linux(root, 'rm', ['-rf', '--', inside(root, file)])) : rm(join(root, file), { force: true, recursive: true });
