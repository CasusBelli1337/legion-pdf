#!/usr/bin/env bash
# The disk image comes back from a hosted Mac, so before it is signed under the owner's name it must
# hold exactly the app that was signed here: the same files with the same bytes, and nothing else.
# usage: scripts/mac/check-dmg.sh <.dmg> <the signed .app>
set -euo pipefail
DMG=$1 APP=$2
X=$(mktemp -d)
trap 'rm -rf "$X"' EXIT
# 7z will not write the link to Applications (it points outside the folder), so it is left out.
7z x -y -o"$X" "$DMG" '-xr!Applications' >/dev/null || { echo "$DMG could not be read"; exit 1; }
FOUND=$(find "$X" -maxdepth 3 -name 'Legion PDF.app' -type d | head -1)
[ -n "$FOUND" ] || { echo "$DMG does not hold Legion PDF.app"; exit 1; }
# HFS+ keeps its own bookkeeping beside the files; only what a person could open counts.
STRAY=$(find "$(dirname "$FOUND")" -mindepth 1 -maxdepth 1 ! -name 'Legion PDF.app' ! -name '.*' ! -name '\[*')
[ -z "$STRAY" ] || { echo "$DMG also holds: $STRAY"; exit 1; }
hashes() { (cd "$1" && find . -type f -print0 | sort -z | xargs -0 sha256sum); }
diff <(hashes "$APP") <(hashes "$FOUND") >/dev/null || { echo "the app in $DMG is not the one that was signed here"; exit 1; }
echo "$(basename "$DMG") holds the signed app, byte for byte"
