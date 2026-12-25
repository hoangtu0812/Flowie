// One terminal, in a process of its own started with utilityProcess.fork: a crash here takes down
// neither Flowie nor another terminal. Stopping this process closes the terminal and everything that
// runs in it, so there is one way to close it, whether a person closes it, Flowie quits or crashes.
// VI: Một terminal, chạy trong tiến trình riêng mở bằng utilityProcess.fork: hỏng ở đây không kéo theo
// VI: Flowie hay terminal khác. Dừng tiến trình này là đóng terminal và mọi thứ đang chạy trong đó, nên
// VI: chỉ có một cách đóng, dù người dùng đóng, Flowie thoát hay Flowie bị sập.
import { userInfo } from 'node:os';
import { basename } from 'node:path';
import { spawn } from 'node-pty';
import { isMouseReport, MOUSE_OFF } from './ai/terminal-modes';

const { cwd, cols, rows } = JSON.parse(process.argv[2]);
const windows = process.platform === 'win32';

// `cd` in PowerShell never changes the process's own folder, so its prompt says where it is, as Windows Terminal has it
// (OSC 9;9), ahead of the person's own prompt, which still finds `$?` and `$LASTEXITCODE` as the last command left them.
// Plain text, not -EncodedCommand, which antivirus programs distrust; it holds no double quote, so it needs no escaping.
// VI: `cd` trong PowerShell không đổi thư mục của chính tiến trình, nên dấu nhắc của nó báo đang ở đâu, theo cách của Windows
// VI: Terminal (OSC 9;9), đặt trước dấu nhắc riêng của người dùng; dấu nhắc đó vẫn thấy `$?` và `$LASTEXITCODE` như lệnh cuối để
// VI: lại. Viết dạng chữ thường, không dùng -EncodedCommand vì phần mềm diệt virus nghi ngờ nó; không có dấu nháy kép nên khỏi escape.
const SAYS_FOLDER = [
   '$global:FlowiePrompt = $function:prompt',
   'function global:prompt { $ok = $?; $code = $global:LASTEXITCODE',
   "$at = if ($PWD.Provider.Name -eq 'FileSystem') { [char]27 + ']9;9;' + $PWD.ProviderPath + [char]7 }",
   "if (!$ok) { Write-Error 'x' -ErrorAction Ignore }",
   '$text = & $global:FlowiePrompt; $global:LASTEXITCODE = $code; [string]$at + $text }',
].join('; ');

// An app opened from the Dock has neither the person's PATH nor a language. A login shell sets the
// first; without the second, bash takes one Vietnamese letter for several.
// VI: App mở từ Dock không có PATH của người dùng và không có ngôn ngữ. Shell đăng nhập đặt PATH; thiếu
// VI: ngôn ngữ thì bash coi một chữ tiếng Việt là nhiều ký tự.
const shell = windows ? 'powershell.exe' : (userInfo().shell ?? '/bin/zsh');
const terminal = spawn(
   shell,
   windows ? ['-NoExit', '-Command', SAYS_FOLDER] : ['-l'],
   {
      name: 'xterm-256color',
      cwd,
      cols,
      rows,
      env: { LANG: 'en_US.UTF-8', COLORTERM: 'truecolor', ...process.env },
   }
);

// A program can print faster than the screen can show. It waits while too much is on the way.
// VI: Chương trình có thể in nhanh hơn màn hình hiện kịp. Khi còn quá nhiều chữ chưa hiện thì nó phải chờ.
const MOST = 200_000;
const ENOUGH = 50_000;
let onTheWay = 0;

const show = (text: string) => {
   process.parentPort.postMessage(text);
   onTheWay += text.length;
   if (onTheWay > MOST) terminal.pause();
};
terminal.onData(show);
terminal.onExit(({ exitCode }) => process.exit(exitCode));
// `{ end: true }`: the shell is ended and this process exits with it (`onExit` above), so the folder is free
// once this process has gone. VI: `{ end: true }`: shell bị kết thúc và tiến trình này thoát theo (`onExit` ở trên), nên
// VI: thư mục được giải phóng khi tiến trình này đã thoát.
process.parentPort.on('message', ({ data }) => {
   // The shell itself is in front, so whoever asked for these reports has gone. Windows' own console keeps them from the shell.
   // VI: Chính shell đang ở phía trước, nên chương trình đã xin các báo cáo này không còn nữa. Trên Windows, console đã chặn chúng khỏi shell.
   if (typeof data === 'string' && !windows && isMouseReport(data) && basename(terminal.process).replace(/^-/, '') === basename(shell)) show(MOUSE_OFF);
   else if (typeof data === 'string') terminal.write(data);
   else if (data && typeof data === 'object' && data.end === true) terminal.kill();
   else if (typeof data === 'number') {
      onTheWay -= data;
      if (onTheWay < ENOUGH) terminal.resume();
   } else terminal.resize(data.cols, data.rows);
});
