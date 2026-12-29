set -u
defaults write com.apple.iphonesimulator ConnectHardwareKeyboard -bool true
id=$(xcrun simctl list devices available -j | jq -r '[.devices | to_entries[] | select(.key | contains(".iOS-")) | .value[] | select(.name | startswith("iPad"))][-1].udid')
runtime=$(xcrun simctl list runtimes -j | jq -r '[.runtimes[] | select(.isAvailable and (.identifier | contains("iOS")))][-1].runtimeRoot')
plutil -p "$runtime/System/Library/TextInput/TextInput_vi.bundle/InputMode_vi.plist"
plutil -p "$runtime/System/Library/TextInput/TextInput_vi.bundle/Keyboard-vi_VN-Telex.plist" | head -n 30
xcrun simctl bootstatus "$id" -b > /dev/null
open -a Simulator
xcodebuild build-for-testing -quiet -project Probe.xcodeproj -scheme Probe -destination "id=$id" -derivedDataPath built > /dev/null 2>&1 || exit 1
app=built/Build/Products/Debug-iphonesimulator/Probe.app
show() { echo "::group::$1"; cat "$(xcrun simctl get_app_container "$id" app.flowie.probe data)/Documents/log.txt"; echo; echo "::endgroup::"; }
xcrun simctl install "$id" "$app"
launch() { xcrun simctl terminate "$id" app.flowie.probe 2> /dev/null; rm -f "$(xcrun simctl get_app_container "$id" app.flowie.probe data)/Documents/log.txt"; xcrun simctl launch "$id" app.flowie.probe "mode=$1" "box=$2" > /dev/null; sleep 4; }
keys() { osascript -e 'tell application "Simulator" to activate' -e 'delay 1' -e "tell application \"System Events\"
$1
end tell"; }
osascript -e 'tell application "Simulator" to activate' -e 'delay 2' -e 'tell application "System Events" to tell process "Simulator" to get name of every menu item of menu "I/O" of menu bar 1'
osascript -e 'tell application "System Events" to tell process "Simulator" to get name of every menu item of menu 1 of menu item "Keyboard" of menu "I/O" of menu bar 1'
osascript -e 'tell application "System Events" to tell process "Simulator" to get name of every menu item of menu 1 of menu item "Input" of menu "I/O" of menu bar 1'
osascript -e 'tell application "System Events" to tell process "Simulator" to click menu item "Send Keyboard Shortcuts to Device" of menu 1 of menu item "Input" of menu "I/O" of menu bar 1'
plain='delay 0.3
key code 126
key code 123
key code 48
key code 53
key code 115
key code 119
key code 116
key code 117
key code 51
delay 0.3
key code 48 using shift down
key code 36 using shift down
key code 123 using control down
key code 123 using option down
key code 51 using option down
delay 0.3
keystroke "a" using control down
keystroke "c" using control down
keystroke "k" using control down
keystroke "[" using control down
keystroke "/" using control down
keystroke " " using control down
keystroke "c" using {control down, shift down}
keystroke "-" using {control down, shift down}
delay 0.3
keystroke "b" using option down
keystroke "f" using {option down, shift down}'
cmd='keystroke "b" using command down
delay 0.3
keystroke "k" using command down
delay 0.3
keystroke "j" using command down
delay 0.3
keystroke "1" using command down
delay 0.3
keystroke "/" using command down
delay 0.3
keystroke "a" using command down
delay 0.3
keystroke "c" using command down
delay 0.3
keystroke "v" using command down
delay 0.3
key code 36 using command down
delay 0.3
keystroke "k" using {command down, shift down}'
for mode in watch take commands; do for box in field text none; do
  [ $mode = commands ] && [ $box = text ] && continue
  launch $mode $box
  keys "keystroke \"abc\"
$plain
$cmd"
  sleep 2; show "$mode $box"
done; done
launch watch field
keys 'keystroke "abcdefghijkl"
delay 1
repeat 15 times
key down 126
delay 0.05
end repeat
key up 126
delay 1
key down "z"
delay 3
key up "z"'
sleep 2; show "hold"
xcrun simctl io "$id" screenshot shot.png
for hw in 'Vietnamese Telex' 'Telex' 'Vietnamese-Telex' 'VietnameseTelex' 'US'; do
  xcrun simctl spawn "$id" defaults write -g AppleKeyboards -array "vi_VN@sw=Vietnamese-Telex;hw=$hw" "vi_VN-Telex@sw=QWERTY;hw=$hw"
  xcrun simctl shutdown "$id"; xcrun simctl bootstatus "$id" -b > /dev/null; sleep 4
  launch watch field
  keys 'keystroke "tieengs vieetj "'
  sleep 2; echo "== $hw"; show "$hw" | grep "field=" | tail -n 4
done
xcrun simctl spawn "$id" defaults read -g AppleKeyboards
exit 0
