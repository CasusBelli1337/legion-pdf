#!/usr/bin/env bash
# The release proof: five ordinary fictional documents through the BUILT app
# the way an attorney works (open, search-and-redact, Remove hidden
# information, Bates, save, reopen), then the saved files attacked.
# What it proves and what each failure means: docs/references/release-proof.md
#
#   npm run build && npm run release:proof
#   qa/release-proof.sh [--out <dir>] [--only pleading,declaration,deposition,form,production]
#
# Exit 0: every required check held on all five documents. Anything else: no.
set -euo pipefail
cd "$(dirname "$0")/.."

if [[ ! -f out/main/index.js ]]; then
  echo "RESULT: FAIL - the app is not built. Run: npm run build" >&2
  exit 2
fi
if ! command -v xvfb-run >/dev/null; then
  echo "RESULT: FAIL - xvfb-run is missing (install xvfb): the app needs a screen to draw on." >&2
  exit 2
fi

# The software renderer starts a thread per core unless told otherwise.
export LP_NUM_THREADS="${LP_NUM_THREADS:-2}"
run=(xvfb-run -a -s "-screen 0 1600x1000x24" node qa/release-proof/run.mjs "$@")

# On the shared rig heavy work takes its turn in the queue; elsewhere it just runs.
queue="${RIG_QUEUE:-$HOME/.local/bin/rig-queue}"
if [[ -x "$queue" && -z "${RELEASE_PROOF_NO_QUEUE:-}" ]]; then
  exec "$queue" run --threads 6 --label "legion-pdf: release proof" -- "${run[@]}"
fi
exec "${run[@]}"
