set -u
mkdir -p /tmp/shots /tmp/out
for try in 1 2 3; do
  (cd apps/desktop && node test/tmp-host.mjs > /tmp/host.log 2>&1; echo ended >> /tmp/host.log) &
  for i in $(seq 120); do grep -q '^ready\|^ended' /tmp/host.log && break; sleep 2; done
  grep -q '^ready' /tmp/host.log && break; echo "== try $try"; tail -n 40 /tmp/host.log
done
grep -q '^ready' /tmp/host.log || { echo '::error::the test computer did not start'; exit 1; }
cp apps/mobile/touch/after/* apps/mobile/src/
(cd apps/mobile && xcodebuild build -quiet -workspace ios/FlowieAI.xcworkspace -scheme FlowieAI -configuration Release -destination 'generic/platform=iOS Simulator' -derivedDataPath "$RUNNER_TEMP/built" ARCHS=arm64 2>&1 | grep -E "error|FAILED" | head -n 20)
defaults write com.apple.iphonesimulator ConnectHardwareKeyboard -bool true
id=$(xcrun simctl list devices available -j | jq -r '[.devices | to_entries[] | select(.key | contains(".iOS-")) | .value[] | select(.name | startswith("iPad"))][-1].udid')
xcrun simctl bootstatus "$id" -b > /dev/null; open -a Simulator
bundle=$(jq -r .expo.ios.bundleIdentifier apps/mobile/app.json)
xcrun simctl install "$id" "$RUNNER_TEMP/built/Build/Products/Release-iphonesimulator/FlowieAI.app"
shot() { xcrun simctl io "$id" screenshot "/tmp/out/$1.png" > /dev/null 2>&1; }
front() { osascript -e 'tell application "Simulator" to activate' -e 'delay 1'; }
keys() { front; osascript -e "tell application \"System Events\"
$1
end tell"; sleep "${2:-2}"; }
call() { curl -s -g -G http://127.0.0.1:47139/call --data-urlencode "a=$1"; }
said() { tree=$(call '["mobile.overview"]' | jq -r '.[] | select(.id | endswith("/fix-login")) | .id'); chat=$(call '["mobile.overview"]' | jq -r '.[] | select(.id | endswith("/fix-login")) | [.tabs[] | select(.chatId)][0].chatId')
  echo "SAID after $1: $(call "$(jq -nc --arg c "$chat" --arg t "$tree" '["chat.open",$c,$t,"claude"]')" | jq -c '[.records[] | select(.kind == "user") | .text] + ["queued:"] + [.queued[]? | .text]')"; }
front; osascript -e 'tell application "System Events" to tell process "Simulator" to click menu item "Rotate Left" of menu "Device" of menu bar 1'; sleep 3
xcrun simctl launch "$id" "$bundle"; for i in $(seq 60); do curl -s http://127.0.0.1:47139/audit | grep -q '"Flowie AI phone","event":"connected"' && break; sleep 3; done; sleep 20; shot 01-home
keys 'key code 56' 5
keys 'key code 18 using {control down, shift down}' 3; shot 02-chat; said start
keys 'keystroke "one line"' 2; shot 03-typed; keys 'key code 36' 5; shot 04-enter; said "Enter"
keys 'keystroke "first"
key code 36 using shift down
keystroke "second"' 3; shot 05-shift-enter; said "Shift+Enter"
keys 'key code 36' 5; shot 06-enter; said "Enter"
keys 'keystroke "fast one"
key code 36
keystroke "fast two"
key code 36' 5; shot 07-fast; said "two at once"
keys 'keystroke "write a file"
key code 36' 8; shot 08-card
curl -s -m 30 http://127.0.0.1:47139/end; exit 0
