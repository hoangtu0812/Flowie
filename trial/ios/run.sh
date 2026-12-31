#!/usr/bin/env bash
# Builds the trial for the simulator without a project, opens it on the oldest and the newest iOS here, and asks its ports from
# this Mac, whose loopback the simulator shares. VI: Dựng bản thử cho máy ảo không cần project, mở trên iOS cũ nhất và mới nhất
# VI: đang có, rồi gọi vào các cổng của nó từ máy Mac này, nơi máy ảo dùng chung loopback.
set -euo pipefail
cd "$(dirname "$0")"
app=$(mktemp -d)/Trial.app
mkdir "$app"
cp Info.plist "$app"
xcrun -sdk iphonesimulator swiftc -swift-version 5 -O -target "$(uname -m)-apple-ios16.4-simulator" main.swift -o "$app/Trial"
codesign --force --sign - "$app"
[ "${1:-}" != build ] || exit 0

all=$(xcrun simctl list devices available -j | jq -r '
   [.devices | to_entries[] | select(.key | contains(".iOS-")) | . as $os | .value[] | select(.name | startswith("iPhone"))
      | { id: .udid, os: ($os.key | split("iOS-")[1] | split("-") | map(tonumber)) }]
   | group_by(.os) | [first[0], last[0]] | unique | .[].id')
for id in $all; do
   results=$PWD/../results-$id.jsonl
   (cd .. && exec node server.mjs "$results") &
   server=$!
   xcrun simctl bootstatus "$id" -b > /dev/null
   xcrun simctl install "$id" "$app"
   xcrun simctl launch "$id" trial.page
   for _ in $(seq 75); do grep -q 'open for outsiders' "$results" 2> /dev/null && break; sleep 4; done
   token=$(jq -r 'select(.app == "open for outsiders") | .value' "$results" | tail -1)
   [ -n "$token" ] || { cat ~/Library/Logs/DiagnosticReports/Trial* 2> /dev/null | head -80 || true; }
   ask() {
      local got
      got=$(curl -s -m 8 -o /dev/null -w '%{http_code} exit %{exitcode}' -A "outsider $4" -H "Host: $3" "http://$2:3123/data" || true)
      jq -nc --arg name "$1" --arg got "$got" '{outsider: $name, answer: $got}' | tee -a "$results"
   }
   ask 'no token, IPv4' 127.0.0.1 localhost:3123 ''
   ask 'no token, IPv6' '[::1]' localhost:3123 ''
   ask 'token, another host' 127.0.0.1 example.com:3123 "$token"
   ask 'token (must pass)' 127.0.0.1 localhost:3123 "$token"
   xcrun simctl shutdown "$id"
   kill "$server"
done
