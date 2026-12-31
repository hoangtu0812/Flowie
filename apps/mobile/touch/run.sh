set -u
mkdir -p /tmp/shots; chmod 777 /tmp/shots
for try in 1 2 3; do
  (cd apps/desktop && node test/tmp-host.mjs > /tmp/host.log 2>&1; echo ended >> /tmp/host.log) &
  for i in $(seq 120); do grep -q '^ready\|^ended' /tmp/host.log && break; sleep 2; done
  grep -q '^ready' /tmp/host.log && break; echo "== try $try"; tail -n 40 /tmp/host.log
done
grep -q '^ready' /tmp/host.log || { echo '::error::the test computer did not start'; exit 1; }
defaults write com.apple.iphonesimulator ConnectHardwareKeyboard -bool false
(cd apps/mobile/touch && xcodegen generate > /dev/null)
(cd apps/mobile/touch && xcodebuild build-for-testing -quiet -project Touch.xcodeproj -scheme Touch -destination 'generic/platform=iOS Simulator' -derivedDataPath /tmp/touch 2>&1 | grep 'error:') && { echo '::error::the test does not build'; exit 1; }
bundle=$(jq -r .expo.ios.bundleIdentifier apps/mobile/app.json)
idof() { xcrun simctl list devices available -j | jq -r --arg kind "$1" '[.devices | to_entries[] | select(.key | contains(".iOS-")) | .value[] | select(.name | startswith($kind))][-1].udid'; }
touchid() { for kind in pearl fingerTouch; do xcrun simctl spawn "$(cat /tmp/id)" notifyutil -p com.apple.BiometricKit_Sim.$kind.$1; done; }
(while sleep 1; do for what in match fail; do [ -f /tmp/shots/$what-now ] && { rm /tmp/shots/$what-now; touchid $([ $what = match ] && echo match || echo nomatch); }; done; done) &
watch=$!
bad=0
for code in after; do
  echo "::group::build $code"
  if [ -s apps/mobile/touch/app-run ]; then # Built by an earlier run: only the test changed.
    gh run download "$(cat apps/mobile/touch/app-run)" -n "app-$1" -D /tmp/had; mkdir -p "$RUNNER_TEMP/built/Build/Products/Release-iphonesimulator"
    ditto -x -k /tmp/had/$code.zip "$RUNNER_TEMP/built/Build/Products/Release-iphonesimulator"
  else
  cp apps/mobile/touch/$code/src/* apps/mobile/src/; cp apps/mobile/touch/$code/FlowieKeysModule.swift apps/mobile/modules/flowie-keys/ios/
  (cd apps/mobile && xcodebuild build -quiet -workspace ios/FlowieAI.xcworkspace -scheme FlowieAI -configuration Release -destination 'generic/platform=iOS Simulator' -derivedDataPath "$RUNNER_TEMP/built" ARCHS=arm64 2>&1 | grep -E "error|FAILED" | head -n 20)
  fi
  echo "::endgroup::"
  mkdir -p /tmp/app; ditto -c -k --keepParent "$RUNNER_TEMP/built/Build/Products/Release-iphonesimulator/FlowieAI.app" /tmp/app/$code.zip
  for device in $1; do
    id=$(idof "$device"); echo "$id" > /tmp/id; xcrun simctl list devices | grep "$id"
    xcrun simctl bootstatus "$id" -b > /dev/null
    xcrun simctl spawn "$id" notifyutil -s com.apple.BiometricKit.enrollmentChanged 1; xcrun simctl spawn "$id" notifyutil -p com.apple.BiometricKit.enrollmentChanged
    xcrun simctl uninstall "$id" "$bundle"; xcrun simctl install "$id" "$RUNNER_TEMP/built/Build/Products/Release-iphonesimulator/FlowieAI.app"
    echo "== $code $device $(date +%T)"
    xcrun simctl io "$id" recordVideo --codec=h264 --force /tmp/shots/video.mp4 > /dev/null 2>&1 & film=$!
    xcodebuild test -project apps/mobile/touch/Touch.xcodeproj -scheme Touch -destination "id=$id" -derivedDataPath /tmp/touch > /tmp/test.log 2>&1 & test=$!
    for i in $(seq 1200); do kill -0 $test 2>/dev/null || break; sleep 1; done; kill $test 2>/dev/null
    kill -INT $film; for i in $(seq 10); do kill -0 $film 2>/dev/null || break; sleep 1; done; kill $film 2>/dev/null
    grep -E "TOUCH|error:|Test Case|Unable|not received" /tmp/test.log | cut -c1-300 | tail -n 120
    xcrun simctl spawn "$id" log show --last 25m --predicate 'process == "FlowieAI" AND (eventMessage CONTAINS "Attempt to present" OR eventMessage CONTAINS "Picking operation")' --style compact 2>/dev/null | cut -c1-400 | tail -n 20
    xcrun simctl spawn "$id" launchctl list | grep "$bundle" || head -n 60 ~/Library/Logs/DiagnosticReports/FlowieAI* 2>/dev/null
    if ! grep -q "TOUCH done" /tmp/test.log || grep -qE "STOP|HANGS|error:" /tmp/test.log; then bad=1; fi
    mkdir -p "/tmp/out/$code-$device"; mv /tmp/shots/* "/tmp/out/$code-$device/"; xcrun simctl shutdown "$id"
  done
done
kill $watch; curl -s -m 30 http://127.0.0.1:47139/end
[ $bad = 0 ] || echo "::error::a test did not run to its end, or found something wrong"; exit $bad
