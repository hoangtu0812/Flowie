// Who keeps a worktree folder from being deleted, on Windows, checked before git removes it: git deletes its
// own record of the worktree even when deleting a file fails, so anything holding the folder must refuse the
// removal first. It only reports: nothing here stops a process or deletes a file. A check that cannot finish
// throws, so it never reads as "nothing found".
// VI: Ai giữ thư mục worktree không cho xoá, trên Windows, kiểm tra trước khi git xoá: git xoá bản ghi worktree của nó kể
// VI: cả khi xoá file thất bại, nên thứ gì đang giữ thư mục phải chặn việc xoá trước. Ở đây chỉ báo: không có gì dừng
// VI: tiến trình hay xoá file. Kiểm tra không làm xong thì ném lỗi, để không bao giờ bị hiểu là "không thấy gì".
import { execFile } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { realpathSync } from 'node:fs';
import { readdir, rm, writeFile } from 'node:fs/promises';
import { join, resolve, sep, toNamespacedPath } from 'node:path';
import { tmpdir } from 'node:os';
import { programsIn } from './disk';
import { silent } from './git';
import { withoutModulePath } from './process-tree';
import { linuxOf } from './wsl';

const WINDOWS = process.platform === 'win32';

// Runs a script that prints "ok" as its last line once all its work is done; anything else (an error, a
// timeout, a missing line) throws. VI: Chạy script in "ok" ở dòng cuối khi đã làm xong mọi việc; khác đi (lỗi, hết giờ,
// VI: thiếu dòng) thì ném lỗi.
function powershell(script: string, env: Record<string, string>) {
   return new Promise<string[]>((done, fail) => {
      execFile(
         'powershell.exe',
         ['-NoProfile', '-NonInteractive', '-EncodedCommand', Buffer.from(script, 'utf16le').toString('base64')],
         { windowsHide: true, timeout: 180_000, maxBuffer: 2 ** 24, env: { ...withoutModulePath, ...env } },
         (error, stdout) => {
            const lines = String(stdout ?? '').split(/\r?\n/).filter(Boolean);
            if (error || lines.pop() !== 'ok') fail(silent('PowerShell', error ?? {}));
            else done(lines);
         }
      );
   });
}

// A path as the file system names it (links followed, 8.3 short names expanded), compared without case.
// VI: Đường dẫn như hệ thống file gọi nó (đi theo liên kết, mở rộng tên ngắn 8.3), so không phân biệt hoa thường.
function canonical(path: string) {
   try {
      return realpathSync.native(path).toLowerCase();
   } catch {
      return undefined;
   }
}

// The processes running from inside `folder` (their executable there, as electron.exe of its node_modules)
// or naming it on their command line (a dev server started from it), as "<name> (<pid>)".
// VI: Các tiến trình chạy từ bên trong `folder` (file thực thi ở đó, như electron.exe trong node_modules của nó) hoặc nêu
// VI: nó trên dòng lệnh (dev server mở từ đó), dạng "<tên> (<pid>)".
export async function programsUsing(folder: string) {
   const root = canonical(folder);
   if (!root) throw new Error(`cannot read ${folder}`);
   const lines = await powershell(
      [
         "$ErrorActionPreference = 'Stop'",
         'Get-CimInstance Win32_Process | ForEach-Object { "$($_.ProcessId)|$($_.Name)|$($_.ExecutablePath)|$($_.CommandLine)" }',
         "'ok'",
      ].join('\n'),
      {}
   );
   return lines.flatMap((line) => {
      const [pid, name, exe, ...rest] = line.split('|');
      const path = exe ? canonical(exe) : undefined;
      const inside = !!path && path.startsWith(root + sep);
      const named = rest.join('|').toLowerCase().includes(root);
      return Number(pid) !== process.pid && (inside || named) ? [`${name} (${pid})`] : [];
   });
}

// Which of `paths` (files and folders, from `everythingUnder`) could not be deleted right now, and who holds
// them. Each is opened for DELETE while sharing everything, which works exactly when every handle already
// open on it allows deletion, and changes nothing; a running executable, a file opened without delete
// sharing or a folder that is some program's current folder fails. Paths that vanished meanwhile are
// skipped; any other failure counts as busy. The holders of the first busy files are named by the Windows
// Restart Manager (a path of 260 characters or more by its 8.3 short name); naming is best effort. The list
// goes through a temporary file.
// VI: Những gì trong `paths` (file và thư mục, từ `everythingUnder`) lúc này không xoá được, và ai đang giữ chúng. Mỗi mục
// VI: được mở với quyền DELETE trong khi chia sẻ mọi thứ, việc này thành công đúng khi mọi handle đang mở trên nó đều cho
// VI: phép xoá, và không thay đổi gì; file thực thi đang chạy, file mở không chia sẻ quyền xoá, hay thư mục là thư mục hiện
// VI: tại của chương trình nào đó thì thất bại. Đường dẫn vừa biến mất được bỏ qua; mọi lỗi khác tính là đang bận. Thứ
// VI: giữ các file bận đầu tiên được Restart Manager của Windows nêu tên (đường dẫn từ 260 ký tự trở lên đi bằng tên ngắn
// VI: 8.3); việc nêu tên là cố gắng hết mức. Danh sách đi qua một file tạm.
async function busyIn(paths: string[]) {
   const list = join(tmpdir(), `flowie-held-${randomBytes(6).toString('hex')}.txt`);
   await writeFile(list, paths.join('\n'), 'utf8');
   try {
      const lines = await powershell(
         [
            "$ErrorActionPreference = 'Stop'",
            "Add-Type -TypeDefinition @'",
            'using System; using System.Linq; using System.Text; using System.Collections.Generic; using System.Runtime.InteropServices;',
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
            '  [DllImport("kernel32.dll", CharSet = CharSet.Unicode)] static extern uint GetShortPathNameW(string path, StringBuilder shorter, uint size);',
            '  static string Checkable(string file) {',
            '    if (file.Length < 260) return file;',
            '    var shorter = new StringBuilder(32768);',
            '    uint size = GetShortPathNameW(@"\\\\?\\" + file, shorter, (uint)shorter.Capacity);',
            '    var name = size == 0 ? "" : shorter.ToString().Replace(@"\\\\?\\", "");',
            '    if (name.Length == 0 || name.Length >= 260) throw new Exception("no short name for " + file);',
            '    return name;',
            '  }',
            '  static string[] Part(string[] files) {',
            '    uint session; int code = RmStartSession(out session, 0, new StringBuilder(64));',
            '    if (code != 0) throw new Exception("RmStartSession " + code);',
            '    try {',
            '      code = RmRegisterResources(session, (uint)files.Length, files, 0, null, 0, null);',
            '      if (code != 0) throw new Exception("RmRegisterResources " + code);',
            '      uint needed = 0, count = 0, reasons = 0;',
            '      code = RmGetList(session, out needed, ref count, null, ref reasons);',
            '      if (code == 0) return new string[0];',
            '      if (code != 234) throw new Exception("RmGetList " + code);',
            '      var found = new Info[needed]; count = needed;',
            '      code = RmGetList(session, out needed, ref count, found, ref reasons);',
            '      if (code != 0) throw new Exception("RmGetList " + code);',
            '      var names = new string[count];',
            '      for (int i = 0; i < count; i++) names[i] = found[i].Name + " (" + found[i].Process.Id + ")";',
            '      return names;',
            '    } finally { RmEndSession(session); }',
            '  }',
            '  [DllImport("kernel32.dll", CharSet = CharSet.Unicode, SetLastError = true)] static extern IntPtr CreateFileW(string name, uint access, uint share, IntPtr security, uint disposition, uint flags, IntPtr template);',
            '  [DllImport("kernel32.dll")] static extern bool CloseHandle(IntPtr handle);',
            '  public static string[] Check(string[] paths) {',
            '    var busy = new List<string>();',
            '    foreach (var path in paths) {',
            '      var handle = CreateFileW(@"\\\\?\\" + path, 0x10000, 7, IntPtr.Zero, 3, 0x02200000, IntPtr.Zero);',
            '      if (handle != new IntPtr(-1)) { CloseHandle(handle); continue; }',
            '      int code = Marshal.GetLastWin32Error();',
            '      if (code != 2 && code != 3) busy.Add(path);',
            '    }',
            '    var lines = busy.Select(path => "busy|" + path).ToList();',
            '    try { lines.AddRange(Part(busy.Take(50).Select(Checkable).ToArray()).Select(name => "holder|" + name)); } catch (Exception) {}',
            '    return lines.ToArray();',
            '  }',
            '}',
            "'@",
            '[FlowieHolders]::Check([IO.File]::ReadAllLines($env:FLOWIE_LIST))',
            "'ok'",
         ].join('\n'),
         { FLOWIE_LIST: list }
      );
      const of = (kind: string) => lines.filter((line) => line.startsWith(`${kind}|`)).map((line) => line.slice(kind.length + 1));
      return { busy: of('busy'), holders: [...new Set(of('holder'))] };
   } finally {
      await rm(list, { force: true });
   }
}

// The folder itself and every file and folder under it, node_modules included, without following links or
// junctions; a folder that cannot be read throws. VI: Chính thư mục và mọi file, thư mục bên trong, kể cả node_modules,
// VI: không đi theo liên kết hay junction; thư mục không đọc được thì ném lỗi.
async function everythingUnder(folder: string) {
   const found = [folder];
   const walk = async (at: string): Promise<void> => {
      for (const entry of await readdir(toNamespacedPath(at), { withFileTypes: true })) {
         const path = join(at, entry.name);
         if (entry.isDirectory()) {
            found.push(path);
            await walk(path);
         } else if (entry.isFile()) found.push(path);
      }
   };
   await walk(folder);
   return found;
}

// What keeps `folder` from being deleted on Windows: programs running from it or naming it, and every file or
// folder in it that could not be deleted now, with whoever holds those. Elsewhere open files do not stop a
// deletion, so nothing is checked. Throws when the check cannot finish.
// VI: Thứ gì giữ `folder` không cho xoá trên Windows: chương trình chạy từ đó hoặc nêu nó, và mọi file hay thư mục trong đó
// VI: lúc này không xoá được, kèm thứ đang giữ chúng. Nơi khác, file đang mở không chặn việc xoá, nên không kiểm tra gì.
// VI: Ném lỗi khi kiểm tra không làm xong.
export async function whoHolds(folder: string) {
   if (!WINDOWS) return { programs: [] as string[], busy: [] as string[], holders: [] as string[] };
   const root = resolve(folder);
   // Inside WSL a file in use can be deleted, so only the programs count, those of Linux too. VI: Trong WSL vẫn xoá được file đang dùng, nên chỉ tính chương trình, kể cả chương trình của Linux.
   if (linuxOf(root)) return { programs: (await Promise.all([programsUsing(root), programsIn(root)])).flat(), busy: [], holders: [] };
   const [programs, { busy, holders }] = await Promise.all([programsUsing(root), everythingUnder(root).then(busyIn)]);
   return { programs, busy, holders };
}
