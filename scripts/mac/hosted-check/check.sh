#!/bin/bash
# Checks a downloaded Legion PDF zip on a real Mac, with Apple's own tools and by using the app: the
# signature, the notarization, Gatekeeper's answer, text recognition, opening files the way Finder
# does, quitting, and no crash. Then makes the disk image a person downloads. Writes OUT/summary.txt,
# one PASS, FAIL or SKIP line per check. A test build is also asked, over its debugging port, what
# its page shows. Usage: check.sh ZIP OUT VERSION KIND TIER   (release|test, developer-id|adhoc)
set -u
ZIP=$1 OUT=$2 VERSION=$3 KIND=$4 TIER=$5
HERE=$(cd "$(dirname "$0")" && pwd)
PORT=9450
mkdir -p "$OUT"
OUT=$(cd "$OUT" && pwd)
. "$HERE/lib.sh"
APP="/Applications/Legion PDF.app"
BIN="$APP/Contents/MacOS/Legion PDF"
TESSERACT="$APP/Contents/Resources/tesseract-mac"
DATA="$HOME/Library/Application Support/Legion PDF"
FILES="$HOME/Documents/Ashford matter"
machine

# Unpacked the way Finder's double-click does it, into the place its owner would drag it.
WORK=$(mktemp -d)
check "the zip unpacks" ditto -x -k "$ZIP" "$WORK"
rm -rf "$APP"; mv "$WORK/Legion PDF.app" /Applications/
mkdir -p "$FILES"; cp "$HERE"/files/* "$FILES/"
# What a browser adds to a download; without it Gatekeeper is never asked.
xattr -w com.apple.quarantine "0083;$(printf %x "$(date +%s)");Safari;" "$APP"

# 1. Apple's own word on the file.
check "it runs on Apple Silicon and Intel" bash -c "lipo -archs '$BIN' | grep arm64 | grep -q x86_64"
check "the signature is valid (codesign --verify --deep --strict)" codesign --verify --deep --strict --verbose=2 "$APP"
codesign -dvvv --entitlements - "$APP" >"$OUT/signature.txt" 2>&1
plutil -p "$APP/Contents/Info.plist" >"$OUT/info-plist.txt" 2>&1
check "it is version $VERSION" bash -c "defaults read '$APP/Contents/Info' CFBundleShortVersionString | grep -qx '$VERSION'"
spctl -a -vv -t exec "$APP" >"$OUT/gatekeeper.txt" 2>&1
if [ "$TIER" = developer-id ]; then
  check "Gatekeeper accepts it as a notarized Developer ID app" holds "$OUT/gatekeeper.txt" 'source=Notarized Developer ID'
  check "Apple's ticket is stapled to it" xcrun stapler validate "$APP"
else
  say SKIP "Gatekeeper and notarization: this build is signed by no one ($(tr '\n' ' ' <"$OUT/gatekeeper.txt"))"
  xattr -dr com.apple.quarantine "$APP"
fi

# 2. Text recognition by itself, on this Mac's own processor (and under Rosetta where there is one).
ocr() { env TESSDATA_PREFIX="$TESSERACT/tessdata" OMP_THREAD_LIMIT=1 "$@" "$TESSERACT/bin/tesseract" "$FILES/scan.png" stdout -l eng --dpi 300 hocr; }
ocr >"$OUT/ocr.html" 2>"$OUT/ocr.err"
check "text recognition starts and reads the fictional page" holds "$OUT/ocr.html" 'Vanterpool'
if [ "$(uname -m)" = arm64 ] && arch -x86_64 /usr/bin/true 2>/dev/null; then
  ocr arch -x86_64 >"$OUT/ocr-intel.html" 2>>"$OUT/ocr.err"
  check "its Intel half does too" holds "$OUT/ocr-intel.html" 'Vanterpool'
fi

# 3. Opened like a double-click on a PDF; then a second file while it is running.
open -a "$APP" "$FILES/declaration.pdf"; sleep 20; picture opened
check "opened from Finder, it is running after 20 seconds" running
open -a "$APP" "$FILES/letter.docx"; sleep 12; picture second-file
check "a second file goes to the same copy" bash -c "[ \$(pgrep -f '/Contents/MacOS/Legion PDF\$' | wc -l) -eq 1 ]"
check "its updater is on" holds "$DATA/logs/updates.log" 'checks for updates on'
check "it quits when asked" quit_app
check "nothing crashed" no_crash

# 4. The page itself (a test build), or the refusal to be driven (a release).
"$BIN" --remote-debugging-port=$PORT "$FILES/declaration.pdf" >"$OUT/run.log" 2>&1 &
sleep 15; picture debugging-port
if [ "$KIND" = test ]; then
  open -a "$APP" "$FILES/declaration.pdf"; sleep 8
  check "the page knows it is on a Mac" answers 'window.librarius.platform' '"darwin"'
  check "tooltips name the Command key" answers '[...document.querySelectorAll("[data-tip]")].map((e) => e.dataset.tip).join("|")' '⌘S'
  check "the declaration is open and drawn" answers 'document.title + document.body.innerText + document.querySelectorAll("canvas").length' 'declaration\.pdf'
  check "Word files open through the built-in converter" answers 'window.librarius.convert.support().then((s) => s.extensions)' '\.docx'
  check "a key can be kept in the Keychain" answers 'window.librarius.ai.setKey("anthropic", "not-a-real-key-0000").then(() => window.librarius.ai.settings()).then(JSON.stringify)' 'true'
  answers 'window.librarius.ai.clearKey("anthropic").then(() => 1)' 1
  picture page
else
  check "a release will not open a debugging port" bash -c "! curl -s -m 3 http://127.0.0.1:$PORT/json/version"
fi
pkill -f "/Contents/MacOS/Legion PDF"; gone 15
check "still nothing crashed" no_crash
cp "$DATA/logs/updates.log" "$OUT/" 2>/dev/null

# 5. The disk image, from the very app that was just checked (only a Mac can write one).
check "the disk image is made" "$HERE/make-dmg.sh" "$APP" "$OUT/LegionPDF-$VERSION-Mac.dmg"
finish
