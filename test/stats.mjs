// test/stats.mjs: D, iterations and snake steps of the plain search, per case.
import { readFileSync } from 'node:fs';
import { tokenize } from '../lines.js';

const cases = JSON.parse(readFileSync(process.argv[2], 'utf8'));
for (const c of cases) {
  const t = tokenize(c.input.old, c.input.new);
  const { a, b } = t;
  const lo = t.prefix, N = t.n - t.suffix - lo, M = t.m - t.suffix - lo;
  let V = new Map();
  let x = 0;
  while (x < N && x < M && a[lo + x] === b[lo + x]) x++;
  let prev = new Int32Array(3); prev[1] = x;
  let iters = 0, snake = 0, D = 0;
  outer: for (let d = 1; ; d++) {
    const row = new Int32Array(2 * d + 3).fill(-1);
    for (let k = -d; k <= d; k += 2) {
      iters++;
      const rem = k - 1 >= -(d - 1) ? prev[k - 1 + d] : -1;
      const add = k + 1 <= d - 1 ? prev[k + 1 + d] : -1;
      const byDel = rem >= 0 && rem < N ? rem + 1 : -2;
      const byIns = add >= 0 && add - k - 1 < M ? add : -2;
      if (byDel === -2 && byIns === -2) continue;
      x = byDel >= byIns ? byDel : byIns;
      let y = x - k;
      while (x < N && y < M && a[lo + x] === b[lo + y]) { x++; y++; snake++; }
      row[k + d + 1] = x;
      if (x >= N && y >= M) { D = d; break outer; }
    }
    prev = row;
  }
  console.log(c.id, 'N', N, 'M', M, 'D', D, 'iters', iters, 'snake', snake, 'snake/iter', (snake / iters).toFixed(2));
}
