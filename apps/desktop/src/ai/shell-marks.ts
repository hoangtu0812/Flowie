// How zsh tells the screen where each command starts and how it ended (OSC 133, as iTerm2, kitty and VS Code read it). zsh takes
// its first file from ZDOTDIR: this one puts ZDOTDIR back, reads the person's own `.zshenv`, and zsh goes on with the person's
// other files by itself, so nothing of theirs is skipped or changed. The prompt is Flowie's or the person's as in PowerShell
// (SAYS_PLACE, below); one that neither zsh nor macOS set is the person's own.
// VI: Cách zsh báo cho màn hình mỗi lệnh bắt đầu ở đâu và kết thúc ra sao (OSC 133, như iTerm2, kitty và VS Code đọc). zsh lấy
// VI: file đầu tiên từ ZDOTDIR: file này đặt lại ZDOTDIR, đọc `.zshenv` của người dùng, rồi zsh tự đọc tiếp các file còn lại của
// VI: họ, nên không có gì của họ bị bỏ qua hay thay đổi. Dấu nhắc là của Flowie hay của người dùng thì như ở PowerShell
// VI: (SAYS_PLACE, bên dưới); dấu nhắc không phải do zsh hay macOS đặt là của riêng người dùng.
export const ZSHENV = String.raw`if [[ -n "$FLOWIE_ZDOTDIR" ]]; then
  export ZDOTDIR="$FLOWIE_ZDOTDIR"
else
  unset ZDOTDIR
fi
unset FLOWIE_ZDOTDIR
[[ -r "\${ZDOTDIR:-$HOME}/.zshenv" ]] && source "\${ZDOTDIR:-$HOME}/.zshenv"
if [[ -o interactive ]]; then
  _flowie_starts() {
    emulate -L zsh
    local text="\${1[1,300]}"
    typeset -g _flowie_ran=1
    printf '\e]133;C;cmdline=%s\a' "\${text//[[:cntrl:]]/ }"
  }
  _flowie_ended() {
    local code=$?
    emulate -L zsh
    # Before the first command, the code is that of the last line of the person's files: no reason for a red arrow.
    # VI: Trước lệnh đầu tiên, mã là của dòng cuối trong các file của người dùng: không phải lý do để mũi tên đỏ.
    if [[ -n "$_flowie_ran" ]]; then
      typeset -g _flowie_code=$code
      printf '\e]133;D;%d\a' $code
    fi
    typeset -g _flowie_ran=
  }
  _flowie_prompt() {
    emulate -L zsh
    local style=
    [[ -r "$FLOWIE_PROMPT" ]] && read -r style < "$FLOWIE_PROMPT"
    # Themes add their own hooks later than this file: this one goes last, over the prompt they set.
    # VI: Theme thêm hook của chúng sau file này: hook này đứng cuối, đặt sau dấu nhắc mà chúng đặt.
    precmd_functions=(\${precmd_functions:#_flowie_prompt} _flowie_prompt)
    if [[ "$PROMPT" != "$_flowie_drawn" ]]; then
      typeset -g _flowie_own="$PROMPT" _flowie_right="$RPROMPT"
    fi
    if [[ -z "$style" ]]; then
      case "$_flowie_own" in
        ('%m%# '|'%n@%m %1~ %# ') style=flowie ;;
        (*) style=own ;;
      esac
    fi
    if [[ "$style" == (mine|own) ]]; then
      PROMPT="$_flowie_own" RPROMPT="$_flowie_right"
      printf '\e]133;A;flowie=%s\a' $style
      return
    fi
    typeset -gi _flowie_n=$(( (\${_flowie_n:-$SECONDS+$$} + 1) % 2048 ))
    local colour="$(( 32 + (_flowie_n & 15) ));$(( 144 + (_flowie_n >> 4 & 7) ));$(( 160 + (_flowie_n >> 7) ))"
    local arrow=32
    (( _flowie_code )) && arrow=31
    # The folder comes from zsh's own %1d and %d: a name put into the prompt would be run where a theme turned prompt_subst on.
    # VI: Tên thư mục lấy từ %1d và %d của chính zsh: nếu ghép thẳng tên vào dấu nhắc, nó sẽ bị chạy khi theme bật prompt_subst.
    PROMPT=$'\n%{\e[38;2;'"$colour"$'m%}%20>\u2026>%1d%<<%{\e[0m%}\n%{\e]133;A;flowie='"$_flowie_n"$';cwd=%d\a\e['"$arrow"$'m%}\u276f%{\e[0m%} '
    RPROMPT=
    typeset -g _flowie_drawn="$PROMPT"
  }
  _flowie_again() {
    _flowie_prompt
    zle reset-prompt
  }
  _flowie_first() {
    zle -N _flowie_again
    local map
    for map in emacs viins vicmd; bindkey -M $map '\e[24;8~' _flowie_again
    precmd_functions=(\${precmd_functions:#_flowie_first})
  }
  typeset -ga preexec_functions precmd_functions
  preexec_functions+=(_flowie_starts)
  precmd_functions+=(_flowie_ended _flowie_first _flowie_prompt)
fi
true
`.replaceAll('\\${', '${');

// The same for bash, which has no such first file for a login shell: it takes PROMPT_COMMAND from its environment, and that reads this
// file at the first prompt, after the person's own files. One that sets PROMPT_COMMAND anew keeps its prompt and gets no marks. It has to
// run in bash 3.2, the one of macOS. VI: Cũng như vậy cho bash, vốn không có file đầu tiên nào như thế cho shell đăng nhập: nó nhận
// VI: PROMPT_COMMAND từ môi trường, và lệnh đó đọc file này ở dấu nhắc đầu tiên, sau các file của người dùng. File nào tự đặt lại
// VI: PROMPT_COMMAND thì giữ dấu nhắc của mình và không có dấu. File này phải chạy được trên bash 3.2, bản của macOS.
export const BASH_LOADS = '. "$FLOWIE_BASH"';
export const BASHRC = String.raw`_flowie_code=$?
_flowie_starts() {
  [[ -n "$_flowie_waits" && -z "$COMP_LINE" && "\${PROMPT_COMMAND[*]}" != *"$BASH_COMMAND"* ]] || return 0
  _flowie_waits=
  _flowie_ran=1
  local text
  text="$(HISTTIMEFORMAT= builtin history 1)"
  [[ "$text" =~ ^[[:space:]]*[0-9]+[*[:space:]]+(.*)$ ]] && text="\${BASH_REMATCH[1]}"
  text="\${text:0:300}"
  printf '\e]133;C;cmdline=%s\a' "\${text//[[:cntrl:]]/ }"
}
_flowie_ended() {
  _flowie_code=$?
  _flowie_waits=
  # Only what the person ran makes the arrow red, not the last line of their files. VI: Chỉ lệnh người dùng chạy mới làm mũi tên đỏ, không phải dòng cuối trong các file của họ.
  [[ -n "$_flowie_ran" ]] && _flowie_last=$_flowie_code && printf '\e]133;D;%d\a' "$_flowie_code"
  _flowie_ran=
  return $_flowie_code
}
_flowie_prompt() {
  _flowie_draw
  _flowie_waits=1
  return $_flowie_code
}
_flowie_draw() {
  local style= arrow=32
  [[ -r "$FLOWIE_PROMPT" ]] && read -r style < "$FLOWIE_PROMPT"
  [[ "$PS1" != "$_flowie_drawn" ]] && _flowie_own="$PS1"
  if [[ -z "$style" ]]; then
    case "$_flowie_own" in
      '\h:\W \u\$ ' | '\s-\v\$ ') style=flowie ;;
      *) style=own ;;
    esac
  fi
  if [[ "$style" == mine || "$style" == own ]]; then
    PS1="$_flowie_own"
    printf '\e]133;A;flowie=%s\a' "$style"
    return
  fi
  _flowie_n=$(( (\${_flowie_n:-$RANDOM} + 1) % 2048 ))
  [[ -n "$_flowie_last" && "$_flowie_last" != 0 ]] && arrow=31
  _flowie_here="\${PWD//[[:cntrl:]]/}"
  _flowie_leaf="\${_flowie_here##*/}"
  [[ -z "$_flowie_leaf" ]] && _flowie_leaf="$_flowie_here"
  (( \${#_flowie_leaf} > 20 )) && _flowie_leaf="\${_flowie_leaf:0:19}"$'\xe2\x80\xa6'
  # The names stand in it as variables: put in as they are, a folder called $(…) would be run.
  # VI: Tên nằm trong đó dưới dạng biến: ghép thẳng thì thư mục tên $(…) sẽ bị chạy.
  PS1='\n\[\e[38;2;'"$(( 32 + (_flowie_n & 15) ));$(( 144 + (_flowie_n >> 4 & 7) ));$(( 160 + (_flowie_n >> 7) ))"'m\]$_flowie_leaf\[\e[0m\]\n\[\e]133;A;flowie='"$_flowie_n"';cwd=$_flowie_here\a\e['"$arrow"'m\]'$'\xe2\x9d\xaf''\[\e[0m\] '
  _flowie_drawn="$PS1"
}
export -n PROMPT_COMMAND
_flowie_loads='. "$FLOWIE_BASH"'
PROMPT_COMMAND="_flowie_ended; \${PROMPT_COMMAND/"$_flowie_loads"/_flowie_prompt}"
# Readline keeps the prompt it has: another style shows from the next one on.
# VI: Readline giữ dấu nhắc nó đang có: kiểu khác hiện từ dấu nhắc kế tiếp.
bind '"\e[24;8~": redraw-current-line'
[[ -z "$(trap -p DEBUG)" ]] && trap _flowie_starts DEBUG
_flowie_prompt
`.replaceAll('\\${', '${');

// `cd` in PowerShell never changes the process's own folder, so its prompt says where it is, as Windows Terminal has it
// (OSC 9;9), ahead of the person's own prompt, which still finds `$?` and `$LASTEXITCODE` as the last command left them.
// The same prompt says where a command ended and how (OSC 133 D and A), and the reader of the line says which one starts
// (C), so the screen can tell one command from the next; with no PSReadLine nothing says so, and all else works.
// What it prints is one of two, by the style in the file FLOWIE_PROMPT, read before each prompt so that open terminals follow Settings:
// Flowie's own, an empty row, the folder and `❯`, where the folder's colour holds the number of the prompt for the bar that the window
// draws over it (ai-ui/Prompts.tsx); or the person's, untouched. With no style chosen, a prompt other than PowerShell's own stays.
// A command that asks a question of its own (nested, debugger) has the person's prompt, which says so. Ctrl+Alt+Shift+F12, sent by the
// window, prints the prompt anew with what is typed.
// Plain text, not -EncodedCommand, which antivirus programs distrust; it holds no double quote, so it needs no escaping.
// VI: `cd` trong PowerShell không đổi thư mục của chính tiến trình, nên dấu nhắc của nó báo đang ở đâu, theo cách của Windows
// VI: Terminal (OSC 9;9), đặt trước dấu nhắc riêng của người dùng; dấu nhắc đó vẫn thấy `$?` và `$LASTEXITCODE` như lệnh cuối để
// VI: lại. Cũng dấu nhắc ấy báo một lệnh kết thúc ở đâu và ra sao (OSC 133 D và A), còn phần đọc dòng lệnh báo lệnh nào bắt đầu
// VI: (C), để màn hình phân biệt được từng lệnh; không có PSReadLine thì không báo gì, mọi thứ khác vẫn chạy.
// VI: Thứ nó in ra là một trong hai, theo kiểu ghi trong file FLOWIE_PROMPT, đọc trước mỗi dấu nhắc để terminal đang mở theo kịp Cài đặt:
// VI: của Flowie, gồm một hàng trống, tên thư mục và `❯`, trong đó màu của tên thư mục giữ số thứ tự của dấu nhắc cho thanh mà cửa sổ vẽ
// VI: đè lên (ai-ui/Prompts.tsx); hoặc của người dùng, giữ nguyên. Chưa chọn kiểu thì dấu nhắc khác bản gốc của PowerShell được giữ.
// VI: Dấu nhắc lồng và dấu nhắc gỡ lỗi luôn là của người dùng, vì nó nói rõ điều đó. Ctrl+Alt+Shift+F12, do cửa sổ gửi, in lại dấu nhắc
// VI: cùng phần đang gõ.
// VI: Viết dạng chữ thường, không dùng -EncodedCommand vì phần mềm diệt virus nghi ngờ nó; không có dấu nháy kép nên khỏi escape.
export const SAYS_PLACE = [
   '$global:FlowiePrompt = $function:prompt',
   "$global:FlowieOwn = [string]$function:prompt -notmatch '^\\s*.PS \\$\\(\\$executionContext\\.SessionState\\.Path\\.CurrentLocation\\)\\$\\(.>. \\* \\(\\$nestedPromptLevel \\+ 1\\)\\) .;?\\s*(#.*\\s*)*$'",
   '$global:FlowieN = [int][DateTime]::Now.TimeOfDay.TotalSeconds % 2048',
   'function global:prompt { if ($global:FlowieStart) { return $global:FlowieStart }; $ok = $?; $code = $global:LASTEXITCODE; $esc = [string][char]27; $end = [string][char]7',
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
   // PSReadLine looks for its row again only where the size differs from that of its last drawing: one that changed and came back left what is
   // typed next on the old row (DTD-2186). Here it is told the row, reckoned from the cursor, with a prompt that only puts the cursor there.
   // VI: PSReadLine chỉ tìm lại hàng của nó khi cỡ khác với lần vẽ trước: cỡ đổi rồi trở về như cũ thì chữ gõ sau đó nằm ở hàng cũ (DTD-2186).
   // VI: Ở đây nó được báo hàng, tính từ con trỏ, bằng một dấu nhắc chỉ đặt con trỏ vào đó.
   "Set-PSReadLineKeyHandler -Chord 'Ctrl+Alt+Shift+F11' -ScriptBlock { $typed = ''; $here = 0; [Microsoft.PowerShell.PSConsoleReadLine]::GetBufferState([ref]$typed, [ref]$here)",
   '$wide = [Console]::BufferWidth; $left = $global:FlowieLeft % $wide; $at = $left; $rows = -1',
   'foreach ($one in $typed.Substring(0, $here).Split([char]10)) { $rows += 1 + [Math]::Floor(($at + $one.Length) / $wide); $at = [Microsoft.PowerShell.PSConsoleReadLine]::GetOptions().ContinuationPrompt.Length }',
   "try { $global:FlowieStart = [char]27 + '[' + ($left + 1) + 'G'; [Microsoft.PowerShell.PSConsoleReadLine]::InvokePrompt($null, [int][Math]::Max(0, [Console]::CursorTop - $rows)) } finally { $global:FlowieStart = $null } }",
   // Where the prompt starts is reckoned from the cursor: PSReadLine keeps the row it had before a change of width wrapped the prompt otherwise.
   // VI: Hàng đầu của dấu nhắc tính từ con trỏ: PSReadLine giữ hàng cũ, dù đổi bề rộng đã làm dấu nhắc xuống dòng khác đi.
   "Set-PSReadLineKeyHandler -Chord 'Ctrl+Alt+Shift+F12' -ScriptBlock { $typed = ''; $here = 0; [Microsoft.PowerShell.PSConsoleReadLine]::GetBufferState([ref]$typed, [ref]$here)",
   "$bare = [regex]::Replace($global:FlowieText, '\\e\\[[\\d;]*m|\\e\\][^\\a]*\\a', '') + $typed.Substring(0, $here).Replace([string][char]10, [char]10 + '>> ') + '_'",
   '$wide = [Console]::BufferWidth; $rows = -1; foreach ($one in $bare.Split([char]10)) { $rows += 1 + [Math]::Floor([Math]::Max(0, $one.Length - 1) / $wide) }',
   '$top = [int][Math]::Max(0, [Console]::CursorTop - $rows); $was = [Console]::OutputEncoding',
   "try { [Console]::OutputEncoding = [Text.UTF8Encoding]::new($false); [Console]::SetCursorPosition(0, $top); [Console]::Write(' ' * ($wide * ($rows + 1) - 1))",
   '[Microsoft.PowerShell.PSConsoleReadLine]::InvokePrompt($null, $top) } finally { [Console]::OutputEncoding = $was } } }',
   '$options.ExtraPromptLineCount = $(if ($global:FlowieDrawn) { 2 } else { $global:FlowieExtra })',
   "$global:FlowieLeft = [Console]::CursorLeft; [Console]::Write([char]27 + ']133;B;flowie' + [char]7) } }",
].join('; ');
