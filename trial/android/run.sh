#!/usr/bin/env bash
# Builds the trial with the SDK's own tools, opens it on the running emulator and asks its ports from outside the app.
# VI: Dựng bản thử bằng công cụ của SDK, mở trên máy ảo đang chạy và gọi vào các cổng của nó từ ngoài app.
set -euo pipefail
cd "$(dirname "$0")"
out=$(mktemp -d)
tools=$(ls -d "$ANDROID_HOME"/build-tools/*/ | sort -V | tail -1)
platform=$(ls -d "$ANDROID_HOME"/platforms/android-*/ | sort -V | grep -E 'android-3[0-9]/$' | tail -1)android.jar
maven=https://repo1.maven.org/maven2
curl -sfL "$maven/com/squareup/okhttp3/okhttp/4.12.0/okhttp-4.12.0.jar" -o "$out/okhttp.jar"
curl -sfL "$maven/com/squareup/okio/okio-jvm/3.6.0/okio-jvm-3.6.0.jar" -o "$out/okio.jar"
curl -sfL "$maven/org/jetbrains/kotlin/kotlin-stdlib/1.9.10/kotlin-stdlib-1.9.10.jar" -o "$out/kotlin.jar"
jars="$out/okhttp.jar:$out/okio.jar:$out/kotlin.jar"
mkdir "$out/classes"
javac -nowarn -source 17 -target 17 -cp "$platform:$jars" -d "$out/classes" Trial.java
"$tools/aapt2" link -o "$out/raw.apk" --manifest AndroidManifest.xml -I "$platform" --min-sdk-version 24 --target-sdk-version 35
"$tools/d8" --lib "$platform" --min-api 24 --output "$out" $(find "$out/classes" -name '*.class') "$out"/*.jar
(cd "$out" && zip -qj raw.apk classes*.dex)
"$tools/zipalign" 4 "$out/raw.apk" "$out/aligned.apk"
keytool -genkeypair -keystore "$out/key" -storepass trial-only -alias a -keyalg RSA -dname CN=trial 2> /dev/null
"$tools/apksigner" sign --ks "$out/key" --ks-pass pass:trial-only --out "$out/trial.apk" "$out/aligned.apk"

results=$PWD/../results.jsonl
(cd .. && exec node server.mjs "$results") &
trap 'kill %1' EXIT
timeout 300 adb wait-for-device shell 'while [ -z "$(getprop sys.boot_completed)" ]; do sleep 1; done'
adb install -r "$out/trial.apk"
adb shell am start -n trial.page/.Trial
for _ in $(seq 75); do grep -q 'open for outsiders' "$results" 2> /dev/null && break; sleep 4; done
token=$(jq -r 'select(.app == "open for outsiders") | .value' "$results" | tail -1)
[ -n "$token" ] || { adb logcat -d | grep -iE 'trial|chromium|AndroidRuntime' | tail -80; exit 1; }
# `adb shell` is another user than the app, as another app on the phone is. VI: `adb shell` là người dùng khác với app, như một app khác trên điện thoại.
ask() {
   local got
   got=$(adb shell "(printf 'GET /data HTTP/1.1\r\nHost: $3\r\nUser-Agent: outsider $4\r\nConnection: close\r\n\r\n'; sleep 3) | nc -w 6 $2 3123" | head -1 | tr -d '\r' || true)
   jq -nc --arg name "$1" --arg got "${got:-nothing}" '{outsider: $name, answer: $got}' | tee -a "$results"
}
ask 'no token, IPv4' 127.0.0.1 localhost:3123 ''
ask 'no token, IPv6' ::1 localhost:3123 ''
ask 'token, another host' 127.0.0.1 example.com:3123 "$token"
ask 'token (must pass)' 127.0.0.1 localhost:3123 "$token"
