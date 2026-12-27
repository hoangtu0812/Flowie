// One terminal, in a process of its own started with utilityProcess.fork: a crash here takes down
// neither Flowie nor another terminal. Stopping this process closes the terminal and everything that
// runs in it, so there is one way to close it, whether a person closes it, Flowie quits or crashes.
// VI: Một terminal, chạy trong tiến trình riêng mở bằng utilityProcess.fork: hỏng ở đây không kéo theo
// VI: Flowie hay terminal khác. Dừng tiến trình này là đóng terminal và mọi thứ đang chạy trong đó, nên
// VI: chỉ có một cách đóng, dù người dùng đóng, Flowie thoát hay Flowie bị sập.
import { userInfo } from 'node:os';
import { basename, join } from 'node:path';
import { spawn } from 'node-pty';
import { BASH_LOADS } from './ai/shell-marks';
import { isMouseReport, MOUSE_OFF } from './ai/terminal-modes';

const { cwd, cols, rows, zdotdir } = JSON.parse(process.argv[2]);
const windows = process.platform === 'win32';

// `cd` in PowerShell never changes the process's own folder, so its prompt says where it is, as Windows Terminal has it
// (OSC 9;9), ahead of the person's own prompt, which still finds `$?` and `$LASTEXITCODE` as the last command left them.
// The same prompt says where a command ended and how (OSC 133 D and A), and the reader of the line says which one starts
// (C), so the screen can tell one command from the next; with no PSReadLine nothing says so, and all else works.
// What it prints is one of two, by the style in the file FLOWIE_PROMPT, read before each prompt so that open terminals follow Settings:
// Flowie's own, an empty row, the folder and `❯`, where the folder's colour holds the number of the prompt for the bar that the window
// draws over it (ai-ui/Prompts.tsx); or the person's, untouched. With no style chosen, a prompt other than PowerShell's own stays.
// A command that asks a question of its own (nested, debugger) has the person's prompt, which says so. Ctrl+Alt+Shift+F12, sent by the
// window, prints the prompt anew with what is typed; PSReadLine has to be told how many rows it takes, or it prints over others.
// Plain text, not -EncodedCommand, which antivirus programs distrust; it holds no double quote, so it needs no escaping.
// VI: `cd` trong PowerShell không đổi thư mục của chính tiến trình, nên dấu nhắc của nó báo đang ở đâu, theo cách của Windows
// VI: Terminal (OSC 9;9), đặt trước dấu nhắc riêng của người dùng; dấu nhắc đó vẫn thấy `$?` và `$LASTEXITCODE` như lệnh cuối để
// VI: lại. Cũng dấu nhắc ấy báo một lệnh kết thúc ở đâu và ra sao (OSC 133 D và A), còn phần đọc dòng lệnh báo lệnh nào bắt đầu
// VI: (C), để màn hình phân biệt được từng lệnh; không có PSReadLine thì không báo gì, mọi thứ khác vẫn chạy.
// VI: Thứ nó in ra là một trong hai, theo kiểu ghi trong file FLOWIE_PROMPT, đọc trước mỗi dấu nhắc để terminal đang mở theo kịp Cài đặt:
// VI: của Flowie, gồm một hàng trống, tên thư mục và `❯`, trong đó màu của tên thư mục giữ số thứ tự của dấu nhắc cho thanh mà cửa sổ vẽ
// VI: đè lên (ai-ui/Prompts.tsx); hoặc của người dùng, giữ nguyên. Chưa chọn kiểu thì dấu nhắc khác bản gốc của PowerShell được giữ.
// VI: Dấu nhắc lồng và dấu nhắc gỡ lỗi luôn là của người dùng, vì nó nói rõ điều đó. Ctrl+Alt+Shift+F12, do cửa sổ gửi, in lại dấu nhắc
// VI: cùng phần đang gõ; phải báo PSReadLine dấu nhắc chiếm mấy hàng, nếu không nó in đè lên hàng khác.
// VI: Viết dạng chữ thường, không dùng -EncodedCommand vì phần mềm diệt virus nghi ngờ nó; không có dấu nháy kép nên khỏi escape.
const SAYS_PLACE = [
   '$global:FlowiePrompt = $function:prompt',
   "$global:FlowieOwn = [string]$function:prompt -notmatch '^\\s*.PS \\$\\(\\$executionContext\\.SessionState\\.Path\\.CurrentLocation\\)\\$\\(.>. \\* \\(\\$nestedPromptLevel \\+ 1\\)\\) .;?\\s*(#.*\\s*)*$'",
   '$global:FlowieN = [int][DateTime]::Now.TimeOfDay.TotalSeconds % 2048',
   'function global:prompt { $ok = $?; $code = $global:LASTEXITCODE; $esc = [string][char]27; $end = [string][char]7',
   "$ran = if ($global:FlowieRan) { $esc + ']133;D;' + $(if ($ok) { 0 } elseif ($code) { $code } else { 1 }) + $end }; $global:FlowieRan = $false",
   "$style = if ($env:FLOWIE_PROMPT -and [IO.File]::Exists($env:FLOWIE_PROMPT)) { [IO.File]::ReadAllText($env:FLOWIE_PROMPT).Trim() }",
   "$drawn = $env:FLOWIE_PROMPT -and !$NestedPromptLevel -and !$PSDebugContext -and $(if ($style) { $style -ne 'mine' } else { !$global:FlowieOwn })",
   "$at = if ($PWD.Provider.Name -eq 'FileSystem') { $esc + ']9;9;' + $PWD.ProviderPath + $end }",
   "if (!$ok) { Write-Error 'x' -ErrorAction Ignore }",
   "$tell = $(if ($style) { 'mine' } else { 'own' })",
   '$text = if ($drawn) { $global:FlowieN = ($global:FlowieN + 1) % 2048; $n = $global:FlowieN; $here = if ($at) { $PWD.ProviderPath } else { $PWD.Path }',
   "$leaf = $here.TrimEnd('\\').Split('\\')[-1]; if ($leaf.Length -gt 20) { $leaf = $leaf.Substring(0, 19) + [char]0x2026 }",
   "$tell = [string]$n + ';cwd=' + $here",
   "$rgb = [string](32 + ($n -band 15)) + ';' + (144 + (($n -shr 4) -band 7)) + ';' + (160 + ($n -shr 7))",
   "$name = [char]10 + $esc + '[38;2;' + $rgb + 'm' + $leaf + $esc + '[0m' + [char]10",
   "$esc + $(if ($ok) { '[32m' } else { '[31m' }) + [char]0x276F + $esc + '[0m ' } else { $name = ''; & $global:FlowiePrompt }",
   '$global:FlowieText = $name + $text; $global:FlowieDrawn = $drawn',
   "$global:LASTEXITCODE = $code; [string]$ran + $at + $name + $esc + ']133;A;flowie=' + $tell + $end + $text }",
   'if ($function:PSConsoleHostReadLine) { $global:FlowieRead = $function:PSConsoleHostReadLine',
   "function global:PSConsoleHostReadLine { $ok = $?; try { & $global:FlowieLine } catch {}; if (!$ok) { Write-Error 'x' -ErrorAction Ignore }; $line = & $global:FlowieRead",
   "try { if ($line.Trim()) { $global:FlowieRan = $true; [Console]::Write([char]27 + ']133;C;cmdline_url=' + [Uri]::EscapeDataString($line.Substring(0, [Math]::Min(300, $line.Length))) + [char]7) } } catch {}",
   '$line }',
   // Asked for only now that the prompt is in sight: PSReadLine takes a while to load. VI: Chỉ hỏi khi dấu nhắc đã hiện: PSReadLine nạp mất một lúc.
   '$global:FlowieLine = { $options = [Microsoft.PowerShell.PSConsoleReadLine]::GetOptions()',
   'if ($null -eq $global:FlowieExtra) { $global:FlowieExtra = $options.ExtraPromptLineCount',
   "Set-PSReadLineKeyHandler -Chord 'Ctrl+Alt+Shift+F12' -ScriptBlock { $rows = -1; $bare = [regex]::Replace($global:FlowieText, '\\e\\[[\\d;]*m|\\e\\][^\\a]*\\a', '')",
   'foreach ($one in $bare.Split([char]10)) { $rows += 1 + [Math]::Floor([Math]::Max(0, $one.Length - 1) / [Console]::BufferWidth) }',
   '[Microsoft.PowerShell.PSConsoleReadLine]::GetOptions().ExtraPromptLineCount = $rows; $was = [Console]::OutputEncoding',
   'try { [Console]::OutputEncoding = [Text.UTF8Encoding]::new($false); [Microsoft.PowerShell.PSConsoleReadLine]::InvokePrompt() } finally { [Console]::OutputEncoding = $was } } }',
   '$options.ExtraPromptLineCount = $(if ($global:FlowieDrawn) { 2 } else { $global:FlowieExtra }) } }',
].join('; ');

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
