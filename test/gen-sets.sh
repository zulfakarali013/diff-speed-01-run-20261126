#!/bin/bash
# test/gen-sets.sh FROM TO: draw practice-like sets with the kit's own generator (and its oracle's answers) for seeds
# sha256("muse-diff-<i>"), i = FROM..TO, into ~/workspace/makefun/diff-speed/sets/<i>/.
KIT=${KIT:-$HOME/workspace/makefun/diff-speed/kit/diff-speed-01-run-20261126-kit}
SETS=$HOME/workspace/makefun/diff-speed/sets
for i in $(seq "$1" "$2"); do
  D=$SETS/$i
  [ -f "$D/reference/expected.json" ] && continue
  mkdir -p "$D/seedin"
  S=$(printf 'muse-diff-%s' "$i" | sha256sum | cut -c1-64)
  printf '{"schema":"agent-fun/instance-seed/v1","seed":"%s"}' "$S" > "$D/seedin/seed.json"
  MAKEFUN_INPUT_DIR="$D/seedin" MAKEFUN_OUTPUT_DIR="$D" node "$KIT/program/generator/draw.ts" || echo "set $i failed"
done
echo done "$1" "$2"
