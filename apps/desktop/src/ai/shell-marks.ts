// How zsh tells the screen where each command starts and how it ended (OSC 133, as iTerm2, kitty and VS Code read it). zsh takes
// its first file from ZDOTDIR: this one puts ZDOTDIR back, reads the person's own `.zshenv`, and zsh goes on with the person's
// other files by itself, so nothing of theirs is skipped or changed.
// VI: Cách zsh báo cho màn hình mỗi lệnh bắt đầu ở đâu và kết thúc ra sao (OSC 133, như iTerm2, kitty và VS Code đọc). zsh lấy
// VI: file đầu tiên từ ZDOTDIR: file này đặt lại ZDOTDIR, đọc `.zshenv` của người dùng, rồi zsh tự đọc tiếp các file còn lại của
// VI: họ, nên không có gì của họ bị bỏ qua hay thay đổi.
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
    [[ -n "$_flowie_ran" ]] && printf '\e]133;D;%d\a' $code
    typeset -g _flowie_ran=
    printf '\e]133;A\a'
  }
  typeset -ga preexec_functions precmd_functions
  preexec_functions+=(_flowie_starts)
  precmd_functions+=(_flowie_ended)
fi
true
`.replaceAll('\\$', '$');
