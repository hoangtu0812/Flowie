// One terminal, in a process of its own started with utilityProcess.fork: a crash here takes down
// neither Flowie nor another terminal. Stopping this process closes the terminal and everything that
// runs in it, so there is one way to close it, whether a person closes it, Flowie quits or crashes.
// VI: Một terminal, chạy trong tiến trình riêng mở bằng utilityProcess.fork: hỏng ở đây không kéo theo
// VI: Flowie hay terminal khác. Dừng tiến trình này là đóng terminal và mọi thứ đang chạy trong đó, nên
// VI: chỉ có một cách đóng, dù người dùng đóng, Flowie thoát hay Flowie bị sập.
import { userInfo } from 'node:os';
import { basename, join } from 'node:path';
import { spawn } from 'node-pty';
import { BASH_LOADS, SAYS_PLACE } from './ai/shell-marks';
import { isMouseReport, MOUSE_OFF } from './ai/terminal-modes';

const { cwd, cols, rows, zdotdir, sizes } = JSON.parse(process.argv[2]);
const windows = process.platform === 'win32';

// An app opened from the Dock has neither the person's PATH nor a language. A login shell sets the
// first; without the second, bash takes one Vietnamese letter for several.
// VI: App mở từ Dock không có PATH của người dùng và không có ngôn ngữ. Shell đăng nhập đặt PATH; thiếu
// VI: ngôn ngữ thì bash coi một chữ tiếng Việt là nhiều ký tự.
const shell = windows ? 'powershell.exe' : (userInfo().shell ?? '/bin/zsh');
// zsh reads Flowie's `.zshenv` (ai/shell-marks.ts) in place of the person's, which that file hands back to at once.
// VI: zsh đọc `.zshenv` của Flowie (ai/shell-marks.ts) thay cho file của người dùng, và file đó trả lại ngay.
// A daemon of a version before this one has no file for bash, and no FLOWIE_PROMPT. VI: Daemon của bản cũ hơn không có file cho bash, và không có FLOWIE_PROMPT.
const marked = !zdotdir
   ? {}
   : basename(shell) === 'zsh'
     ? { ZDOTDIR: zdotdir, ...(process.env.ZDOTDIR && { FLOWIE_ZDOTDIR: process.env.ZDOTDIR }) }
     : basename(shell) === 'bash' && process.env.FLOWIE_PROMPT && !process.env.PROMPT_COMMAND
       ? { FLOWIE_BASH: join(zdotdir, 'bash'), PROMPT_COMMAND: BASH_LOADS }
       : {};
const terminal = spawn(
   shell,
   windows ? ['-NoExit', '-Command', SAYS_PLACE] : ['-l'],
   {
      name: 'xterm-256color',
      cwd,
      cols,
      rows,
      env: { LANG: 'en_US.UTF-8', COLORTERM: 'truecolor', ...process.env, ...marked },
   }
);

// A program can print faster than the screen can show. It waits while too much is on the way.
// VI: Chương trình có thể in nhanh hơn màn hình hiện kịp. Khi còn quá nhiều chữ chưa hiện thì nó phải chờ.
const MOST = 200_000;
const ENOUGH = 50_000;
let onTheWay = 0;

// PowerShell reads a line, and the size changed since the last key: that key is told first to look for its row (ai/shell-marks.ts).
// VI: PowerShell đang đọc một dòng lệnh, và cỡ đã đổi từ phím trước: trước phím đó phải bảo nó tìm lại hàng (ai/shell-marks.ts).
let reads = false;
let sized = false;
const FIND_ROW = '\x1b[23;8~';
// While the person looks through the history (Ctrl+R, Ctrl+S) or a list of completions (Ctrl+Space), a key that these do not know ends them and
// what is typed next lands in the command. So it waits for a key that closes them. A report of the focus is no key.
// VI: Khi người dùng đang tìm trong lịch sử (Ctrl+R, Ctrl+S) hoặc trong danh sách gợi ý (Ctrl+Space), một phím lạ sẽ kết thúc việc đó và chữ gõ
// VI: tiếp rơi vào dòng lệnh. Vì vậy nó chờ tới phím đóng việc đó lại. Báo cáo focus không phải là phím.
let searches = false;
const type = (keys: string) => {
   if (/^\x1b\[[IO]$/.test(keys)) return terminal.write(keys);
   const lost = sized && reads && !searches;
   if (lost) sized = false;
   searches = /[\0\x12\x13]/.test(keys) || (searches && !/[\r\x1b\x03\x07]/.test(keys));
   terminal.write(lost ? FIND_ROW + keys : keys);
};

const show = (text: string) => {
   const [starts, runs] = ['\x1b]133;B;flowie', '\x1b]133;C'].map((mark) => text.lastIndexOf(mark));
   if (starts !== runs) reads = starts > runs;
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
   else if (typeof data === 'string') type(data);
   else if (data && typeof data === 'object' && data.end === true) terminal.kill();
   else if (typeof data === 'number') {
      onTheWay -= data;
      if (onTheWay < ENOUGH) terminal.resume();
   } else {
      sized ||= data.cols !== terminal.cols || data.rows !== terminal.rows;
      terminal.resize(data.cols, data.rows);
      // Said back in line with the output, so each piece of it is known to be made for one size. VI: Báo lại theo đúng thứ tự với output, để biết mỗi đoạn được in cho cỡ nào.
      // Only to a daemon that asks: one of 0.46.1 or before, still at work after an update, takes every message for text and would then wait for ever.
      // VI: Chỉ báo cho daemon có xin: daemon 0.46.1 trở về trước, còn chạy sau khi cập nhật, coi mọi tin là chữ và sẽ chờ mãi.
      if (sizes) process.parentPort.postMessage({ cols: data.cols, rows: data.rows });
   }
});
