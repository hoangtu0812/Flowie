set -u
mkdir -p /tmp/shots
defaults write com.apple.iphonesimulator ConnectHardwareKeyboard -bool true
(cd apps/desktop && node test/tmp-host.mjs > /tmp/host.log 2>&1 &)
for i in $(seq 300); do grep -q '^ready' /tmp/host.log && break; sleep 2; done; tail -n 5 /tmp/host.log; grep -q '^ready' /tmp/host.log || { echo '::error::the test computer did not start'; exit 1; }
id=$(xcrun simctl list devices available -j | jq -r '[.devices | to_entries[] | select(.key | contains(".iOS-")) | .value[] | select(.name | startswith("iPad"))][-1].udid')
xcrun simctl bootstatus "$id" -b > /dev/null; open -a Simulator
bundle=$(jq -r .expo.ios.bundleIdentifier apps/mobile/app.json)
xcrun simctl install "$id" "$RUNNER_TEMP/built/Build/Products/Release-iphonesimulator/FlowieAI.app"
shot() { xcrun simctl io "$id" screenshot "/tmp/shots/$1.png" > /dev/null 2>&1; }
front() { osascript -e 'tell application "Simulator" to activate' -e 'delay 1'; }
keys() { front; osascript -e "tell application \"System Events\"
$1
end tell"; sleep "${2:-1.5}"; }
raw() { echo "== $1"; [ -f /tmp/raw.log ] && cat /tmp/raw.log; rm -f /tmp/raw.log; }
call() { curl -s -g -G http://127.0.0.1:47139/call --data-urlencode "a=$1"; echo; }
keylog() { xcrun simctl spawn "$id" log show --last 25m --predicate 'process == "FlowieAI" AND eventMessage CONTAINS "TMPKEY"' --style compact 2>/dev/null | sed 's/^.*TMPKEY/TMPKEY/' | head -n 400; }
front; osascript -e 'tell application "System Events" to tell process "Simulator" to click menu item "Rotate Left" of menu "Device" of menu bar 1'; sleep 3
xcrun simctl launch "$id" "$bundle"; for i in $(seq 60); do curl -s http://127.0.0.1:47139/audit | grep -q '"Flowie AI phone","event":"connected"' && break; sleep 3; done; sleep 20; shot 01-home
term=$(curl -s http://127.0.0.1:47139/term); echo "terminal $term"
curl -s http://127.0.0.1:47139/audit | tail -n 3
call "[\"pty.write\",\"$term\",\"node $PWD/apps/mobile/raw.mjs\\r\"]"; sleep 4
# The Simulator joins its keyboard at the first key, and the app is told a moment later, so that key is one that writes nothing.
keys 'key code 56' 5; shot 01b-joined
# From the chat to the terminal and back: the letters typed at once go along. Ctrl, since the Simulator keeps the Command keys for itself.
keys 'keystroke "2" using control down
keystroke "echo"' 3; shot 02-terminal
if [ ! -s /tmp/raw.log ]; then
  echo "== nothing the first time, once more"; keys 'keystroke "2" using control down' 3; keys 'keystroke "echo"' 3; shot 02b-again
fi
[ -s /tmp/raw.log ] || { echo "::error::no key reached the terminal"; keylog; exit 1; }
raw "ctrl+2 then echo at once"
keys 'keystroke "git log --oneline \"x\" it'"'"'s"
key code 36' 3; raw 'git log --oneline "x" it'"'"'s, Enter'
keys 'key code 126
key code 123
key code 48
key code 53
key code 115
key code 119
key code 116
key code 121
key code 117
key code 48 using shift down
key code 36 using shift down'; raw "up left tab esc home end pgup pgdn delete shift+tab shift+enter"
keys 'keystroke "a" using control down
keystroke "c" using control down
keystroke "k" using control down
keystroke "[" using control down
keystroke " " using control down
key code 27 using {control down, shift down}
key code 123 using control down
key code 123 using option down
key code 51 using option down
keystroke "b" using option down
keystroke "f" using {option down, shift down}'; raw "ctrl a c k [ space _ left, alt left backspace b F"
keys 'keystroke "abc"
key code 51
key code 51
keystroke "d"
key code 36'; raw "abc, two backspaces, d, enter"
keys 'keystroke "ls -la"
key code 36
keystroke "pwd"
key code 123
keystroke "x"
key code 36' 3; raw "burst ls -la enter pwd left x enter"
keys 'key down (126)
delay 2
key up (126)'; raw "up held for 2 s"
keys 'key down (51)
delay 2
key up (51)'; raw "backspace held for 2 s"
# A sheet over the terminal: its letters go nowhere, and the caret comes back.
keys 'keystroke "/" using {control down, shift down}' 2; shot 03-keys-sheet
keys 'keystroke "lost"' 2; raw "letters under a sheet"
read -r x y w h < <(osascript -e 'tell application "System Events" to tell process "Simulator" to get {position, size} of window 1' | tr ',' ' '); echo "window $x $y $w $h"
cliclick c:$((x + w / 2)),$((y + h / 5)); sleep 3; shot 04-closed
keys 'keystroke "back"'; raw "after the sheet: back"
keys 'keystroke "1" using {control down, shift down}
keystroke "hello from the keys"' 3; raw "to the chat (nothing here)"; shot 05-chat
keys 'key code 36 using shift down
keystroke "second line"
key code 36
keystroke "next"' 4; shot 06-sent; raw "sent (nothing here)"
grep -a "hello from" -r /tmp/host.log | head -n 2
keys 'keystroke "k" using control down
keystroke "fix"' 3; shot 07-find
keys 'keystroke "2" using control down
keystroke "again"' 3; raw "back in the terminal: again"
# Without a keyboard, and with it again.
osascript -e 'tell application "System Events" to tell process "Simulator" to click menu item "Connect Hardware Keyboard" of menu 1 of menu item "Keyboard" of menu "I/O" of menu bar 1'; sleep 5; shot 08-no-keyboard
osascript -e 'tell application "System Events" to tell process "Simulator" to click menu item "Connect Hardware Keyboard" of menu 1 of menu item "Keyboard" of menu "I/O" of menu bar 1'; sleep 5; shot 09-keyboard
keys 'keystroke "here"'; raw "keyboard joined again: here"
xcrun simctl spawn "$id" launchctl list | grep "$bundle" || { echo "::error::closed by itself"; head -n 120 ~/Library/Logs/DiagnosticReports/FlowieAI*; }
keylog
curl -s -m 30 http://127.0.0.1:47139/end; exit 0
