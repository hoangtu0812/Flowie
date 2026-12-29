set -u
defaults write com.apple.iphonesimulator ConnectHardwareKeyboard -bool true
id=$(xcrun simctl list devices available -j | jq -r '[.devices | to_entries[] | select(.key | contains(".iOS-")) | .value[] | select(.name | startswith("iPad"))][-1].udid')
xcrun simctl list devices | grep "$id"
xcrun simctl bootstatus "$id" -b > /dev/null
open -a Simulator
xcodebuild build-for-testing -quiet -project Probe.xcodeproj -scheme Probe -destination "id=$id" -derivedDataPath built || exit 1
app=built/Build/Products/Debug-iphonesimulator/Probe.app
show() { echo "::group::$1"; cat "$(xcrun simctl get_app_container "$id" app.flowie.probe data)/Documents/log.txt"; echo; echo "::endgroup::"; }
xcrun simctl install "$id" "$app"
launch() { xcrun simctl terminate "$id" app.flowie.probe 2> /dev/null; rm -f "$(xcrun simctl get_app_container "$id" app.flowie.probe data)/Documents/log.txt"; xcrun simctl launch "$id" app.flowie.probe "mode=$1" > /dev/null; sleep 5; }
launch self; show self
keys() { osascript -e 'tell application "Simulator" to activate' -e 'delay 1' -e "tell application \"System Events\"
$1
end tell"; }
launch typeplain
keys 'keystroke "git log --oneline \"x\" it'"'"'s"
key code 36
key down 126
delay 2
key up 126
key down "z"
delay 2
key up "z"
key down 51
delay 2
key up 51'
sleep 3; show hold
launch typebusy
keys 'keystroke "xabc"
key code 36
keystroke "def"
key code 123
keystroke "g"
key code 36'
sleep 5; show busy
xcrun simctl io "$id" screenshot shot.png; 
runtime=$(xcrun simctl list runtimes -j | jq -r '[.runtimes[] | select(.isAvailable and (.identifier | contains("iOS")))][-1].runtimeRoot')
find "$runtime/System/Library" -maxdepth 4 \( -iname '*vietnam*' -o -iname '*_vi*' -o -iname '*telex*' \) 2> /dev/null | head -n 20
for input in 'vi_VN-Telex@sw=QWERTY-Vietnamese;hw=Automatic' 'vi_VN@sw=QWERTY-Vietnamese-Telex;hw=Automatic' 'vi_VN@sw=QWERTY-Vietnamese;hw=Vietnamese Telex' 'vi_VN@sw=QWERTY-Vietnamese;hw=Automatic'; do
  xcrun simctl spawn "$id" defaults write -g AppleKeyboards -array "$input"
  xcrun simctl shutdown "$id"; xcrun simctl bootstatus "$id" -b > /dev/null; sleep 5
  launch typeplain
  keys 'keystroke "tieengs vieetj dduwowcj "'
  sleep 3; show "$input"
done
xcrun simctl spawn "$id" defaults write -g AppleKeyboards -array 'en_US@sw=QWERTY;hw=Automatic'
for test in Watch Take Commands; do
  rm -f "$(xcrun simctl get_app_container "$id" app.flowie.probe data)/Documents/log.txt"
  xcodebuild test-without-building -quiet -project Probe.xcodeproj -scheme Probe -destination "id=$id" -derivedDataPath built -only-testing:"ProbeUI/ProbeUI/test$test" 2>&1 | tail -n 15
  show "$test"
done
exit 0
