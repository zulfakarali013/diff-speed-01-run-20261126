// test/time-main.mjs <cases.json>: time each phase of the main.ts path (raw bytes) per case.
import { readFileSync } from 'node:fs';
import { caseSpans } from '../json-raw.js';
import { tokenize } from '../lines.js';
import { editRuns } from '../myers.js';
import { writePatch, Out } from '../patch.js';

const t0 = performance.now();
const buf = readFileSync(process.argv[2]);
const spans = caseSpans(buf);
const t1 = performance.now();
console.log(`read+spans ${(t1 - t0).toFixed(1)} ms`);
const out = new Out(buf.length);
let tt = 0, ts = 0, tp = 0;
for (const s of spans) {
  const a = performance.now();
  const t = tokenize(buf, s.oldStart, s.oldEnd, s.newStart, s.newEnd);
  const b = performance.now();
  const r = editRuns(t);
  const c = performance.now();
  writePatch(t, r, out);
  const d = performance.now();
  tt += b - a; ts += c - b; tp += d - c;
  console.log(`case tok ${(b - a).toFixed(1)} search ${(c - b).toFixed(1)} patch ${(d - c).toFixed(1)}`);
}
console.log(`total tok ${tt.toFixed(1)} search ${ts.toFixed(1)} patch ${tp.toFixed(1)}`);
