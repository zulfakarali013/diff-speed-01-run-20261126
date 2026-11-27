// solve.js: a faster drop-in for makefun-diff 1.0.0 (make.fun's own line diff, MIT; derived from jsdiff 9.0.0,
// BSD-3-Clause). run({ old, new }) returns exactly the patch makefun-diff 1.0.0's diffPatch returns.
//
// The same rule as the reference, done with integers and bytes instead of objects and strings:
//   lines.js  cuts the texts into lines and interns them, on their escaped JSON bytes;
//   myers.js  Myers's greedy search with the reference's tie-break, leaving out only diagonals no shortest script
//             can use (the comment there says why the answer cannot change);
//   patch.js  writes make.fun's patch straight into a byte buffer.
// main.ts hands solveCase the raw bytes of cases.json (json-raw.js finds each text), so no text is ever decoded.

import { readFileSync, writeFileSync } from 'node:fs';
import { caseSpans } from './json-raw.js';
import { tokenize } from './lines.js';
import { editRuns } from './myers.js';
import { writePatch, Out } from './patch.js';

export { Out };

/** Write the patch of one case whose texts are buf[span.oldStart, span.oldEnd) and buf[span.newStart, span.newEnd)
 * (escaped JSON string bodies) into out, as a JSON string body. */
export function solveCase(buf, span, out) {
  const t = tokenize(buf, span.oldStart, span.oldEnd, span.newStart, span.newEnd);
  writePatch(t, editRuns(t), out);
}

/** answers.json for a whole cases.json in plain JavaScript: main.ts's fallback when WebAssembly is not available. */
export function answerFileJs(inPath, outPath) {
  const buf = readFileSync(inPath);
  const out = new Out(buf.length + (1 << 20));
  out.byte(91);
  const spans = caseSpans(buf);
  for (let i = 0; i < spans.length; i++) {
    if (i > 0) out.byte(44);
    out.byte(34);
    solveCase(buf, spans[i], out);
    out.byte(34);
  }
  out.byte(93);
  writeFileSync(outPath, out.buf.subarray(0, out.pos));
}

/** makefun-diff 1.0.0's answer for one case's input. */
export function run(input) {
  if (input === null || typeof input !== 'object' || typeof input.old !== 'string' || typeof input.new !== 'string') {
    throw new TypeError('makefun-diff: the input is { old, new }, two strings');
  }
  // The texts as their JSON bytes, one after the other, then the same path main.ts takes.
  const oldJson = JSON.stringify(input.old);
  const newJson = JSON.stringify(input.new);
  const buf = Buffer.from(oldJson + newJson, 'utf8');
  const oldLen = Buffer.byteLength(oldJson, 'utf8');
  const span = { oldStart: 1, oldEnd: oldLen - 1, newStart: oldLen + 1, newEnd: buf.length - 1 };
  const out = new Out(buf.length + 1024);
  out.byte(34);
  solveCase(buf, span, out);
  out.byte(34);
  return JSON.parse(out.buf.toString('utf8', 0, out.pos));
}
