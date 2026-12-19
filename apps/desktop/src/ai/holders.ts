// Who keeps a worktree folder from being deleted, on Windows, for the error a refused or failed removal
// shows. It only reports: nothing here stops a process or deletes a file.
// VI: Ai giữ thư mục worktree không cho xoá, trên Windows, để hiện trong lỗi khi việc xoá bị từ chối hay thất bại. Ở đây
// VI: chỉ báo: không có gì dừng tiến trình hay xoá file.
import { execFile } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { realpathSync } from 'node:fs';
import { readdir, rm, writeFile } from 'node:fs/promises';
import { join, sep } from 'node:path';
import { tmpdir } from 'node:os';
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
   const root = WINDOWS ? canonical(folder) : undefined;
   if (!root) return [];
   const lines = await powershell(
      'Get-CimInstance Win32_Process | ForEach-Object { "$($_.ProcessId)|$($_.Name)|$($_.ExecutablePath)|$($_.CommandLine)" }',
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

// The programs holding any of `files` open, as "<name> (<pid>)", from the Windows Restart Manager; empty when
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

// Everyone found holding `folder`: programs running from it or naming it, and programs with a file of it open.
// VI: Mọi thứ tìm thấy đang giữ `folder`: chương trình chạy từ đó hoặc nêu nó, và chương trình đang mở một file của nó.
export async function whoHolds(folder: string) {
   if (!WINDOWS) return [];
   const [programs, holders] = await Promise.all([programsUsing(folder), filesUnder(folder).then(holdersOf)]);
   return [...new Set([...programs, ...holders])];
}
