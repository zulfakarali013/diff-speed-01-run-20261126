#!/bin/bash
# test/net.sh [runs] [set dir]: median user+sys CPU of `node main.ts` minus `node test/empty.ts` (the do-nothing
# control), the way the board counts it (all threads, net of the control).
cd "$(dirname "$0")/.."
RUNS=${1:-7}
export MAKEFUN_INPUT_DIR=${2:-$HOME/workspace/makefun/diff-speed/kit/diff-speed-01-run-20261126-kit/practice/input}
export MAKEFUN_OUTPUT_DIR=/tmp/net-out
mkdir -p $MAKEFUN_OUTPUT_DIR
cpu() { node -e '
const { spawnSync } = require("node:child_process");
const r = [];
for (let i = 0; i < +process.argv[2]; i++) {
  const t = process.resourceUsage ? null : null;
  const before = process.cpuUsage();
  const s = spawnSync("bash", ["-c", "times_before=$(cat /proc/self/stat); node " + process.argv[1] + " >/dev/null; cat /proc/$$/stat"], {});
  const f = s.stdout.toString().trim().split(" ");
  r.push((+f[15] + +f[16]) * 10); // cutime + cstime of the bash, in ms (100 Hz ticks)
}
r.sort((a, b) => a - b);
console.log(r[r.length >> 1]);
' "$1" "$RUNS"; }
M=$(cpu ${MAIN:-main.ts})
E=$(cpu test/empty.ts)
echo "main $M ms  empty $E ms  net $((M - E)) ms"
