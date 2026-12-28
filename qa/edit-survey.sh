#!/bin/bash
# Runs qa/edit-survey.ts against one PDF. See that file for what it measures.
#   bash qa/edit-survey.sh <out.json> <file.pdf> [maxPages]
set -e
cd "$(dirname "$0")/.."
mkdir -p out/qa
npx esbuild qa/edit-survey.ts --bundle --platform=node --format=esm --packages=external \
  --alias:@shared=./shared --alias:@core=./core --log-level=warning \
  --outfile=out/qa/edit-survey.mjs
node out/qa/edit-survey.mjs "$@"
