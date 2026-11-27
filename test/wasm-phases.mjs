// test/wasm-phases.mjs: CPU of each step of the WebAssembly path on the practice set (or SET_DIR).
import { readFileSync } from 'node:fs';
const K = `${process.env.HOME}/workspace/makefun/diff-speed/kit/diff-speed-01-run-20261126-kit`;
const dir = process.env.SET_DIR || `${K}/practice/input`;
const ms = (t) => { const c = process.cpuUsage(t); return ((c.user + c.system) / 1000).toFixed(1); };
let t = process.cpuUsage();
const { load, solveInto } = await import('../wasm.js');
console.log('wasm load+compile', ms(t));
t = process.cpuUsage();
const { caseSpans } = await import('../json-raw.js');
const { Out } = await import('../patch.js');
console.log('js modules', ms(t));
t = process.cpuUsage();
const input = readFileSync(`${dir}/cases.json`);
const spans = caseSpans(input);
console.log('read+spans', ms(t));
t = process.cpuUsage();
const base = load(input);
console.log('copy in', ms(t));
const out = new Out(input.length + 65536);
for (const s of spans) {
  t = process.cpuUsage();
  solveInto(base, s.oldStart, s.oldEnd, s.newStart, s.newEnd, out);
  console.log('case', ms(t));
}
