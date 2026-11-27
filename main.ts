// main.ts: the program the harness runs (node /bot/main.ts, Node 22). It reads /input/cases.json, answers every case
// alone, and writes /output/answers.json: a JSON array of the answers, one per case in order.
// Outside a container MAKEFUN_INPUT_DIR and MAKEFUN_OUTPUT_DIR stand in for /input and /output.
//
// All the work is in diff.wasm (assembly/diff.ts, compiled by build.sh): cases.json is read straight into its memory,
// it finds each case's texts, solves each case on its own and leaves answers.json's bytes in its memory, and those
// are written out as they are. solve.js (run(input)) is the same rule in plain JavaScript, kept as the reference the
// tests hold the WebAssembly answers to.

import { join } from 'node:path';
import { setFlagsFromString } from 'node:v8';

// V8 flags, set before anything else loads (the rules let an entry tune them the way the house baseline does). The
// garbage collector stays on the main thread, and the module runs on V8's quick baseline WebAssembly code without
// being recompiled by the optimising compiler: for a module this small and one pass over the input, the optimising
// compile (30–60 ms) costs more than it saves. Measured worse and left off: --no-liftoff, --no-incremental-marking.
// Flags change speed only, never an answer. DIFF_FLAGS overrides them for measurements.
const FLAGS = process.env.DIFF_FLAGS ?? '--single-threaded-gc --no-wasm-tier-up';
for (const flag of FLAGS.split(' ').filter(Boolean)) setFlagsFromString(flag);

const INPUT_DIR = process.env.MAKEFUN_INPUT_DIR ?? '/input';
const OUTPUT_DIR = process.env.MAKEFUN_OUTPUT_DIR ?? '/output';

const { answerFile } = (await import(new URL('./wasm.js', import.meta.url).href)) as {
  answerFile: (inPath: string, outPath: string) => void;
};
answerFile(join(INPUT_DIR, 'cases.json'), join(OUTPUT_DIR, 'answers.json'));
