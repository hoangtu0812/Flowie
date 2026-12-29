set -u
defaults write com.apple.iphonesimulator ConnectHardwareKeyboard -bool true
id=$(xcrun simctl list devices available -j | jq -r '[.devices | to_entries[] | select(.key | contains(".iOS-")) | .value[] | select(.name | startswith("iPad"))][-1].udid')
runtime=$(xcrun simctl list runtimes -j | jq -r '[.runtimes[] | select(.isAvailable and (.identifier | contains("iOS")))][-1].runtimeRoot')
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
menu() { osascript -e 'tell application "Simulator" to activate' -e 'delay 1' -e "tell application \"System Events\" to tell process \"Simulator\" to click menu item \"$1\" of menu 1 of menu item \"Keyboard\" of menu \"I/O\" of menu bar 1"; }
launch late field
keys 'keystroke "git log --oneline \"x\""'
sleep 2; show late | grep -v 'began\|ended' | tail -n 5
launch watch field
menu "Connect Hardware Keyboard"; sleep 3; menu "Connect Hardware Keyboard"; sleep 3
show connect | grep -v 'began\|ended'
defaults write com.apple.iphonesimulator EnableKeyboardSync -bool false
menu "Use the Same Keyboard Language as macOS"
osascript -e 'tell application "System Events" to tell process "Simulator" to get value of attribute "AXMenuItemMarkChar" of every menu item of menu 1 of menu item "Keyboard" of menu "I/O" of menu bar 1'
xcrun simctl spawn "$id" defaults write -g AppleKeyboards -array "vi_VN-Telex@sw=QWERTY;hw=Automatic"
xcrun simctl shutdown "$id"; xcrun simctl bootstatus "$id" -b > /dev/null; sleep 4
for mode in watch auto; do for box in field text; do
  launch $mode $box
  keys 'keystroke "tieengs vieetj "'
  sleep 2; echo "== $mode $box"; show x | grep -v 'began\|ended' | tail -n 9
done; done
xcrun simctl io "$id" screenshot shot.png
exit 0
