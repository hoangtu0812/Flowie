#!/usr/bin/env bash
# Uses the built app on the emulator as a person would: types the address and the code, presses the button, reads the screen.
# VI: Dùng app đã dựng trên máy ảo như một người: gõ địa chỉ và mã, bấm nút, đọc màn hình.
set -euo pipefail
cd "$(dirname "$0")"
out=$1
node may-tinh.mjs > "$out/may-tinh.log" & computer=$!
trap 'kill $computer 2> /dev/null || true' EXIT
timeout 300 adb wait-for-device shell 'while [ -z "$(getprop sys.boot_completed)" ]; do sleep 1; done'
adb install -r "$out/flowie-do-thu.apk"
code=$(grep -oE '[A-Z2-9]{4}(-[A-Z2-9]{4}){3}' "$out/may-tinh.log")
adb shell am start -W -n trial.flowie.dothu/.Measure
screen() { adb shell uiautomator dump /sdcard/s.xml > /dev/null 2>&1 && adb exec-out cat /sdcard/s.xml || true; }
press() {
   local at
   for _ in $(seq 20); do
      at=$(screen | tr '>' '\n' | grep -m1 "$1" | grep -oE '\[[0-9]+,[0-9]+\]\[[0-9]+,[0-9]+\]' | tr -c '0-9\n' ' ' || true)
      [ -n "$at" ] && { set -- $at; adb shell input tap $((($1 + $3) / 2)) $((($2 + $4) / 2)); return; }
      sleep 2
   done
   echo "not on the screen: $1"; screen; return 1
}
press 'text="Địa chỉ'
adb shell input text 10.0.2.2
press 'text="Mã trên'
adb shell input text "$code"
adb shell input keyevent 111
press 'text="Đo"'
for _ in $(seq 40); do
   seen=$(screen)
   grep -qE 'XONG|CHƯA ĐO' <<< "$seen" && break
   sleep 4
done
adb exec-out screencap -p > "$out/screen-$2.png"
grep -oE 'text="[^"]*WebView [^"]*"' <<< "$seen" | sed 's/&#10;/\n/g' | tee "$out/screen-$2.txt"
cat "$out/may-tinh.log" | grep -v 'Mã'
grep -q XONG "$out/screen-$2.txt"
! grep -q 'KHÔNG ĐÚNG' "$out/screen-$2.txt"
