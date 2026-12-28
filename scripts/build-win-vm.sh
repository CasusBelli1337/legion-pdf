#!/usr/bin/env bash
# Builds the Windows installer for the committed HEAD on the Windows build VM (word-vm; see
# docs/TROUBLESHOOTING.md, "Windows packaging") and brings back what a release carries:
# LegionPDF-<version>-Setup.exe, its .blockmap and latest.yml (docs/references/updates.md).
#
# Signing follows the settings file (scripts/signing/signing.example.conf): with
# WIN_SIGNING=artifact-signing every program and library the installer carries is signed FROM
# THIS MACHINE while the VM builds - electron-builder's sign hook on the VM sends each one back
# through this SSH session's tunnel to scripts/signing/sign-server.mjs, so the secret never
# leaves here and latest.yml is hashed from the signed installer. The file is the one
# LEGION_PDF_SIGNING_CONF names, else ~/.config/legion-pdf/signing.conf. No file: a release
# build stops before it starts, saying which path it looked at; a --test-version build goes
# unsigned, with a line saying so.
#
# usage: scripts/build-win-vm.sh [--test-version X.Y.Z]      a new build in release/vm-<stamp>/
#        scripts/build-win-vm.sh --resume release/vm-<stamp>  carry on after a failure
#
# Every run logs to release/vm-<stamp>/run.log (the VM's own words in build.log). Steps that
# finished are remembered in .steps/, so --resume picks up at the step that failed; the checks
# at the end always run again. --test-version builds a throwaway version (e.g. the newer half of
# an update test) without changing package.json; the folder is marked TEST-BUILD.txt and
# scripts/release-github.sh refuses it.
set -Eeuo pipefail
cd "$(dirname "$0")/.."
VM=${LEGION_PDF_BUILD_VM:-word-vm}
RESUME='' TEST_VERSION=''
while [ $# -gt 0 ]; do
  case $1 in
    --resume) RESUME=${2:?--resume needs the build folder}; shift 2 ;;
    --test-version) TEST_VERSION=${2:?--test-version needs X.Y.Z}; shift 2 ;;
    *) echo "usage: scripts/build-win-vm.sh [--test-version X.Y.Z | --resume release/vm-<stamp>]"; exit 2 ;;
  esac
done

if [ -n "$RESUME" ]; then
  WORK=$(cd "$RESUME" && pwd)
  STAMP=${WORK##*/vm-}
  [ -s "$WORK/version.txt" ] || { echo "$RESUME is not a build folder (no version.txt)"; exit 2; }
else
  STAMP=$(date +%Y%m%d-%H%M%S)
  WORK=$PWD/release/vm-$STAMP
fi
mkdir -p "$WORK/.steps"
exec > >(tee -a "$WORK/run.log") 2>&1
STEP=start
STARTED=$(date +%s)
trap 'echo "FAILED at step \"$STEP\" (line $LINENO). Log: $WORK/run.log  Carry on with: scripts/build-win-vm.sh --resume ${WORK#"$PWD"/}"' ERR
die() { echo "FAILED at step \"$STEP\": $*"; echo "Carry on with: scripts/build-win-vm.sh --resume ${WORK#"$PWD"/}"; exit 1; }
did() { [ -e "$WORK/.steps/$1" ]; }
done_step() { touch "$WORK/.steps/$1"; }
on_vm() { ssh -o BatchMode=yes -o ConnectTimeout=15 "$VM" "$@"; }
REMOTE_DIR="AppData\\Local\\librarius-build\\build-$STAMP"
REMOTE=AppData/Local/librarius-build/build-$STAMP
echo "=== build-win-vm $(date -Is) ${RESUME:+(resumed)} on $VM, folder ${WORK#"$PWD"/}"

STEP=preflight
for tool in node git ssh scp 7z openssl sha256sum; do
  command -v "$tool" >/dev/null || die "$tool is not installed"
done
for need in resources/tesseract-win/tesseract.exe resources/tesseract-win/tessdata/eng.traineddata build/icon.png THIRD-PARTY-NOTICES.txt; do
  [ -s "$need" ] || die "missing $need (docs/TROUBLESHOOTING.md, Windows packaging)"
done
node scripts/third-party-notices.mjs --check || die "THIRD-PARTY-NOTICES.txt is out of date: run node scripts/third-party-notices.mjs and commit it"
PKG_VERSION=$(node -p "require('./package.json').version")
if [ -n "$RESUME" ]; then
  VERSION=$(cat "$WORK/version.txt")
  [ "$(git rev-parse HEAD)" = "$(cat "$WORK/commit.txt")" ] || die "HEAD moved since this build began; start a new build"
  [ -z "$TEST_VERSION" ] || [ "$TEST_VERSION" = "$VERSION" ] || die "this build is version $VERSION"
  [ -e "$WORK/TEST-BUILD.txt" ] && TEST_VERSION=$VERSION
else
  VERSION=${TEST_VERSION:-$PKG_VERSION}
  git rev-parse HEAD > "$WORK/commit.txt"
  echo "$VERSION" > "$WORK/version.txt"
  if [ -n "$TEST_VERSION" ]; then
    echo "TEST BUILD: version $VERSION from commit $(cat "$WORK/commit.txt"), whose package.json says $PKG_VERSION. Never release this." > "$WORK/TEST-BUILD.txt"
  fi
fi
[[ $VERSION =~ ^[0-9]+\.[0-9]+\.[0-9]+$ ]] || die "version must be X.Y.Z, not $VERSION"
[ -e "$WORK/TEST-BUILD.txt" ] && echo "*** $(cat "$WORK/TEST-BUILD.txt")"
[ -z "$(git status --porcelain --untracked-files=no)" ] || echo "note: uncommitted changes are NOT in this build (it builds HEAD)"
SETUP=LegionPDF-$VERSION-Setup.exe
# A release build with no signing settings file stops here, naming the path it looked at.
PLAN=$(node scripts/signing/sign-windows.mjs --plan ${TEST_VERSION:+--test}) || die "$PLAN"
MODE=${PLAN%%$'\t'*}
DETAIL=${PLAN#*$'\t'}
[ "$MODE" != artifact-signing ] || command -v ~/.local/bin/osslsigncode >/dev/null || die "osslsigncode is not in ~/.local/bin"
[ "$(on_vm 'Write-Output ok' | tr -d '\r')" = ok ] || die "$VM does not answer on SSH (sudo virsh start word-vm)"
FREE_GB=$(on_vm '[math]::Floor((Get-PSDrive C).Free / 1GB)' | tr -d '\r')
[ "$FREE_GB" -ge 8 ] || die "$VM has only ${FREE_GB} GB free; a build needs about 3 GB plus headroom"
on_vm "Get-ChildItem AppData\\Local\\librarius-build -Directory -Filter 'build-*' | Where-Object Name -ne 'build-$STAMP' | ForEach-Object { 'note: an older build folder is still on the VM: ' + \$_.FullName }" | tr -d '\r'
echo "version $VERSION, commit $(cut -c1-8 "$WORK/commit.txt"), signing: $MODE"

STEP=pack
if ! did pack; then
  npm run --silent sync:pdfjs
  rm -f "$WORK/src.tar" "$WORK/src.tar.gz"
  git archive --format=tar -o "$WORK/src.tar" HEAD
  # --dereference: a worktree may link resources/tesseract-win from the main checkout.
  tar --dereference --append -f "$WORK/src.tar" resources/tesseract-win src/public
  gzip -f "$WORK/src.tar"
  done_step pack
fi

STEP=upload
if ! did upload; then
  on_vm "New-Item -ItemType Directory -Force $REMOTE_DIR | Out-Null"
  scp -q "$WORK/src.tar.gz" "$VM:$REMOTE/src.tar.gz"
  THERE=$(on_vm "(Get-FileHash $REMOTE_DIR\\src.tar.gz -Algorithm SHA256).Hash.ToLower()" | tr -d '\r')
  [ "$THERE" = "$(sha256sum "$WORK/src.tar.gz" | cut -c1-64)" ] || die "the source arrived damaged on $VM"
  on_vm "tar -xzf $REMOTE/src.tar.gz -C $REMOTE"
  done_step upload
fi

STEP=build
if ! did build; then
  TUNNEL=()
  STDIN=$'\n\n\n'
  if [ "$MODE" = artifact-signing ]; then
    PORT=$((47000 + RANDOM % 900))
    TOKEN=$(openssl rand -hex 32)
    LEGION_SIGN_TOKEN=$TOKEN node scripts/signing/sign-server.mjs "$PORT" "$WORK/signing.log" >>"$WORK/sign-server.out" 2>&1 &
    SERVER_PID=$!
    # Stopped by the exact PID this script started, whatever happens next.
    trap 'kill "$SERVER_PID" 2>/dev/null || true' EXIT
    TUNNEL=(-o ExitOnForwardFailure=yes -R "127.0.0.1:$PORT:127.0.0.1:$PORT")
    STDIN=$(printf '%s\n%s\n%s\n' "$TOKEN" "http://127.0.0.1:$PORT" "$DETAIL")
    echo "signing: on - Artifact Signing from this machine; updates must be signed by $DETAIL"
  else
    echo "not signed ($DETAIL): Windows will say \"Unknown publisher\" for Legion PDF.exe, its uninstaller and $SETUP"
  fi
  echo "building on $VM ($(date +%H:%M:%S); the VM's log: $WORK/build.log)"
  ATTEMPT=$WORK/build-attempt.log
  printf '%s\n' "$STDIN" | ssh -o BatchMode=yes "${TUNNEL[@]}" "$VM" \
    "powershell -NoProfile -ExecutionPolicy Bypass -File $REMOTE/scripts/build-win-vm.ps1 -Folder build-$STAMP${TEST_VERSION:+ -Version $TEST_VERSION}" \
    >"$ATTEMPT" 2>&1 || BUILD_FAILED=1
  { echo "=== attempt $(date -Is)"; cat "$ATTEMPT"; } >>"$WORK/build.log"
  [ -z "${SERVER_PID:-}" ] || { kill "$SERVER_PID" 2>/dev/null || true; trap - EXIT; }
  if [ -n "${BUILD_FAILED:-}" ]; then
    tail -30 "$ATTEMPT"
    die "the build failed on $VM; see $WORK/build.log"
  fi
  grep -E "^== |programs and libraries:|NSIS pieces:|maker's valid signature" "$ATTEMPT" | tr -d '\r' || true
  echo "signed through the hook this run: $(grep -c 'signed and checked' "$ATTEMPT" || true) files"
  rm -f "$ATTEMPT"
  done_step build
fi

source scripts/build-win-vm-verify.sh
