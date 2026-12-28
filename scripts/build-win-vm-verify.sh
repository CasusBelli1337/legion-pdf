# The second half of scripts/build-win-vm.sh, sourced by it (same shell, same variables): fetch
# what the VM built, prove it, clear the VM, write SUMMARY.txt. The checks run again on every
# --resume; fetching and clearing the VM happen once.
# shellcheck shell=bash disable=SC2154

STEP=fetch
if ! did fetch; then
  for file in "$SETUP" "$SETUP.blockmap" latest.yml signatures-vm.tsv deliverables.tsv; do
    scp -q "$VM:$REMOTE/release/$file" "$WORK/"
  done
  for file in "$SETUP" "$SETUP.blockmap" latest.yml signatures-vm.tsv; do
    want=$(tr -d '\r' <"$WORK/deliverables.tsv" | awk -F'\t' -v n="$file" '$3 == n { print $1 }')
    [ -n "$want" ] || die "the VM did not list $file"
    [ "$want" = "$(sha256sum "$WORK/$file" | cut -c1-64)" ] || die "$file arrived damaged"
  done
  done_step fetch
fi

STEP=verify
node scripts/signing/check-latest-yml.mjs "$WORK/latest.yml" "$WORK/$SETUP" || die "latest.yml does not describe $SETUP"
YML_VERSION=$(sed -n 's/^version: *//p' "$WORK/latest.yml" | tr -d "'\r")
[ "$YML_VERSION" = "$VERSION" ] || die "latest.yml says version $YML_VERSION, not $VERSION"
SIZE=$(stat -c %s "$WORK/$SETUP")
{ [ "$SIZE" -gt $((100 * 1024 * 1024)) ] && [ "$SIZE" -lt $((400 * 1024 * 1024)) ]; } ||
  die "$SETUP is $SIZE bytes, outside 100-400 MB: something is missing or extra"
[ "$(stat -c %s "$WORK/$SETUP.blockmap")" -gt 10240 ] || die "the .blockmap is too small to be real"

X=$WORK/extracted
rm -rf "$X"
7z x -y -o"$X" "$WORK/$SETUP" >/dev/null
7z x -y -o"$X/app" "$X/\$PLUGINSDIR/app-64.7z" >/dev/null
APP_FILES=$(find "$X/app" -type f | wc -l)
VM_FILES=$(tr -d '\r' <"$WORK/deliverables.tsv" | awk -F'\t' '$1 == "files" { print $2 }')
[ "$APP_FILES" = "$VM_FILES" ] || die "the installer holds $APP_FILES app files; the VM built $VM_FILES"
PACKED=$(node -e "const a = require('@electron/asar'); console.log(JSON.parse(a.extractFile(process.argv[1], 'package.json')).version)" "$X/app/resources/app.asar")
[ "$PACKED" = "$VERSION" ] || die "the app inside the installer says version $PACKED, not $VERSION"
[ -s "$X/app/resources/app-update.yml" ] || die "no app-update.yml: this copy would never look for updates"
[ -s "$X/app/THIRD-PARTY-NOTICES.txt" ] || die "THIRD-PARTY-NOTICES.txt is not in the app folder"
[ -s "$X/app/resources/tesseract-win/tesseract.exe" ] || die "the bundled Tesseract is missing"
[ -s "$X/app/LICENSE.txt" ] || die "LICENSE.txt is not in the app folder"
echo "installer $SIZE bytes; $APP_FILES app files (as built); app version $PACKED; licence, notices and OCR present"
# What kind of build, and the fuses as written into Legion PDF.exe (scripts/check-packaged-app.mjs).
APP_FACTS=$(node scripts/check-packaged-app.mjs "$X/app") || { echo "$APP_FACTS"; die "Legion PDF.exe has a fuse on that must be off"; }
KIND=$(awk -F'\t' '$1 == "kind" { print $2 }' <<<"$APP_FACTS")
FUSES=$(awk -F'\t' '$1 == "fuses" { print $2 }' <<<"$APP_FACTS")
if [ -e "$WORK/TEST-BUILD.txt" ]; then
  [ "$KIND" = test ] || die "a --test-version build must be marked as a test build inside the app"
else
  [ "$KIND" = release ] || die "the app is marked as a test build, but this is not a --test-version build"
fi
echo "build kind: $KIND ($([ "$KIND" = test ] && echo 'honours the QA debugging switches' || echo 'refuses debugging switches')); fuses: $FUSES"

if [ "$MODE" = artifact-signing ]; then
  grep -q 'publisherName' "$X/app/resources/app-update.yml" ||
    die "app-update.yml has no publisherName: updates would not be checked"
  SIGNATURES=$(node scripts/signing/check-shipped.mjs "$WORK/signing.log" "$WORK/$SETUP" "$X" "$WORK/signatures-vm.tsv") ||
    { echo "$SIGNATURES"; die "not everything the installer carries is properly signed"; }
  echo "$SIGNATURES"
else
  ! grep -q 'publisherName' "$X/app/resources/app-update.yml" ||
    die "an unsigned build must not demand a publisher of its updates"
  SIGNATURES="not signed ($DETAIL)"
  echo "$SIGNATURES: Windows will say \"Unknown publisher\""
fi
done_step verify

STEP=cleanup
if ! did cleanup; then
  on_vm "Remove-Item -Recurse -Force $REMOTE_DIR"
  rm -f "$WORK/src.tar.gz"
  done_step cleanup
fi

STEP=summary
{
  echo "Legion PDF $VERSION for Windows"
  [ ! -e "$WORK/TEST-BUILD.txt" ] || echo "TEST BUILD - never release this"
  echo "commit     $(cat "$WORK/commit.txt")"
  echo "installer  $SETUP, $SIZE bytes, sha256 $(sha256sum "$WORK/$SETUP" | cut -c1-64)"
  echo "blockmap   $(stat -c %s "$WORK/$SETUP.blockmap") bytes; latest.yml matches the installer"
  echo "app        $APP_FILES files, version $PACKED"
  echo "kind       $KIND"
  echo "fuses      $FUSES"
  echo "signatures $(echo "$SIGNATURES" | head -1)"
  echo "built on   $VM; this run took $((($(date +%s) - STARTED) / 60)) min"
} >"$WORK/SUMMARY.txt"
cat "$WORK/SUMMARY.txt"
echo "done: $WORK/$SETUP"
