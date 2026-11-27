// An empty program the harness could run: the do-nothing control, for timing comparisons.
import { readFileSync } from 'node:fs';
const x: number = readFileSync('/dev/null').length;
if (x > 0) console.log(x);
