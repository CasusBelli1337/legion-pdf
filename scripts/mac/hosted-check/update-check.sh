#!/bin/bash
# Proves on a real Mac that an installed Legion PDF updates itself: A is installed, finds B on a feed
# served from this Mac, downloads it, and "Restart and install" leaves B running in A's place. Then a
# damaged zip, and one signed by no one, are refused and B stays. Both builds are TEST builds of one
# commit, signed with the same Developer ID and pointed at this feed (build-mac.sh --test-feed).
# Usage: update-check.sh ZIP_A FEED_FOLDER OUT VERSION_A VERSION_B   (FEED_FOLDER: B and latest-mac.yml)
set -u
ZIP_A=$1 FEED=$2 OUT=$3 A=$4 B=$5
HERE=$(cd "$(dirname "$0")" && pwd)
PORT=9451
mkdir -p "$OUT"
OUT=$(cd "$OUT" && pwd)
. "$HERE/lib.sh"
APP="/Applications/Legion PDF.app"
LOG="$HOME/Library/Application Support/Legion PDF/logs/updates.log"
installed() { defaults read "$APP/Contents/Info" CFBundleShortVersionString; }
is_installed() { [ "$(installed)" = "$1" ]; }
becomes() { local left=120; until is_installed "$1" && running; do [ $left -le 0 ] && return 1; sleep 1; left=$((left - 1)); done; }
start_app() { "$APP/Contents/MacOS/Legion PDF" --remote-debugging-port=$PORT >>"$OUT/run.log" 2>&1 & sleep 12; }
state='window.librarius.update.getState().then((s) => s.status)'
machine
rm -rf "$APP"; ditto -x -k "$ZIP_A" /Applications
check "A ($A) is installed" is_installed "$A"
(cd "$FEED" && exec python3 -m http.server 8765 --bind 127.0.0.1) >"$OUT/feed.log" 2>&1 &
SERVER=$!
trap 'kill $SERVER 2>/dev/null' EXIT

start_app
check "it finds B" answers 'window.librarius.update.check()' '"available"'
check "it downloads B" answers "window.librarius.update.download().then(() => $state)" '"ready"'
answers 'window.librarius.update.install().then((r) => r.outcome)' restarting
check "it closes, becomes B ($B) and opens again by itself" becomes "$B"
sleep 5; picture updated
check "B's signature is whole" codesign --verify --deep --strict "$APP"
check "nothing crashed" no_crash
quit_app

# The refusals, offered to B as a version above it.
offer() { # offer NAME ZIP: latest-mac.yml describes the bad zip truthfully, so only its content can stop it
  cp "$2" "$FEED/$1.zip"
  local sha size
  sha=$(openssl dgst -sha512 -binary "$FEED/$1.zip" | base64 | tr -d '\n'); size=$(stat -f %z "$FEED/$1.zip")
  printf 'version: 99.0.0\nfiles:\n  - url: %s.zip\n    sha512: %s\n    size: %s\npath: %s.zip\nsha512: %s\n' "$1" "$sha" "$size" "$1" "$sha" >"$FEED/latest-mac.yml"
}
refuses() {
  start_app
  answers 'window.librarius.update.check()' available
  answers "window.librarius.update.download().then(() => $state)" .
  answers 'window.librarius.update.install().then((r) => r.outcome)' .
  sleep 25
  check "$1: the app says so and stays open" answers "$state" '"error"'
  check "$1: B is still the one installed" is_installed "$B"
  quit_app
}
STAGE=$(mktemp -d); ditto "$APP" "$STAGE/Legion PDF.app"
codesign --force --deep --sign - "$STAGE/Legion PDF.app" >>"$OUT/checks.log" 2>&1
ditto -c -k --keepParent "$STAGE/Legion PDF.app" "$STAGE/nobody.zip"
offer nobody "$STAGE/nobody.zip"; refuses "a copy signed by no one"
offer damaged "$STAGE/nobody.zip"; printf 'x' >>"$FEED/damaged.zip"; refuses "a download that does not match its hash"
cp "$LOG" "$OUT/" 2>/dev/null
finish
