// test/main-sets.mjs <set dir>...: run main.ts on each set (input/cases.json) and compare answers.json byte for byte
// with the oracle's reference/expected.json answers.
import { execFileSync } from 'node:child_process';
import { readFileSync, mkdirSync } from 'node:fs';
let ok = 0;
let bad = 0;
for (const dir of process.argv.slice(2)) {
  mkdirSync('/tmp/ms', { recursive: true });
  execFileSync('node', ['main.ts'], { env: { ...process.env, MAKEFUN_INPUT_DIR: `${dir}/input`, MAKEFUN_OUTPUT_DIR: '/tmp/ms' } });
  const got = JSON.parse(readFileSync('/tmp/ms/answers.json', 'utf8'));
  const exp = JSON.parse(readFileSync(`${dir}/reference/expected.json`, 'utf8'));
  const want = Array.isArray(exp) ? exp : exp.cases;
  for (let i = 0; i < got.length; i++) {
    const w = typeof want[i] === 'string' ? want[i] : want[i].answer ?? want[i].output;
    if (got[i] === w) ok++;
    else {
      bad++;
      console.log('MISMATCH', dir, i);
    }
  }
  if (got.length !== want.length) console.log('COUNT', dir, got.length, want.length);
}
console.log(`${ok} identical, ${bad} different`);
