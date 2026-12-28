#!/bin/bash
# The disk image a person downloads: Legion PDF beside a link to Applications, to drag it onto. Made
# from the finished, signed and notarized app, whose own ticket travels inside it; the image itself
# is then signed and notarized on the build machine. HFS+, so that machine can read it back.
# Usage: make-dmg.sh APP OUTPUT.dmg
set -euo pipefail
APP=$1 DMG=$2
STAGE=$(mktemp -d)
trap 'rm -rf "$STAGE"' EXIT
ditto "$APP" "$STAGE/Legion PDF.app"
xattr -dr com.apple.quarantine "$STAGE/Legion PDF.app" 2>/dev/null || true
ln -s /Applications "$STAGE/Applications"
rm -f "$DMG"
hdiutil create -quiet -volname "Legion PDF" -srcfolder "$STAGE" -fs HFS+ -format UDZO "$DMG"
hdiutil verify -quiet "$DMG"
