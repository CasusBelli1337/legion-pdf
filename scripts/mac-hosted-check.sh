#!/usr/bin/env bash
# Checks a finished Mac build on GitHub's own Macs, since there is no Mac here: sends the zip to a
# small PRIVATE repo as a release asset, runs scripts/mac/hosted-check there on an Apple Silicon and
# an Intel Mac, and brings the pictures, the logs and the disk image back to <build folder>/check.
# With a Developer ID build that passed, the disk image is then signed and notarized here, and is
# what a person downloads. Needs `gh` logged in as the owner.
#
# WHY a private repo and never the public one: every installed copy watches the public repo's
# releases, and a build under test must not reach them. No key or certificate goes anywhere.
#
# usage: scripts/mac-hosted-check.sh release/mac-<stamp> [RUNNERS_JSON]
#        scripts/mac-hosted-check.sh --update release/mac-<A> release/mac-<B> [RUNNERS_JSON]
#   --update: A, installed on a real Mac, updates itself to B; both from build-mac.sh --test-version
#   X.Y.Z --test-feed, with the Developer ID (macOS replaces an app only with one of the same team).
# About 5 minutes a Mac, and Mac minutes count tenfold against the account's allowance.
set -euo pipefail
cd "$(dirname "$0")/.."
REPO=${LEGION_PDF_MAC_CHECK_REPO:-CasusBelli1337/legion-pdf-mac-check}
UPDATE=''
[ "${1:-}" != --update ] || { UPDATE=1; shift; }
DIR=${1:?usage: scripts/mac-hosted-check.sh [--update A] release/mac-<stamp> [RUNNERS_JSON]}
shift
if [ -n "$UPDATE" ]; then NEWER=${1:?--update needs two build folders}; shift; fi
RUNNERS=${1:-'["macos-latest","macos-15-intel"]'}
fact() { sed -n "s/^$2 *//p" "$1/SUMMARY.txt" | head -1; }
version() { cat "$1/version.txt"; }
for build in "$DIR" ${UPDATE:+"$NEWER"}; do
  [ -s "$build/SUMMARY.txt" ] || { echo "$build has no SUMMARY.txt: its build did not finish its checks"; exit 1; }
done
TIER=developer-id
grep -q 'ad hoc' "$DIR/SUMMARY.txt" && TIER=adhoc
gh auth status >/dev/null 2>&1 || { echo "gh is not logged in to GitHub: cannot check on a Mac"; exit 1; }

SEND=$(mktemp -d)
trap 'rm -rf "$SEND"' EXIT
mkdir "$SEND/assets"
if [ -n "$UPDATE" ]; then
  [ "$TIER" = developer-id ] || { echo "an ad hoc copy cannot update itself: macOS has no team to compare"; exit 1; }
  for build in "$DIR" "$NEWER"; do
    [ -e "$build/TEST-FEED.txt" ] || { echo "$build was not built with --test-feed"; exit 1; }
  done
  ln "$DIR/LegionPDF-$(version "$DIR")-Mac.zip" "$SEND/assets/A.zip" 2>/dev/null || cp "$DIR/LegionPDF-$(version "$DIR")-Mac.zip" "$SEND/assets/A.zip"
  cp "$NEWER/LegionPDF-$(version "$NEWER")-Mac.zip" "$SEND/assets/B.zip"
  cp "$NEWER/latest-mac.yml" "$SEND/assets/"
  SCRIPT=update-check.sh ARGUMENTS="$(version "$DIR") $(version "$NEWER")"
else
  cp "$DIR/LegionPDF-$(version "$DIR")-Mac.zip" "$SEND/assets/"
  SCRIPT=check.sh ARGUMENTS="$(version "$DIR") $(fact "$DIR" kind) $TIER"
fi
(cd "$SEND/assets" && sha256sum ./* >SHA256SUMS)

# The check's own repo: made private the first time, then kept equal to scripts/mac/hosted-check.
gh repo view "$REPO" >/dev/null 2>&1 ||
  gh repo create "$REPO" --private --description "Checks Legion PDF's Mac build on a hosted Mac" >/dev/null
[ "$(gh repo view "$REPO" --json isPrivate -q .isPrivate)" = true ] || { echo "$REPO is not private: not sending a build there"; exit 1; }
git clone -q "git@github.com:$REPO.git" "$SEND/repo" 2>/dev/null
rsync -a --delete --exclude .git scripts/mac/hosted-check/ "$SEND/repo/"
node scripts/mac/check-files.mjs "$SEND/repo/files"
git -C "$SEND/repo" add -A
git -C "$SEND/repo" diff --cached --quiet || git -C "$SEND/repo" commit -q -m "check: as of legion-pdf $(git rev-parse --short HEAD)"
git -C "$SEND/repo" branch -M main
git -C "$SEND/repo" push -q -u origin main

TAG=check-$(date -u +%Y%m%d-%H%M%S)
gh release create "$TAG" "$SEND"/assets/* --repo "$REPO" --title "$TAG" --notes "A build under test." >/dev/null
gh workflow run mac-check.yml --repo "$REPO" -f tag="$TAG" -f runners="$RUNNERS" -f script="$SCRIPT" -f arguments="$ARGUMENTS"
sleep 8
RUN=$(gh run list --repo "$REPO" --workflow mac-check.yml --limit 1 --json databaseId -q '.[0].databaseId')
echo "run: https://github.com/$REPO/actions/runs/$RUN"
gh run watch "$RUN" --repo "$REPO" --interval 20 >/dev/null 2>&1 || true
OUT=$DIR/check/$TAG
mkdir -p "$OUT"
gh run download "$RUN" --repo "$REPO" --dir "$OUT" || echo "no pictures or logs came back"
gh release delete "$TAG" --repo "$REPO" --yes --cleanup-tag >/dev/null
cat "$OUT"/*/summary.txt 2>/dev/null || true
[ "$(gh run view "$RUN" --repo "$REPO" --json conclusion -q .conclusion)" = success ] || { echo "the Mac check FAILED: see $OUT"; exit 1; }
[ -z "$UPDATE" ] || { echo "the Mac update check passed: pictures and logs in $OUT"; exit 0; }

DMG=LegionPDF-$(version "$DIR")-Mac.dmg
cp "$(find "$OUT" -name "$DMG" | sort | head -1)" "$DIR/$DMG"
scripts/mac/check-dmg.sh "$DIR/$DMG" "$DIR/app/Legion PDF.app"
if [ "$TIER" = developer-id ]; then
  echo "signing the disk image, then waiting for Apple to notarize it"
  node scripts/mac/sign-app.mjs "$DIR/signing.log" "$DIR/$DMG"
fi
find "$OUT" -name "$DMG" -delete
echo "checked on a real Mac: $TAG, $RUNNERS" >"$DIR/MAC-CHECKED.txt"
sha256sum "$DIR/$DMG" | sed "s#$DIR/##" >>"$DIR/MAC-CHECKED.txt"
echo "the Mac check passed: pictures and logs in $OUT; the download is $DIR/$DMG"
