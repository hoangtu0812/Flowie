#!/usr/bin/env bash
# Builds the measuring app with the SDK's own tools into $1, signed with a debug key made for this run, and prints what it may do.
# VI: Dựng app đo bằng công cụ của SDK vào $1, ký bằng khoá debug tạo riêng cho lượt này, và in ra các quyền của nó.
set -euo pipefail
cd "$(dirname "$0")"
out=$(mktemp -d)
tools=$(ls -d "$ANDROID_HOME"/build-tools/*/ | sort -V | tail -1)
platform=$(ls -d "$ANDROID_HOME"/platforms/android-*/ | sort -V | grep -E 'android-3[0-9]/$' | tail -1)android.jar
mkdir "$out/classes"
javac -encoding UTF-8 -nowarn -source 17 -target 17 -cp "$platform" -d "$out/classes" Measure.java
"$tools/aapt2" link -o "$out/raw.apk" --manifest AndroidManifest.xml -I "$platform" --min-sdk-version 26 --target-sdk-version 35 --version-code 1 --version-name 1.0
"$tools/d8" --lib "$platform" --min-api 26 --output "$out" $(find "$out/classes" -name '*.class')
(cd "$out" && zip -qj raw.apk classes.dex)
"$tools/zipalign" 4 "$out/raw.apk" "$out/aligned.apk"
keytool -genkeypair -keystore "$out/key" -storepass android -alias androiddebugkey -keyalg RSA -validity 60 -dname 'CN=Android Debug,O=Android,C=US' 2> /dev/null
mkdir -p "$1"
"$tools/apksigner" sign --ks "$out/key" --ks-pass pass:android --out "$1/flowie-do-thu.apk" "$out/aligned.apk"
"$tools/aapt2" dump badging "$1/flowie-do-thu.apk" | grep -E "^package|targetSdk|permission|application-label:"
[ "$("$tools/aapt2" dump permissions "$1/flowie-do-thu.apk" | grep -c 'uses-permission')" = 1 ]
