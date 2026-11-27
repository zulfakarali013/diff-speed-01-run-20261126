// test/diff-one.mjs <set dir> <case> <runMin>: show where our patch first differs from the oracle's.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { caseSpans } from '../json-raw.js';
import { solveCase, Out } from '../solve.js';
import { setSplit } from '../myers.js';

const [dir, cs, rm] = process.argv.slice(2);
setSplit(rm !== 'off', Number(rm) || 6);
const buf = readFileSync(join(dir, 'input', 'cases.json'));
const exp = JSON.parse(readFileSync(join(dir, 'reference', 'expected.json'), 'utf8')).cases[Number(cs)].output;
const out = new Out(1 << 20);
out.byte(34);
solveCase(buf, caseSpans(buf)[Number(cs)], out);
out.byte(34);
const got = JSON.parse(out.buf.toString('utf8', 0, out.pos));
const g = got.split('\n');
const e = exp.split('\n');
console.log('ours  ', g[0]);
console.log('oracle', e[0]);
for (let i = 1; i < Math.max(g.length, e.length); i++) {
  if (g[i] !== e[i]) {
    console.log('first difference at line', i);
    console.log('ours:\n' + g.slice(Math.max(0, i - 4), i + 8).join('\n'));
    console.log('oracle:\n' + e.slice(Math.max(0, i - 4), i + 8).join('\n'));
    break;
  }
}
