# The second half of scripts/build-mac.sh, sourced by it (same shell, same variables): prove the zip
# that would ship, tidy up, write SUMMARY.txt. The checks run again on every --resume.
# shellcheck shell=bash disable=SC2154

STEP=verify
node scripts/signing/check-latest-yml.mjs "$WORK/latest-mac.yml" "$WORK/$ZIP" || die "latest-mac.yml does not describe $ZIP"
YML_VERSION=$(sed -n 's/^version: *//p' "$WORK/latest-mac.yml" | tr -d "'\r")
[ "$YML_VERSION" = "$VERSION" ] || die "latest-mac.yml says version $YML_VERSION, not $VERSION"
SIZE=$(stat -c %s "$WORK/$ZIP")
{ [ "$SIZE" -gt $((200 * 1024 * 1024)) ] && [ "$SIZE" -lt $((600 * 1024 * 1024)) ]; } ||
  die "$ZIP is $SIZE bytes, outside 200-600 MB: something is missing or extra"
[ "$(stat -c %s "$WORK/$ZIP.blockmap")" -gt 10240 ] || die "the .blockmap is too small to be real"

# The app is judged as it comes OUT of the zip: a link or a permission lost on the way in would
# break its signature on every Mac.
X=$WORK/extracted
rm -rf "$X"
mkdir -p "$X"
unzip -q "$WORK/$ZIP" -d "$X"
[ "$(ls -A "$X")" = "Legion PDF.app" ] || die "the zip holds more than Legion PDF.app"
diff -r --no-dereference "$WORK/app" "$X" >/dev/null || die "the zip does not hold the app that was signed"
TEAM=()
if [ "$TIER" = developer-id ]; then
  # "Developer ID Application: Name (TEAMID)", as the certificate itself says.
  TEAM=(--team "$(sed -n 's/.*(\([A-Z0-9]*\))$/\1/p' <<<"$DETAIL")")
fi
APP_FACTS=$(node scripts/mac/check-app.mjs "$X/Legion PDF.app" --version "$VERSION" --tier "$TIER" "${TEAM[@]}") ||
  { echo "$APP_FACTS"; die "the app in the zip is not right"; }
fact() { awk -F'\t' -v name="$1" '$1 == name { print $2 }' <<<"$APP_FACTS"; }
KIND=$(fact kind)
# Under the app's seal, so this is where this copy will look for updates for good.
FEED="$X/Legion PDF.app/Contents/Resources/app-update.yml"
if [ -e "$WORK/TEST-FEED.txt" ]; then
  grep -qF "url: $(cat "$WORK/TEST-FEED.txt")" "$FEED" || die "the app does not look at the test feed"
else
  grep -qx 'repo: legion-pdf' "$FEED" || die "the app does not look for updates at legion-pdf's releases"
fi
if [ -e "$WORK/TEST-BUILD.txt" ]; then
  [ "$KIND" = test ] || die "a --test-version build must be marked as a test build inside the app"
else
  [ "$KIND" = release ] || die "the app is marked as a test build, but this is not a --test-version build"
  [ "$(fact ticket)" = stapled ] || die "a release must carry Apple's notarization ticket"
fi
echo "zip $SIZE bytes; app version $(fact version); $(fact signatures); ticket: $(fact ticket); fuses: $(fact fuses)"
rm -rf "$X"
done_step verify

STEP=summary
rm -rf "$WORK/halves" "$WORK/unsigned" "$SRC/node_modules"
{
  echo "Legion PDF $VERSION for Mac (Apple Silicon and Intel)"
  [ ! -e "$WORK/TEST-BUILD.txt" ] || echo "TEST BUILD - never release this"
  echo "commit     $(cat "$WORK/commit.txt")"
  echo "zip        $ZIP, $SIZE bytes, sha256 $(sha256sum "$WORK/$ZIP" | cut -c1-64)"
  echo "blockmap   $(stat -c %s "$WORK/$ZIP.blockmap") bytes; latest-mac.yml matches the zip"
  echo "kind       $KIND"
  echo "fuses      $(fact fuses)"
  echo "signatures $(fact signatures)"
  echo "ticket     $(fact ticket)"
  echo "checked    on Linux only; a real Mac's answer comes from scripts/mac-hosted-check.sh"
  echo "this run   took $((($(date +%s) - STARTED) / 60)) min"
} >"$WORK/SUMMARY.txt"
cat "$WORK/SUMMARY.txt"
echo "done: $WORK/$ZIP"
