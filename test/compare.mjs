// test/compare.mjs: check solve.js against the reference on a cases.json + expected.json pair, and time each phase.
// node test/compare.mjs <input/cases.json> <reference/expected.json>

import { readFileSync } from 'node:fs';
import { run } from '../solve.js';

const [casesFile, expectedFile] = process.argv.slice(2);
const cases = JSON.parse(readFileSync(casesFile, 'utf8'));
const expected = JSON.parse(readFileSync(expectedFile, 'utf8')).cases;
let ok = 0;
const t0 = performance.now();
for (let i = 0; i < cases.length; i++) {
  const s = performance.now();
  const got = run(cases[i].input);
  const ms = performance.now() - s;
  const want = expected[i].output;
  const same = got === want;
  if (same) ok++;
  else {
    let at = 0;
    while (at < got.length && got[at] === want[at]) at++;
    console.log(cases[i].id, 'DIFFERS at', at, JSON.stringify(got.slice(Math.max(0, at - 80), at + 80)), '\nwant', JSON.stringify(want.slice(Math.max(0, at - 80), at + 80)));
  }
  console.log(cases[i].id, same ? 'ok' : 'FAIL', ms.toFixed(1), 'ms', 'header', got.slice(0, got.indexOf('\n')));
}
console.log(`${ok}/${cases.length} identical, ${(performance.now() - t0).toFixed(1)} ms total`);
