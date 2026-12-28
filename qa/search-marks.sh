#!/bin/bash
# Measures every search mark against the ink of the word it found. See qa/search-marks.py.
#   bash qa/search-marks.sh <file.pdf> [<file.pdf> ...]
set -e
here="$(cd "$(dirname "$0")/.." && pwd)"
mkdir -p "$here/out/qa"
(cd "$here" && npx esbuild qa/search-marks.ts --bundle --platform=node --format=esm --packages=external \
  --alias:@shared=./shared --alias:@core=./core --log-level=warning \
  --outfile=out/qa/search-marks.mjs)
python3 "$here/qa/search-marks.py" "$here/out/qa/search-marks.mjs" "$@"
