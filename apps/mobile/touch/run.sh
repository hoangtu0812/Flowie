set -u
bundle=$(jq -r .expo.ios.bundleIdentifier apps/mobile/app.json); bad=0
defaults write com.apple.iphonesimulator ConnectHardwareKeyboard -bool false
idof() { xcrun simctl list devices available -j | jq -r --arg kind "$1" '[.devices | to_entries[] | select(.key | contains(".iOS-")) | .value[] | select(.name | startswith($kind))][-1].udid'; }
for device in iPad iPhone; do
  rm -rf /tmp/shots; mkdir -p /tmp/shots /tmp/out; chmod 777 /tmp/shots
  # Each device has a computer of its own, as the steps change what is on it.
  for try in 1 2; do
    (cd apps/desktop && node test/tmp-host.mjs > /tmp/host.log 2>&1; echo ended >> /tmp/host.log) &
    for i in $(seq 200); do grep -q '^ready\|^ended' /tmp/host.log && break; sleep 2; done
    grep -q '^ready' /tmp/host.log && break; echo "== try $try"; tail -n 40 /tmp/host.log; curl -s -m 30 http://127.0.0.1:47139/end
  done
  grep -q '^ready' /tmp/host.log || { echo "::error::the test computer did not start"; exit 1; }
  id=$(idof "$device"); xcrun simctl list devices | grep "$id"
  xcrun simctl bootstatus "$id" -b > /dev/null
  xcrun simctl install "$id" /tmp/ready/FlowieAI.app
  xcodebuild test -project apps/mobile/touch/Touch.xcodeproj -scheme Touch -destination "id=$id" -derivedDataPath /tmp/touch > /tmp/test.log 2>&1 & test=$!
  for i in $(seq 1700); do kill -0 $test 2>/dev/null || break; sleep 1; done; kill $test 2>/dev/null
  echo "== $device"; grep -E "TOUCH|TREE|error:|Test Case.*(passed|failed)" /tmp/test.log | cut -c1-300
  grep -E "^(ENDED|desk|tree|open|refused|name)" /tmp/host.log
  xcrun simctl spawn "$id" launchctl list | grep "$bundle" || head -n 60 ~/Library/Logs/DiagnosticReports/FlowieAI* 2>/dev/null
  cat /tmp/shots/host.txt 2>/dev/null
  grep -q "TOUCH all done" /tmp/test.log || bad=1
  cp /tmp/host.log /tmp/shots/host.log; mv /tmp/shots "/tmp/out/$device"; xcrun simctl shutdown "$id"
  curl -s -m 60 http://127.0.0.1:47139/end; sleep 3
done
[ $bad = 0 ] || echo "::error::a test did not run to its end"; exit $bad
