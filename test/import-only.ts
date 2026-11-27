// test/import-only.ts: main.ts's start-up alone (flags, import, compile) for timing; answers nothing.
import { setFlagsFromString } from 'node:v8';
for (const flag of ['--single-threaded']) setFlagsFromString(flag);
const w = await import(new URL('../wasm.js', import.meta.url).href);
if (!w) console.log('none');
