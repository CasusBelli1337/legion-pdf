#!/usr/bin/env bash
# Publishes a finished build as a GitHub release of CasusBelli1337/legion-pdf, which is what every
# installed copy's updater watches (docs/references/updates.md). ON THE OWNER'S WORD ONLY: the
# moment this runs, every colleague's Legion PDF shows the yellow triangle.
#
# usage: scripts/release-github.sh release/vm-<stamp> <notes.md> [release/mac-<stamp>]
#   the folder scripts/build-win-vm.sh wrote (Setup.exe, .blockmap, latest.yml, commit.txt);
#   Setup.exe also goes up a second time as LegionPDF-Setup.exe, the name the download page links to;
#   notes.md: the release notes. Their first lines are what the update popover shows.
#   the Mac folder: what scripts/build-mac.sh wrote and scripts/mac-hosted-check.sh passed. Both
#   systems go out in ONE release: every copy reads only the newest release, so one that carries a
#   single system would leave the other's copies unable to check for updates.
set -euo pipefail
cd "$(dirname "$0")/.."
USAGE='usage: scripts/release-github.sh <build folder> <notes.md> [<Mac build folder>]'
DIR=${1:?$USAGE}
NOTES=${2:?$USAGE}
MAC=${3:-}
VERSION=$(node -p "require('./package.json').version")
SETUP=$DIR/LegionPDF-$VERSION-Setup.exe
# A throwaway version made by build-win-vm.sh --test-version must never reach a colleague.
[ ! -e "$DIR/TEST-BUILD.txt" ] || { cat "$DIR/TEST-BUILD.txt"; exit 1; }
# Only a build whose own checks all passed (build-win-vm.sh writes SUMMARY.txt last).
[ -s "$DIR/SUMMARY.txt" ] || { echo "$DIR has no SUMMARY.txt: its build did not finish its checks"; exit 1; }
# The app itself must say release (#seam:test-build-mark): a test build honours debugging switches.
grep -qx 'kind       release' "$DIR/SUMMARY.txt" ||
  { echo "$DIR/SUMMARY.txt does not say 'kind       release': not a release build"; exit 1; }
# Every installed copy demands its publisher's signature on an update, so an unsigned build would
# be refused by all of them: only a build whose own check found it signed goes out.
grep -Eq '^signatures +every program and library checked: .* signed by ' "$DIR/SUMMARY.txt" ||
  { echo "$DIR/SUMMARY.txt does not say the build is signed: $(grep '^signatures' "$DIR/SUMMARY.txt" || echo 'no signatures line')"; exit 1; }
node scripts/signing/check-latest-yml.mjs "$DIR/latest.yml" "$SETUP"
MAC_FILES=()
if [ -n "$MAC" ]; then
  ZIP=$MAC/LegionPDF-$VERSION-Mac.zip
  [ ! -e "$MAC/TEST-BUILD.txt" ] || { cat "$MAC/TEST-BUILD.txt"; exit 1; }
  [ "$(cat "$MAC/commit.txt")" = "$(cat "$DIR/commit.txt")" ] || { echo "the Mac and Windows builds are of different commits"; exit 1; }
  for line in 'kind       release' 'ticket     stapled'; do
    grep -qx "$line" "$MAC/SUMMARY.txt" || { echo "$MAC/SUMMARY.txt does not say '$line'"; exit 1; }
  done
  # The word of a real Mac, and the disk image it made, unchanged since it was notarized.
  [ -s "$MAC/MAC-CHECKED.txt" ] || { echo "$MAC was never checked on a real Mac: run scripts/mac-hosted-check.sh"; exit 1; }
  (cd "$MAC" && tail -1 MAC-CHECKED.txt | sha256sum -c -) || { echo "the disk image is not the one that was checked"; exit 1; }
  node scripts/signing/check-latest-yml.mjs "$MAC/latest-mac.yml" "$ZIP"
  MAC_FILES=("$MAC/LegionPDF-$VERSION-Mac.dmg" "$ZIP" "$ZIP.blockmap" "$MAC/latest-mac.yml")
elif gh release view --repo CasusBelli1337/legion-pdf --json assets -q '.assets[].name' | grep -qx latest-mac.yml; then
  echo "the newest release has a Mac version and this one does not: Mac copies could no longer check for updates"
  exit 1
fi
# The download page links to a name that never changes. latest.yml and the blockmap keep naming
# the versioned file, which is the one the updater reads.
FIXED=$DIR/LegionPDF-Setup.exe
cp -f "$SETUP" "$FIXED"
hash_of() { sha256sum "$1" | cut -d' ' -f1; }
SETUP_HASH=$(hash_of "$SETUP")
[ "$(hash_of "$FIXED")" = "$SETUP_HASH" ] ||
  { echo "$FIXED is not the same bytes as $SETUP: nothing was published"; exit 1; }
gh release create "v$VERSION" --repo CasusBelli1337/legion-pdf --target "$(cat "$DIR/commit.txt")" \
  --title "Legion PDF $VERSION" --notes-file "$NOTES" "$SETUP" "$SETUP.blockmap" "$DIR/latest.yml" "$FIXED" "${MAC_FILES[@]}"

# What GitHub now holds, by GitHub's own hash: every file sent, each with the bytes on this disk.
PUBLISHED=$(gh api "repos/CasusBelli1337/legion-pdf/releases/tags/v$VERSION" -q '.assets[] | .digest + " " + .name')
for file in "$SETUP" "$SETUP.blockmap" "$DIR/latest.yml" "$FIXED" "${MAC_FILES[@]}"; do
  grep -qxF "sha256:$(hash_of "$file") $(basename "$file")" <<<"$PUBLISHED" ||
    { echo "PUBLISHED, BUT WRONG: $(basename "$file") on the release is missing or not the file sent"; exit 1; }
done
echo "published v$VERSION: every file on the release matches the one sent"
