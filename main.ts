// main.ts: the program the harness runs (node /bot/main.ts). It reads /input/cases.json, answers every case
// alone, and writes /output/answers.json: a JSON array of the answers, one per case in order.
// Outside a container MAKEFUN_INPUT_DIR and MAKEFUN_OUTPUT_DIR stand in for /input and /output.
//
// All the work is in diff.wasm (assembly/diff.ts, compiled by build.sh): cases.json is read straight into its memory,
// it finds each case's texts, solves each case on its own and leaves answers.json's bytes in its memory, and those
// are written out as they are. solve.js is the same rule in plain JavaScript: the reference the tests hold the
// WebAssembly answers to, and the fallback here if WebAssembly cannot load or run.
//
// No V8 flags are changed at runtime. Flags measured no faster than noise here, and setting garbage-collector flags
// after V8 has started can stop the process outright, so the entry runs on Node's defaults. DIFF_FLAGS still sets
// flags for local measurements only.

import { join } from 'node:path';
import { setFlagsFromString } from 'node:v8';

for (const flag of (process.env.DIFF_FLAGS ?? '').split(' ').filter(Boolean)) setFlagsFromString(flag);

const INPUT_DIR = process.env.MAKEFUN_INPUT_DIR ?? '/input';
const OUTPUT_DIR = process.env.MAKEFUN_OUTPUT_DIR ?? '/output';
const inPath = join(INPUT_DIR, 'cases.json');
const outPath = join(OUTPUT_DIR, 'answers.json');

type Answer = (inPath: string, outPath: string) => void;

try {
  if (process.env.DIFF_FORCE_JS === '1') throw new Error('forced JavaScript path');
  const { answerFile } = (await import(new URL('./wasm.js', import.meta.url).href)) as { answerFile: Answer };
  answerFile(inPath, outPath);
} catch {
  // Same answers, byte for byte, from the JavaScript path.
  const { answerFileJs } = (await import(new URL('./solve.js', import.meta.url).href)) as { answerFileJs: Answer };
  answerFileJs(inPath, outPath);
}
