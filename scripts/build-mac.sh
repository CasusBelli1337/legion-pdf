#!/usr/bin/env bash
# Builds the Mac app for the committed HEAD, on this Linux machine, and leaves what a release
# carries: LegionPDF-<version>-Mac.zip, its .blockmap and latest-mac.yml (docs/references/
# mac-build.md). One app runs on Intel and Apple Silicon.
#
# Signing follows the settings file (scripts/mac/signing.example.conf), named by
# LEGION_PDF_MAC_SIGNING_CONF, else ~/.config/legion-pdf/mac-signing.conf. With a Developer ID every
# program in the app is signed and Apple notarizes it, which sends the app to Apple under the
# owner's name: a release build is his decision. No file: a release build stops before it starts; a
# --test-version build is signed ad hoc and sent to no one.
#
# usage: scripts/build-mac.sh [--test-version X.Y.Z [--test-feed URL]]
#                                                          a new build in release/mac-<stamp>/
#        scripts/build-mac.sh --resume release/mac-<stamp>  carry on after a failure
#
# Finished steps are remembered in .steps/, so --resume picks up at the step that failed (a dropped
# notarization does not cost a rebuild); the checks at the end always run again. Heavy: run it
# through rig-queue (about 8 threads, 8 GB, 5 minutes and Apple's wait). --test-feed makes a copy that
# looks for updates at that address instead of GitHub, for scripts/mac-hosted-check.sh --update; on a
# Mac it cannot be changed afterwards, because the address is under the app's seal.
set -Eeuo pipefail
cd "$(dirname "$0")/.."
ROOT=$PWD
RESUME='' TEST_VERSION='' TEST_FEED=''
while [ $# -gt 0 ]; do
  case $1 in
    --resume) RESUME=${2:?--resume needs the build folder}; shift 2 ;;
    --test-version) TEST_VERSION=${2:?--test-version needs X.Y.Z}; shift 2 ;;
    --test-feed) TEST_FEED=${2:?--test-feed needs a URL}; shift 2 ;;
    *) echo "usage: scripts/build-mac.sh [--test-version X.Y.Z [--test-feed URL] | --resume release/mac-<stamp>]"; exit 2 ;;
  esac
done

[ -z "$TEST_FEED" ] || [ -n "$TEST_VERSION" ] || { echo "--test-feed is only for a --test-version build"; exit 2; }
if [ -n "$RESUME" ]; then
  WORK=$(cd "$RESUME" && pwd)
  [ -s "$WORK/version.txt" ] || { echo "$RESUME is not a build folder (no version.txt)"; exit 2; }
else
  WORK=$ROOT/release/mac-$(date +%Y%m%d-%H%M%S)
fi
mkdir -p "$WORK/.steps"
exec > >(tee -a "$WORK/run.log") 2>&1
STEP=start
STARTED=$(date +%s)
CARRY_ON="Carry on with: scripts/build-mac.sh --resume ${WORK#"$ROOT"/}"
trap 'echo "FAILED at step \"$STEP\" (line $LINENO). Log: $WORK/run.log  $CARRY_ON"' ERR
die() { echo "FAILED at step \"$STEP\": $*"; echo "$CARRY_ON"; exit 1; }
did() { [ -e "$WORK/.steps/$1" ]; }
done_step() { touch "$WORK/.steps/$1"; }
quietly() { "$@" >>"$WORK/build.log" 2>&1 || { tail -25 "$WORK/build.log"; die "$1 failed; see $WORK/build.log"; }; }
echo "=== build-mac $(date -Is) ${RESUME:+(resumed)}, folder ${WORK#"$ROOT"/}"

STEP=preflight
for tool in node npm git tar unzip file rcodesign; do
  PATH="$HOME/.local/bin:$PATH" command -v "$tool" >/dev/null || die "$tool is not installed"
done
node scripts/third-party-notices.mjs --mac --check ||
  die "THIRD-PARTY-NOTICES-MAC.txt is out of date: run node scripts/third-party-notices.mjs --mac and commit it"
PKG_VERSION=$(node -p "require('./package.json').version")
if [ -n "$RESUME" ]; then
  VERSION=$(cat "$WORK/version.txt")
  [ "$(git rev-parse HEAD)" = "$(cat "$WORK/commit.txt")" ] || die "HEAD moved since this build began; start a new build"
  [ -e "$WORK/TEST-BUILD.txt" ] && TEST_VERSION=$VERSION
else
  VERSION=${TEST_VERSION:-$PKG_VERSION}
  git rev-parse HEAD >"$WORK/commit.txt"
  echo "$VERSION" >"$WORK/version.txt"
  if [ -n "$TEST_VERSION" ]; then
    echo "TEST BUILD: version $VERSION from commit $(cat "$WORK/commit.txt"), whose package.json says $PKG_VERSION. Never release this." >"$WORK/TEST-BUILD.txt"
  fi
  [ -z "$TEST_FEED" ] || echo "$TEST_FEED" >"$WORK/TEST-FEED.txt"
fi
[[ $VERSION =~ ^[0-9]+\.[0-9]+\.[0-9]+$ ]] || die "version must be X.Y.Z, not $VERSION"
[ -e "$WORK/TEST-BUILD.txt" ] && echo "*** $(cat "$WORK/TEST-BUILD.txt")"
[ -z "$(git status --porcelain --untracked-files=no)" ] || echo "note: uncommitted changes are NOT in this build (it builds HEAD)"
FREE_GB=$(df --output=avail -BG "$WORK" | tail -1 | tr -dc 0-9)
[ "$FREE_GB" -ge 20 ] || die "only $FREE_GB GB free here; a build needs about 8 GB plus headroom"
# A release build with no Developer ID stops here, naming the path it looked at.
PLAN=$(node scripts/mac/sign-app.mjs --plan ${TEST_VERSION:+--test}) || die "$PLAN"
TIER=${PLAN%%$'\t'*}
DETAIL=${PLAN#*$'\t'}
echo "version $VERSION, commit $(cut -c1-8 "$WORK/commit.txt"), signing: $TIER ($DETAIL)"
SRC=$WORK/src
APP="$WORK/app/Legion PDF.app"
ZIP=LegionPDF-$VERSION-Mac.zip
builder() { (cd "$SRC" && node node_modules/electron-builder/cli.js --mac zip --publish never "$@"); }

STEP=source
if ! did source; then
  rm -rf "$SRC"
  mkdir -p "$SRC"
  git archive --format=tar HEAD | tar -x -C "$SRC"
  (cd "$SRC" && quietly npm ci --include=dev --no-audit --no-fund)
  # npm installed the canvas addon for this machine; the app needs the two for a Mac.
  node scripts/mac/canvas-addons.mjs "$SRC" || die "the Mac canvas addons could not be fetched"
  done_step source
fi

STEP=tesseract
node scripts/mac/tesseract-bundle.mjs || die "the Mac text-recognition bundle is not right"
mkdir -p "$SRC/resources"
rm -rf "$SRC/resources/tesseract-mac"
cp -a resources/tesseract-mac "$SRC/resources/"

STEP=build
if ! did build; then
  (cd "$SRC" && quietly npm run build)
  # Both halves as electron-builder lays them out; their zips are thrown away (asking for a zip is
  # what makes it write app-update.yml into the app).
  META=()
  [ -z "$TEST_VERSION" ] || META=("-c.extraMetadata.version=$VERSION" -c.extraMetadata.legionPdfBuild=test)
  if [ -e "$WORK/TEST-FEED.txt" ]; then
    sed -i '/^publish:/,/^[^ #]/{s/^  provider:.*/  provider: generic/;s#^  owner:.*#  url: '"$(cat "$WORK/TEST-FEED.txt")"'#;/^  repo:/d}' "$SRC/electron-builder.yml"
  fi
  # shellcheck disable=SC2016 # ${arch} and ${ext} are electron-builder's own
  quietly builder --x64 --arm64 -c.compression=store '-c.mac.artifactName=half-${arch}.${ext}' \
    -c.directories.output="$WORK/halves" "${META[@]}"
  rm -f "$WORK"/halves/half-*
  done_step build
fi

STEP=merge
if ! did merge; then
  rm -rf "$WORK/app"
  node scripts/mac/merge-app.mjs "$WORK/halves/mac/Legion PDF.app" "$WORK/halves/mac-arm64/Legion PDF.app" "$APP" ||
    die "the two halves do not make one app"
  rm -rf "$WORK/unsigned"
  cp -a "$WORK/app" "$WORK/unsigned"
  done_step merge
fi

STEP=sign
if ! did sign; then
  # From the unsigned copy each time: a half-finished signing is never built upon.
  rm -rf "$WORK/app"
  cp -a "$WORK/unsigned" "$WORK/app"
  [ "$TIER" = adhoc ] || echo "signing, then waiting for Apple to notarize it ($(date +%H:%M:%S); the tool's words: $WORK/signing.log)"
  SIGNED=$(node scripts/mac/sign-app.mjs "$WORK/signing.log" "$APP") || die "$SIGNED"
  echo "$SIGNED"
  echo "$SIGNED" >"$WORK/signed.txt"
  done_step sign
fi

STEP=package
if ! did package; then
  # After signing, so latest-mac.yml is hashed from the zip of the signed app.
  quietly builder --universal --prepackaged "$APP" -c.directories.output="$WORK/out" \
    ${TEST_VERSION:+"-c.extraMetadata.version=$VERSION"}
  mv "$WORK/out/$ZIP" "$WORK/out/$ZIP.blockmap" "$WORK/out/latest-mac.yml" "$WORK/"
  rm -rf "$WORK/out"
  done_step package
fi

source scripts/build-mac-verify.sh
