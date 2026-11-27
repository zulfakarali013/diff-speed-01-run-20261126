// test/wasm-timing.mjs: per-phase time inside diff.wasm (a TIMING build at /tmp/timing.wasm) on the practice set.
import { readFileSync } from 'node:fs';
import { caseSpans } from '../json-raw.js';
const K = `${process.env.HOME}/workspace/makefun/diff-speed/kit/diff-speed-01-run-20261126-kit`;
const dir = process.env.SET_DIR || `${K}/practice/input`;
const tot = [0, 0, 0];
let last = 0;
const { exports: x } = new WebAssembly.Instance(new WebAssembly.Module(readFileSync('/tmp/timing.wasm')), {
  env: {
    abort() { throw new Error('abort'); },
    mark(p) { const t = performance.now(); if (p > 0) tot[p - 1] += t - last; last = t; },
  },
});
const buf = readFileSync(`${dir}/cases.json`);
const spans = caseSpans(buf);
const base = x.input(buf.length);
new Uint8Array(x.memory.buffer, base, buf.length).set(buf);
for (let r = 0; r < (+process.argv[2] || 1); r++) {
  tot.fill(0);
  for (const s of spans) x.solve(base + s.oldStart, base + s.oldEnd, base + s.newStart, base + s.newEnd);
  console.log(`cut ${tot[0].toFixed(1)}  search ${tot[1].toFixed(1)}  patch ${tot[2].toFixed(1)} ms`);
}
