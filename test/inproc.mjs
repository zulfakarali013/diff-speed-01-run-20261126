// test/inproc.mjs: CPU (all threads) of each step of the shipped path, in one process, on the practice set.
import { setFlagsFromString } from 'node:v8';
for (const f of (process.env.DIFF_FLAGS ?? '--single-threaded').split(' ').filter(Boolean)) setFlagsFromString(f);
const K = `${process.env.HOME}/workspace/makefun/diff-speed/kit/diff-speed-01-run-20261126-kit`;
const dir = process.env.SET_DIR || `${K}/practice/input`;
const ms = (t) => { const c = process.cpuUsage(t); return ((c.user + c.system) / 1000).toFixed(1); };
const t00 = process.cpuUsage();
let t = process.cpuUsage();
const w = await import('../wasm.js');
console.log('import+compile', ms(t));
t = process.cpuUsage();
const a = w.answersFor(`${dir}/cases.json`);
console.log('answers', ms(t), a.length);
t = process.cpuUsage();
(await import('node:fs')).writeFileSync('/tmp/po/answers.json', a);
console.log('write', ms(t), 'total', ms(t00));
