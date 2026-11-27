// test/check-sets.mjs [runMin|off] <set dir>...: answer every case of each set in process and compare with the
// oracle's answers byte for byte. Prints failures and the total time.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { caseSpans } from '../json-raw.js';
import { solveCase, Out } from '../solve.js';
import { setSplit } from '../myers.js';

const args = process.argv.slice(2);
const mode = args.shift();
const strongMin = process.env.STRONG ? Number(process.env.STRONG) : 0;
if (mode === 'off') setSplit(false);
else setSplit(true, Number(mode), strongMin);
let ok = 0;
let bad = 0;
let ms = 0;
for (const dir of args) {
  const buf = readFileSync(join(dir, 'input', 'cases.json'));
  const exp = JSON.parse(readFileSync(join(dir, 'reference', 'expected.json'), 'utf8')).cases;
  const spans = caseSpans(buf);
  for (let c = 0; c < spans.length; c++) {
    const out = new Out(1 << 20);
    out.byte(34);
    const t0 = performance.now();
    solveCase(buf, spans[c], out);
    ms += performance.now() - t0;
    out.byte(34);
    const got = out.buf.toString('utf8', 0, out.pos);
    if (got === JSON.stringify(exp[c].output)) ok++;
    else {
      bad++;
      console.log(`MISMATCH ${dir} case ${c}`);
    }
  }
}
console.log(`${ok} identical, ${bad} different, ${ms.toFixed(1)} ms`);
