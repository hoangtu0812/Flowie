// Deleting a worktree's folder before git forgets it. On Windows a worktree's node_modules/.pnpm holds paths
// longer than MAX_PATH, which git's own removal cannot delete, and dev or test programs started from that
// node_modules keep their files open. So the folder is deleted here, through `\\?\` paths, after stopping
// only the programs whose executable lies inside it; whatever still holds a file is named in the error.
// VI: Xoá thư mục của worktree trước khi git quên nó. Trên Windows, node_modules/.pnpm của worktree có đường dẫn dài
// VI: hơn MAX_PATH mà lệnh xoá của git không xoá được, và chương trình dev hay test mở từ node_modules đó giữ file của
// VI: chúng. Vì vậy thư mục được xoá ở đây, qua đường dẫn `\\?\`, sau khi chỉ dừng các chương trình có file thực thi
// VI: nằm trong nó; thứ gì còn giữ file thì được nêu tên trong lỗi.
import { execFile } from 'node:child_process';
import { readdir, rm } from 'node:fs/promises';
import { join, resolve, toNamespacedPath } from 'node:path';
import { Problem } from './git';
import { withoutModulePath } from './process-tree';

const WINDOWS = process.platform === 'win32';

function powershell(script: string, env: Record<string, string>) {
   return new Promise<string[]>((done) => {
      execFile(
         'powershell.exe',
         ['-NoProfile', '-NonInteractive', '-EncodedCommand', Buffer.from(script, 'utf16le').toString('base64')],
         { windowsHide: true, timeout: 30_000, env: { ...withoutModulePath, ...env } },
         (error, stdout) => done(error ? [] : String(stdout).split(/\r?\n/).filter(Boolean))
      );
   });
}

// Stops the processes whose executable lies inside `folder` (an electron.exe or node.exe of its
// node_modules) and nothing else. This app's own executable is spared even when it runs from that folder,
// as stopping it would end the removal itself; the files it holds are then named by `holdersOf`.
// The folder and this app's path reach PowerShell as environment values, never as script text.
// Answers "<pid>|<name>" for each stopped process.
// VI: Dừng các tiến trình có file thực thi nằm trong `folder` (electron.exe hay node.exe trong node_modules của nó) và
// VI: không gì khác. File thực thi của chính app này được chừa ra kể cả khi chạy từ thư mục đó, vì dừng nó là dừng
// VI: luôn việc xoá; file nó giữ sẽ được `holdersOf` nêu tên. Thư mục và đường dẫn app tới PowerShell dưới dạng biến
// VI: môi trường, không bao giờ thành chữ trong script. Trả về "<pid>|<tên>" cho mỗi tiến trình đã dừng.
export function stopProgramsIn(folder: string) {
   if (!WINDOWS) return Promise.resolve([]);
   return powershell(
      [
         "$root = $env:FLOWIE_FOLDER.TrimEnd('\\') + '\\'",
         'Get-CimInstance Win32_Process | Where-Object {',
         '  $_.ExecutablePath -and $_.ExecutablePath.StartsWith($root, [StringComparison]::OrdinalIgnoreCase) -and',
         '  $_.ExecutablePath -ne $env:FLOWIE_SELF',
         '} | ForEach-Object { try { Stop-Process -Id $_.ProcessId -Force -ErrorAction Stop; "$($_.ProcessId)|$($_.Name)" } catch {} }',
      ].join('\n'),
      { FLOWIE_FOLDER: resolve(folder), FLOWIE_SELF: process.execPath }
   );
}

// The programs holding `file` open, as "<name> (<pid>)", from the Windows Restart Manager; empty when
// none is found or elsewhere than Windows. A folder that is some shell's current folder is not found this
// way, as the Restart Manager reports files only.
// VI: Các chương trình đang mở `file`, dạng "<tên> (<pid>)", lấy từ Restart Manager của Windows; rỗng khi không tìm
// VI: thấy hay không phải Windows. Thư mục là thư mục hiện tại của một shell thì không tìm được cách này, vì Restart
// VI: Manager chỉ báo file.
export function holdersOf(file: string) {
   if (!WINDOWS) return Promise.resolve([]);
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
         '  public static string[] Of(string file) {',
         '    uint session; if (RmStartSession(out session, 0, new StringBuilder(64)) != 0) return new string[0];',
         '    try {',
         '      if (RmRegisterResources(session, 1, new[] { file }, 0, null, 0, null) != 0) return new string[0];',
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
         '[FlowieHolders]::Of($env:FLOWIE_FILE)',
      ].join('\n'),
      { FLOWIE_FILE: file }
   );
}

// Deletes `folder` whole, through `\\?\` paths on Windows. The `.git` file goes last, so a deletion that
// stops halfway leaves a worktree git still knows (with files shown as deleted) rather than a stray folder;
// removing it again finishes the job. A folder already gone is fine.
// VI: Xoá trọn `folder`, qua đường dẫn `\\?\` trên Windows. File `.git` bị xoá sau cùng, để lần xoá dừng giữa chừng
// VI: để lại một worktree git vẫn biết (với file hiện là đã xoá) chứ không phải thư mục mồ côi; xoá lại sẽ làm nốt.
// VI: Thư mục đã không còn thì cũng được.
export async function removeFolder(folder: string) {
   const root = resolve(folder);
   await stopProgramsIn(root);
   const gone = (path: string) =>
      rm(toNamespacedPath(path), { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
   try {
      const names = await readdir(root).catch((error: NodeJS.ErrnoException) => {
         if (error.code === 'ENOENT') return [];
         throw error;
      });
      for (const name of names) if (name !== '.git') await gone(join(root, name));
      await gone(root);
   } catch (error) {
      const { code, path } = error as NodeJS.ErrnoException;
      const file = (path ?? root).replace(/^\\\\\?\\/, '');
      const holders = await holdersOf(file);
      const who = holders.length ? holders.join(', ') : undefined;
      throw new Problem(
         `Không xoá hết được ${root}: ${file} ${who ? `đang bị ${who} giữ` : `đang được chương trình khác dùng hoặc bị từ chối (${code})`}. Hãy đóng chương trình đó rồi xoá lại; worktree vẫn còn trong git.`,
         `Could not delete all of ${root}: ${file} ${who ? `is held by ${who}` : `is in use by another program or access was denied (${code})`}. Close it and delete again; the worktree is still registered with git.`
      );
   }
}
