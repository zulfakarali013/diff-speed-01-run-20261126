#!/bin/sh
# test/score.sh <dir with input/cases.json and reference/expected.json>: run main.ts on it, score with the kit's scorer.
set -e
HERE=$(cd "$(dirname "$0")/.." && pwd)
KIT=${KIT:-$HOME/workspace/makefun/diff-speed/kit/diff-speed-01-run-20261126-kit}
SET=$1
OUT=$(mktemp -d)
SC=$(mktemp -d)
bash -c "time env MAKEFUN_INPUT_DIR='$SET/input' MAKEFUN_OUTPUT_DIR='$OUT' node '$HERE/main.ts'"
MAKEFUN_OUTPUT_DIR="$OUT" MAKEFUN_REFERENCE_DIR="$SET/reference" MAKEFUN_SCORES_DIR="$SC" node "$KIT/program/scorer/main.ts"
cat "$SC/scores.json"; echo
rm -rf "$OUT" "$SC"
