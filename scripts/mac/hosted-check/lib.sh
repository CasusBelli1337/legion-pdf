# Shared by check.sh and update-check.sh. Runs on the Mac's own bash 3.2.
# shellcheck shell=bash disable=SC2034
failed=0
say() { echo "$1 $2" | tee -a "$OUT/summary.txt"; [ "$1" = FAIL ] && failed=1; return 0; }
check() { local what=$1; shift; if "$@" >>"$OUT/checks.log" 2>&1; then say PASS "$what"; else say FAIL "$what"; fi; }
# holds FILE PATTERN / answers EXPRESSION PATTERN: the page's answer is kept in answers.txt.
holds() { grep -qE "$2" "$1"; }
answers() {
  local said
  said=$(node "$HERE/page.mjs" "$PORT" "$1" 2>&1) || true
  echo "$1 => $said" >>"$OUT/answers.txt"
  echo "$said" | grep -qE "$2"
}
running() { pgrep -f "/Contents/MacOS/Legion PDF" >/dev/null; }
gone() { local left=$1; while running; do [ "$left" -le 0 ] && return 1; sleep 1; left=$((left - 1)); done; }
# The way Quit in the Dock ends it. A hosted Mac may not allow one program to ask another, so then a signal does.
quit_app() { osascript -e 'tell application "Legion PDF" to quit' >>"$OUT/checks.log" 2>&1 || pkill -f "/Contents/MacOS/Legion PDF"; gone 20; }
picture() { screencapture -x "$OUT/$1.png" 2>>"$OUT/checks.log" || true; }
crashes() { find "$HOME/Library/Logs/DiagnosticReports" -name 'Legion PDF*' 2>/dev/null; }
no_crash() { local found; found=$(crashes); [ -z "$found" ] || { cp $found "$OUT/" 2>/dev/null; echo "$found"; return 1; }; }
machine() { echo "machine: $(uname -m), macOS $(sw_vers -productVersion) ($(sw_vers -buildVersion))" | tee "$OUT/machine.txt"; }
finish() { [ $failed -eq 0 ] && say PASS "every check on $(uname -m)" || say FAIL "at least one check on $(uname -m)"; exit $failed; }
