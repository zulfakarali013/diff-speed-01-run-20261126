// test/phases.mjs: time tokenize / search / patch separately on a cases.json.
import { readFileSync } from 'node:fs';
import { tokenize } from '../lines.js';
import { search } from '../myers.js';
import { writePatch } from '../patch.js';

const cases = JSON.parse(readFileSync(process.argv[2], 'utf8'));
for (let rep = 0; rep < 2; rep++) {
  let tt = 0, ts = 0, tp = 0;
  for (const c of cases) {
    let s = performance.now();
    const t = tokenize(c.input.old, c.input.new);
    tt += performance.now() - s;
    s = performance.now();
    const ops = search(t.a, t.b, t.prefix, t.n - t.suffix, t.m - t.suffix);
    ts += performance.now() - s;
    s = performance.now();
    writePatch(t, ops);
    tp += performance.now() - s;
  }
  console.log(`rep ${rep}: tokenize ${tt.toFixed(1)} search ${ts.toFixed(1)} patch ${tp.toFixed(1)} ms`);
}
