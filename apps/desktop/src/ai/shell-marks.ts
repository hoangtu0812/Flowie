// How zsh tells the screen where each command starts and how it ended (OSC 133, as iTerm2, kitty and VS Code read it). zsh takes
// its first file from ZDOTDIR: this one puts ZDOTDIR back, reads the person's own `.zshenv`, and zsh goes on with the person's
// other files by itself, so nothing of theirs is skipped or changed. The prompt is Flowie's or the person's as in PowerShell
// (terminal.ts); one that neither zsh nor macOS set is the person's own.
// VI: Cách zsh báo cho màn hình mỗi lệnh bắt đầu ở đâu và kết thúc ra sao (OSC 133, như iTerm2, kitty và VS Code đọc). zsh lấy
// VI: file đầu tiên từ ZDOTDIR: file này đặt lại ZDOTDIR, đọc `.zshenv` của người dùng, rồi zsh tự đọc tiếp các file còn lại của
// VI: họ, nên không có gì của họ bị bỏ qua hay thay đổi. Dấu nhắc là của Flowie hay của người dùng thì như ở PowerShell
// VI: (terminal.ts); dấu nhắc không phải do zsh hay macOS đặt là của riêng người dùng.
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
    typeset -g _flowie_code=$?
    emulate -L zsh
    [[ -n "$_flowie_ran" ]] && printf '\e]133;D;%d\a' $_flowie_code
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
  [[ -n "$_flowie_ran" ]] && printf '\e]133;D;%d\a' "$_flowie_code"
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
  [[ "$_flowie_code" != 0 ]] && arrow=31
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
