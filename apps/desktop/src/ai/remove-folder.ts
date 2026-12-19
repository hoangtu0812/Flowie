// Deleting a worktree's folder before git forgets it. On Windows a worktree's node_modules/.pnpm holds paths
// longer than MAX_PATH, which git's own removal cannot delete, and dev or test programs started from that
// node_modules keep their files open. So the folder is deleted here, through `\\?\` paths, after stopping
// only the programs whose executable lies inside it, and only after it has been moved aside and checked
// again there; whatever still holds a file is named in the error.
// VI: Xoá thư mục của worktree trước khi git quên nó. Trên Windows, node_modules/.pnpm của worktree có đường dẫn dài
// VI: hơn MAX_PATH mà lệnh xoá của git không xoá được, và chương trình dev hay test mở từ node_modules đó giữ file của
// VI: chúng. Vì vậy thư mục được xoá ở đây, qua đường dẫn `\\?\`, sau khi chỉ dừng các chương trình có file thực thi
// VI: nằm trong nó, và chỉ sau khi đã dời nó sang bên và kiểm tra lại ở đó; thứ gì còn giữ file thì được nêu tên trong lỗi.
import { execFile } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { realpathSync } from 'node:fs';
import { lstat, readdir, rename, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { basename, dirname, join, resolve, sep, toNamespacedPath } from 'node:path';
import { Problem } from './git';
import { withoutModulePath } from './process-tree';

const WINDOWS = process.platform === 'win32';

function powershell(script: string, env: Record<string, string>) {
   return new Promise<string[]>((done) => {
      execFile(
         'powershell.exe',
         ['-NoProfile', '-NonInteractive', '-EncodedCommand', Buffer.from(script, 'utf16le').toString('base64')],
         { windowsHide: true, timeout: 30_000, maxBuffer: 2 ** 24, env: { ...withoutModulePath, ...env } },
         (error, stdout) => done(error ? [] : String(stdout).split(/\r?\n/).filter(Boolean))
      );
   });
}

// A path as the file system names it: links followed, 8.3 short names expanded, case as stored. Undefined
// when it cannot be read. VI: Đường dẫn như hệ thống file gọi nó: đi theo liên kết, mở rộng tên ngắn 8.3, chữ hoa thường
// VI: như đã lưu. Undefined khi không đọc được.
function canonical(path: string) {
   try {
      return realpathSync.native(path);
   } catch {
      return undefined;
   }
}

const key = (path: string) => (WINDOWS ? path.toLowerCase() : path);
const inside = (path: string, folder: string) => key(path).startsWith(key(folder.endsWith(sep) ? folder : folder + sep));

export type Program = { pid: number; started: string; path: string };

// The processes whose executable, by its canonical path, lies inside `folder` (an electron.exe or node.exe
// of its node_modules), spelled however they were started (an 8.3 alias, other case). This process, its
// parent, the given `spare` ids (the session daemon) and every process running this app's own executable
// are left out: stopping them would end Flowie or the removal itself; files they hold stop the removal later.
// VI: Các tiến trình có file thực thi, theo đường dẫn chuẩn, nằm trong `folder` (electron.exe hay node.exe trong
// VI: node_modules của nó), dù được mở bằng cách viết nào (tên ngắn 8.3, chữ hoa thường khác). Tiến trình này, tiến trình
// VI: cha, các id `spare` được đưa (daemon phiên) và mọi tiến trình chạy chính file thực thi của app này được chừa ra:
// VI: dừng chúng là dừng Flowie hoặc chính việc xoá; file chúng giữ sẽ chặn việc xoá ở bước sau.
export async function programsIn(folder: string, spare: number[] = []): Promise<Program[]> {
   const self = canonical(process.execPath);
   const kept = new Set([process.pid, process.ppid, ...spare]);
   return (await everyProgramIn(folder)).filter(
      ({ pid, path }) => !kept.has(pid) && !(self && key(path) === key(self))
   );
}

async function everyProgramIn(folder: string): Promise<Program[]> {
   if (!WINDOWS) return [];
   const root = canonical(folder);
   if (!root) return [];
   const lines = await powershell(
      'Get-CimInstance Win32_Process | Where-Object { $_.ExecutablePath -and $_.CreationDate } | ForEach-Object { "$($_.ProcessId)|$($_.CreationDate.ToFileTimeUtc())|$($_.ExecutablePath)" }',
      {}
   );
   return lines.flatMap((line) => {
      const [pid, started, ...rest] = line.split('|');
      const path = canonical(rest.join('|'));
      return path && inside(path, root) ? [{ pid: Number(pid), started, path }]
         : [];
   });
}

// Stops each program only if the process with its id still started at the same moment, through the same
// handle that read that moment, so an id reused by another process after the listing is never stopped.
// VI: Chỉ dừng mỗi chương trình nếu tiến trình mang id đó vẫn khởi động đúng thời điểm cũ, qua chính handle đã đọc thời
// VI: điểm đó, để id bị tiến trình khác dùng lại sau khi liệt kê không bao giờ bị dừng.
export function stopPrograms(programs: Program[]) {
   if (!WINDOWS || !programs.length) return Promise.resolve([] as string[]);
   return powershell(
      [
         "foreach ($target in $env:FLOWIE_TARGETS.Split(';')) {",
         "  $id, $started = $target.Split(':')",
         '  try {',
         '    $process = [Diagnostics.Process]::GetProcessById([int]$id)',
         '    if ([Math]::Abs($process.StartTime.ToFileTimeUtc() - [long]$started) -lt 10) { $process.Kill(); $process.WaitForExit(5000) | Out-Null; $id }',
         '  } catch {}',
         '}',
      ].join('\n'),
      { FLOWIE_TARGETS: programs.map(({ pid, started }) => `${pid}:${started}`).join(';') }
   );
}

// The programs holding `file` open, as "<name> (<pid>)", from the Windows Restart Manager; empty when
// none is found or elsewhere than Windows. The list goes through a temporary file, as it can be long. A
// folder that is some shell's current folder is not found this way, as the Restart Manager reports files only.
// VI: Các chương trình đang mở bất kỳ file nào trong `files`, dạng "<tên> (<pid>)", lấy từ Restart Manager của Windows;
// VI: rỗng khi không tìm thấy hay không phải Windows. Danh sách đi qua một file tạm vì có thể dài. Thư mục là thư mục
// VI: hiện tại của một shell thì không tìm được cách này, vì Restart Manager chỉ báo file.
export async function holdersOf(files: string[]) {
   if (!WINDOWS || !files.length) return [] as string[];
   const list = join(tmpdir(), `flowie-held-${randomBytes(6).toString('hex')}.txt`);
   await writeFile(list, files.join('\n'), 'utf8');
   try {
      return await holdersFrom(list);
   } finally {
      await rm(list, { force: true });
   }
}

function holdersFrom(list: string) {
   return powershell(
      [
         "Add-Type -TypeDefinition @'",
         'using System; using System.Text; using System.Runtime.InteropServices;',
         'public static class FlowieHolders {',
         '  [StructLayout(LayoutKind.Sequential)] public struct Process { public int Id; public System.Runtime.InteropServices.ComTypes.FILETIME Start; }',
         '  [StructLayout(LayoutKind.Sequential, CharSet = CharSet.Unicode)] public struct Info {',
         '    public Process Process;',
         '    [MarshalAs(UnmanagedType.ByValTStr, SizeConst = 256)] public string Name;',
         '    [MarshalAs(UnmanagedType.ByValTStr, SizeConst = 64)] public string Service;',
         '    public int Type; public uint Status; public uint Session; [MarshalAs(UnmanagedType.Bool)] public bool Restartable;',
         '  }',
         '  [DllImport("rstrtmgr.dll", CharSet = CharSet.Unicode)] static extern int RmStartSession(out uint session, int flags, StringBuilder key);',
         '  [DllImport("rstrtmgr.dll")] static extern int RmEndSession(uint session);',
         '  [DllImport("rstrtmgr.dll", CharSet = CharSet.Unicode)] static extern int RmRegisterResources(uint session, uint files, string[] names, uint processes, Process[] ids, uint services, string[] serviceNames);',
         '  [DllImport("rstrtmgr.dll")] static extern int RmGetList(uint session, out uint needed, ref uint count, [In, Out] Info[] found, ref uint reasons);',
         '  public static string[] Of(string[] files) {',
         '    uint session; if (RmStartSession(out session, 0, new StringBuilder(64)) != 0) return new string[0];',
         '    try {',
         '      if (RmRegisterResources(session, (uint)files.Length, files, 0, null, 0, null) != 0) return new string[0];',
         '      uint needed = 0, count = 0, reasons = 0;',
         '      if (RmGetList(session, out needed, ref count, null, ref reasons) != 234) return new string[0];',
         '      var found = new Info[needed]; count = needed;',
         '      if (RmGetList(session, out needed, ref count, found, ref reasons) != 0) return new string[0];',
         '      var names = new string[count];',
         '      for (int i = 0; i < count; i++) names[i] = found[i].Name + " (" + found[i].Process.Id + ")";',
         '      return names;',
         '    } finally { RmEndSession(session); }',
         '  }',
         '}',
         "'@",
         '[FlowieHolders]::Of([IO.File]::ReadAllLines($env:FLOWIE_LIST)) | Select-Object -Unique',
      ].join('\n'),
      { FLOWIE_LIST: list }
   );
}

// The files under `folder` a program could hold, without reading node_modules or git folders, at most `most`.
// VI: Các file trong `folder` mà chương trình có thể giữ, không đọc node_modules hay thư mục git, tối đa `most`.
async function filesUnder(folder: string, most = 5000) {
   const found: string[] = [];
   const walk = async (at: string): Promise<void> => {
      for (const entry of await readdir(at, { withFileTypes: true }).catch(() => [])) {
         if (found.length >= most) return;
         const path = join(at, entry.name);
         if (entry.isFile()) found.push(path);
         else if (entry.isDirectory() && entry.name !== 'node_modules' && entry.name !== '.git') await walk(path);
      }
   };
   await walk(folder);
   return found;
}

type Words = { vi: string; en: string };

async function heldProblem(error: unknown, root: string, left: Words) {
   const { code, path } = error as NodeJS.ErrnoException;
   const file = (path ?? root).replace(/^\\\\\?\\/, '');
   // A folder that would not move names whatever holds a file inside it. VI: Thư mục không dời được thì nêu thứ đang giữ file bên trong.
   const files = key(resolve(file)) === key(root) ? await filesUnder(root) : [file];
   const holders = [...new Set(await holdersOf(files))];
   const who = holders.length ? holders.join(', ') : undefined;
   return new Problem(
      `Không xoá được ${root}: ${file} ${who ? `đang bị ${who} giữ` : `đang được chương trình khác dùng hoặc bị từ chối (${code})`}. Hãy đóng chương trình đó rồi xoá lại; ${left.vi}`,
      `Could not delete ${root}: ${file} ${who ? `is held by ${who}` : `is in use by another program or access was denied (${code})`}. Close it and delete again; ${left.en}`
   );
}

const INTACT = { vi: 'worktree vẫn còn nguyên và còn trong git.', en: 'the worktree is intact and still registered with git.' };
const PARTLY = {
   vi: 'một phần file đã bị xoá; worktree vẫn còn trong git.',
   en: 'some files were deleted; the worktree is still registered with git.',
};

// Deletes the worktree folder `folder`, which the caller has verified, in four steps:
// 1. the programs inside it are stopped (Windows);
// 2. it is renamed to a hidden sibling, atomically: on Windows this fails while anything inside is open,
//    so nothing is deleted then, and no path to the old name can reach it afterwards;
// 3. `recheck` runs on the moved folder; if it throws, the folder is renamed back and nothing is deleted;
// 4. everything but the `.git` file is deleted through `\\?\` paths (links are removed, never followed),
//    then the folder; if that fails the rest is renamed back, so git still knows the worktree.
// VI: Xoá thư mục worktree `folder`, đã được bên gọi xác minh, theo bốn bước:
// VI: 1. dừng các chương trình bên trong (Windows);
// VI: 2. đổi tên thành thư mục ẩn cùng cấp, nguyên tử: trên Windows việc này thất bại khi còn gì bên trong đang mở, nên
// VI:    khi đó không xoá gì, và sau đó không đường dẫn nào theo tên cũ chạm được tới nó;
// VI: 3. `recheck` chạy trên thư mục đã dời; nếu nó ném lỗi, thư mục được đổi tên lại và không xoá gì;
// VI: 4. xoá mọi thứ trừ file `.git` qua đường dẫn `\\?\` (liên kết bị gỡ, không bao giờ bị đi theo), rồi xoá thư mục;
// VI:    nếu thất bại thì phần còn lại được đổi tên lại, để git vẫn biết worktree.
export async function removeWorktreeFolder(
   folder: string,
   { spare = [], recheck }: { spare?: number[]; recheck: (moved: string) => Promise<void> }
) {
   const root = resolve(folder);
   await stopPrograms(await programsIn(root, spare));
   // Whatever still runs from inside (this app, its daemon, a program that would not stop) keeps the folder:
   // Windows would let its files go while it runs on, broken.
   // VI: Thứ còn chạy từ bên trong (app này, daemon của nó, chương trình không chịu dừng) giữ thư mục lại: Windows sẽ để
   // VI: file của nó bị xoá trong khi nó vẫn chạy tiếp, hỏng.
   const known = (await everyProgramIn(root)).map(({ pid, path }) => `${basename(path)} (${pid})`);
   if (known.length) {
      throw new Problem(
         `Không xoá ${root}: ${known.join(', ')} đang chạy từ bên trong. Hãy đóng chương trình đó rồi xoá lại; ${INTACT.vi}`,
         `Did not delete ${root}: ${known.join(', ')} runs from inside it. Close it and delete again; ${INTACT.en}`
      );
   }
   const moved = join(dirname(root), `.${basename(root)}.removing-${randomBytes(4).toString('hex')}`);
   try {
      await rename(root, moved);
   } catch (error) {
      throw await heldProblem(error, root, INTACT);
   }
   const back = () => rename(moved, root).catch(() => {});
   try {
      if ((await lstat(moved)).isSymbolicLink()) throw new Problem('Thư mục đã bị thay.', 'The folder was replaced.');
      await recheck(moved);
   } catch (error) {
      await back();
      throw error;
   }
   const gone = (path: string) =>
      rm(toNamespacedPath(path), { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
   try {
      for (const name of await readdir(moved)) if (name !== '.git') await gone(join(moved, name));
      await gone(moved);
   } catch (error) {
      await back();
      throw await heldProblem(error, root, PARTLY);
   }
}
