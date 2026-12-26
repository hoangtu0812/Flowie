import { existsSync } from 'node:fs';
import { delimiter, isAbsolute, join } from 'node:path';

// The environment for the person's own programs: their terminals, and git with the hooks it runs. The Claude SDK sets a
// variable in Flowie's process that stops Windows from finding a `build.bat` in its own folder; it goes no further than
// Flowie unless the person set it themselves, which is read here before the SDK loads.
// VI: Môi trường cho chương trình của chính người dùng: terminal của họ, và git cùng các hook nó chạy. SDK của Claude đặt trong tiến
// VI: trình Flowie một biến khiến Windows không tìm `build.bat` ở chính thư mục của nó; biến đó không đi quá Flowie, trừ khi chính
// VI: người dùng đã đặt, điều được đọc ở đây trước khi SDK được nạp.
const chosen = process.env.NoDefaultCurrentDirectoryInExePath;
export function ownEnv() {
   const env = { ...process.env };
   if (!chosen) delete env.NoDefaultCurrentDirectoryInExePath;
   return env;
}

// `flowie.cmd` for a command line. cmd reads the file in the system's old code page, so a part with other letters, such as
// a Vietnamese account name, travels in an environment variable, which keeps them.
// VI: `flowie.cmd` cho một dòng lệnh. cmd đọc file theo bảng mã cũ của hệ thống, nên phần có chữ khác, như tên tài khoản tiếng
// VI: Việt, được đưa qua biến môi trường, nơi giữ nguyên các chữ đó.
export function cmdShim(parts: string[]) {
   const env: Record<string, string> = {};
   const words = parts.map((part, at) => {
      if (/^[\w.-]+$/.test(part)) return part;
      if (/^[\x20-\x7e]*$/.test(part)) return `"${part}"`;
      env[`FLOWIE_RUN_${at}`] = part;
      return `"%FLOWIE_RUN_${at}%"`;
   });
   return { text: `@${words.join(' ')} %*\r\n`, env };
}

// A program by its full path on Windows: there, a bare name such as `node` is first looked for in the folder the command
// runs in, which is a repository other people write to. Elsewhere only PATH is searched. Undefined when PATH has none.
// VI: Một chương trình bằng đường dẫn đầy đủ trên Windows: ở đó, tên trần như `node` được tìm trước tiên trong thư mục đang chạy
// VI: lệnh, tức một repository có người khác ghi vào. Hệ khác chỉ tìm trong PATH. Trả undefined khi PATH không có.
export function programOn(name: string, PATH = process.env.PATH ?? '') {
   if (process.platform !== 'win32') return name;
   const folders = PATH.split(delimiter).map((folder) => folder.replace(/^"|"$/g, ''));
   return folders.filter(isAbsolute).map((folder) => join(folder, `${name}.exe`)).find((file) => existsSync(file));
}

// Node that is not there fails to start with a plain "not found", never as a program of the repository.
// VI: Node không có thì mở báo lỗi "không tìm thấy", không bao giờ là một chương trình của repository.
export const nodeOn = (PATH?: string) => programOn('node', PATH) ?? 'C:\\node-not-found\\node.exe';

// What runs cli.js: Node when the person has it, which starts fastest, or else Flowie itself with
// --flowie-cli (entry.ts), so `flowie`, the agent hooks and Codex's notify work on a computer without
// Node. FLOWIE_CLI_RUNTIME=app chooses Flowie (tests do).
// VI: Thứ chạy cli.js: Node nếu người dùng có, mở nhanh nhất, không thì chính Flowie với --flowie-cli (entry.ts),
// VI: nên `flowie`, hook của agent và notify của Codex chạy được trên máy không có Node. FLOWIE_CLI_RUNTIME=app chọn
// VI: Flowie (test làm vậy).
// In the installed app cli.js sits outside the archive, where Node can read it.
// VI: Trong bản cài, cli.js nằm ngoài gói nén để Node đọc được.
export function cliRuntime() {
   const cli = join(__dirname, '..', 'cli.js').replace(/app\.asar([\\/])/, 'app.asar.unpacked$1');
   const inPath = () => (process.env.PATH ?? '').split(delimiter).some((folder) => folder && existsSync(join(folder, 'node')));
   const node = (process.platform === 'win32' || inPath()) && programOn('node');
   if (node && process.env.FLOWIE_CLI_RUNTIME !== 'app') return { cli, runtime: [node, cli] };
   // Asked for only here: code that never starts the CLI also runs outside Electron. VI: Chỉ nạp ở đây: code không mở CLI còn chạy cả ngoài Electron.
   const { app } = require('electron') as typeof import('electron');
   return { cli, runtime: [process.execPath, ...(app.isPackaged ? [] : [app.getAppPath()]), '--flowie-cli', '--'] };
}
