// test/edge.mjs: hand-made and random small cases, answered by our run() and by the house reference, compared exactly.
// Every case also goes through main.ts's byte path (one cases.json holding them all), so both paths are checked.
import { run as ours } from '../solve.js';
import { run as ref } from '../../kit/diff-speed-01-run-20261126-kit/baselines/makefun-diff/solve.js';
import { writeFileSync, readFileSync, mkdirSync } from 'node:fs';
import { execFileSync } from 'node:child_process';

const BS = String.fromCharCode(92);
const cases = [
  ['', ''], ['', 'a'], ['a', ''], ['a', 'a'], ['\n', ''], ['', '\n'], ['\n', '\n'], ['\n\n', '\n'],
  ['a\n', 'a'], ['a', 'a\n'], ['a\r\n', 'a\n'], ['a\r\nb\r\n', 'a\r\nc\r\n'], ['x\r', 'x'],
  ['a\nb\nc\n', 'x\ny\nz\n'], ['one', 'two'], ['a' + BS + 'n\n', 'a' + BS + 'n'], ['a' + BS + 'nb\n', 'a\nb\n'],
  ['\u00e9\u0001\u2028"q"\t\n', '\u00e9\u0001\u2028"q"\n'], ['\ud83d\ude00\n\ud83d\ude00\n', '\ud83d\ude00\n'],
  [BS, BS + BS], ['a' + BS, 'a' + BS + '\n'], ['\r', '\r\n'], ['\r\r\n', '\n'],
];
// Random small cases from a tiny alphabet of lines, with endings mixed: many ties, repeats and moved runs.
let s = 12345;
const rnd = (k) => {
  s = (Math.imul(s, 1103515245) + 12345) >>> 0;
  return (s >>> 8) % k;
};
const words = ['', '}', 'a', 'b', 'c', 'return;', BS + 'n', '"', '\u00e9', 'x\r'];
const text = () => {
  const n = rnd(40);
  const out = [];
  for (let i = 0; i < n; i++) out.push(words[rnd(words.length)]);
  return out.join('\n') + (rnd(2) ? '\n' : '');
};
for (let i = 0; i < 3000; i++) {
  const a = text();
  let b = a.split('\n');
  for (let k = rnd(6); k > 0; k--) {
    const p = rnd(b.length + 1);
    if (rnd(2)) b.splice(p, 1);
    else b.splice(p, 0, words[rnd(words.length)]);
  }
  cases.push([a, rnd(5) ? b.join('\n') : text()]);
}
let bad = 0;
const inputs = cases.map(([o, n]) => ({ old: o, new: n }));
const want = inputs.map((x) => ref(x));
inputs.forEach((x, i) => {
  if (ours(x) !== want[i]) {
    bad++;
    if (bad < 5) console.log('run() MISMATCH', JSON.stringify(x));
  }
});
mkdirSync('/tmp/edge/in', { recursive: true });
mkdirSync('/tmp/edge/out', { recursive: true });
writeFileSync('/tmp/edge/in/cases.json', JSON.stringify(inputs.map((input, i) => ({ id: `e-${i}`, input }))));
execFileSync('node', ['main.ts'], { env: { ...process.env, MAKEFUN_INPUT_DIR: '/tmp/edge/in', MAKEFUN_OUTPUT_DIR: '/tmp/edge/out' } });
const got = JSON.parse(readFileSync('/tmp/edge/out/answers.json', 'utf8'));
let badMain = 0;
got.forEach((g, i) => {
  if (g !== want[i]) {
    badMain++;
    if (badMain < 5) console.log('main.ts MISMATCH', JSON.stringify(inputs[i]));
  }
});
console.log(`${cases.length} cases: run() ${bad} different, main.ts ${badMain} different, answers ${got.length}`);
