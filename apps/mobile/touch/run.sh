set -u
mkdir -p /tmp/shots; chmod 777 /tmp/shots
for try in 1 2 3; do
  (cd apps/desktop && node test/tmp-host.mjs > /tmp/host.log 2>&1; echo ended >> /tmp/host.log) &
  for i in $(seq 120); do grep -q '^ready\|^ended' /tmp/host.log && break; sleep 2; done
  grep -q '^ready' /tmp/host.log && break; echo "== try $try"; tail -n 40 /tmp/host.log
done
grep -q '^ready' /tmp/host.log || { echo '::error::the test computer did not start'; exit 1; }
defaults write com.apple.iphonesimulator ConnectHardwareKeyboard -bool true
(cd apps/mobile/touch && xcodegen generate > /dev/null)
id=$(xcrun simctl list devices available -j | jq -r --arg kind "$1" '[.devices | to_entries[] | select(.key | contains(".iOS-")) | .value[] | select(.name | startswith($kind))][-1].udid')
xcrun simctl list devices | grep "$id"
xcrun simctl bootstatus "$id" -b > /dev/null
bundle=$(jq -r .expo.ios.bundleIdentifier apps/mobile/app.json)
xcrun simctl install "$id" "$RUNNER_TEMP/built/Build/Products/Release-iphonesimulator/FlowieAI.app"
(while sleep 1; do [ -f /tmp/shots/ask-now ] && { rm /tmp/shots/ask-now; xcrun simctl openurl "$id" flowie://needs; }; done) &
watch=$!
xcodebuild test -project apps/mobile/touch/Touch.xcodeproj -scheme Touch -destination "id=$id" -derivedDataPath /tmp/touch 2>&1 | grep -E "TOUCH|error|Test Case|Unable" | cut -c1-300
kill $watch
xcrun simctl spawn "$id" log show --last 20m --predicate 'process == "FlowieAI" AND (eventMessage CONTAINS "Attempt to present" OR eventMessage CONTAINS "Picking operation")' --style compact 2>/dev/null | cut -c1-400 | tail -n 30
cat /tmp/shots/result.txt
xcrun simctl spawn "$id" launchctl list | grep "$bundle" || { echo "closed by itself?"; head -n 80 ~/Library/Logs/DiagnosticReports/FlowieAI* 2>/dev/null; }
curl -s -m 30 http://127.0.0.1:47139/end; exit 0
