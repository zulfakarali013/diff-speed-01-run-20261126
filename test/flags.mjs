// test/flags.mjs "<v8 flags>": CPU time (all threads) of main.ts's work on the practice set with these flags set first.
import { setFlagsFromString } from 'node:v8';
const flags = process.argv[2] || '';
for (const f of flags.split(' ').filter(Boolean)) setFlagsFromString(f);
const K = `${process.env.HOME}/workspace/makefun/diff-speed/kit/diff-speed-01-run-20261126-kit`;
process.env.MAKEFUN_INPUT_DIR = process.env.SET_DIR || `${K}/practice/input`;
process.env.MAKEFUN_OUTPUT_DIR = '/tmp/po';
const t0 = process.cpuUsage();
await import('../main.ts');
const c = process.cpuUsage(t0);
console.log(`${flags || '(none)'}: ${((c.user + c.system) / 1000).toFixed(0)} ms cpu`);
