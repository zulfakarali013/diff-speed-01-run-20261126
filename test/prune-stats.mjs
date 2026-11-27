// test/prune-stats.mjs: how many diagonal steps a pruned search would need, for lower bounds of the edits left.
// Bound "fresh": lines with no copy at all in the other text can never be matched (suffix counts, O(1)).
// Bound "last": an old line from x on can only match a new line from y on if its last copy in new is at y or later
// (and the same for new lines), counted exactly here (slowly) to see what it would save.
import { readFileSync } from 'node:fs';
import { tokenize } from '../lines.js';

const cases = JSON.parse(readFileSync(process.argv[2], 'utf8'));
const mode = process.argv[3] ?? 'fresh';
for (const c of cases) {
  const t = tokenize(c.input.old, c.input.new);
  const lo = t.prefix, N = t.n - t.suffix - lo, M = t.m - t.suffix - lo;
  const a = new Int32Array(N + 1); a.set(t.a.subarray(lo, lo + N)); a[N] = -1;
  const b = new Int32Array(M + 1); b.set(t.b.subarray(lo, lo + M)); b[M] = -2;
  let maxId = 0; for (let i = 0; i < N; i++) maxId = Math.max(maxId, a[i]); for (let j = 0; j < M; j++) maxId = Math.max(maxId, b[j]);
  const lastA = new Int32Array(maxId + 1).fill(-1), lastB = new Int32Array(maxId + 1).fill(-1);
  for (let i = 0; i < N; i++) lastA[a[i]] = i;
  for (let j = 0; j < M; j++) lastB[b[j]] = j;
  // fresh suffix counts
  const fa = new Int32Array(N + 1), fb = new Int32Array(M + 1);
  for (let i = N - 1; i >= 0; i--) fa[i] = fa[i + 1] + (lastB[a[i]] < 0 ? 1 : 0);
  for (let j = M - 1; j >= 0; j--) fb[j] = fb[j + 1] + (lastA[b[j]] < 0 ? 1 : 0);
  // partition bound: per line type, count it on the side where it is scarcer overall (ties: two partitions)
  const ca = new Int32Array(maxId + 1), cb = new Int32Array(maxId + 1);
  for (let i = 0; i < N; i++) ca[a[i]]++;
  for (let j = 0; j < M; j++) cb[b[j]]++;
  const sa1 = new Int32Array(N + 1), sa2 = new Int32Array(N + 1), sb1 = new Int32Array(M + 1), sb2 = new Int32Array(M + 1);
  for (let i = N - 1; i >= 0; i--) { const t2 = a[i]; sa1[i] = sa1[i + 1] + (ca[t2] <= cb[t2] ? 1 : 0); sa2[i] = sa2[i + 1] + (ca[t2] < cb[t2] ? 1 : 0); }
  for (let j = M - 1; j >= 0; j--) { const t2 = b[j]; sb1[j] = sb1[j + 1] + (ca[t2] > cb[t2] ? 1 : 0); sb2[j] = sb2[j + 1] + (ca[t2] >= cb[t2] ? 1 : 0); }
  if (mode === 'part') {
    globalThis.hp = (x, y) => { const U = Math.min(sa1[x] + sb1[y], sa2[x] + sb2[y], N - x, M - y); return (N - x) + (M - y) - 2 * U; };
  }
  const lost = (x, y) => {
    if (mode === 'fresh') return [fa[x], fb[y]];
    let la = 0, lb = 0;
    for (let i = x; i < N; i++) if (lastB[a[i]] < y) la++;
    for (let j = y; j < M; j++) if (lastA[b[j]] < x) lb++;
    return [la, lb];
  };
  const h = mode === 'part' ? globalThis.hp : (x, y) => { const [la, lb] = lost(x, y); const A = N - x - la, B = M - y - lb; return (N - x) + (M - y) - 2 * Math.min(A, B); };
  // full search first to know D
  const run = (Dup) => {
    let x = 0; while (a[x] === b[x]) x++;
    let prev = new Int32Array(3).fill(-1); prev[1] = x;
    let iters = 0, kept = 0;
    for (let d = 1; d <= Dup; d++) {
      const row = new Int32Array(d + 3).fill(-1);
      for (let i = 0, k = -d; i <= d; i++, k += 2) {
        const rem = prev[i], add = prev[1 + i];
        const byDel = rem >= 0 && rem < N ? rem + 1 : -2;
        const byIns = add >= 0 && add - k - 1 < M ? add : -2;
        if (byDel === -2 && byIns === -2) continue;
        iters++;
        x = byDel >= byIns ? byDel : byIns;
        let y = x - k;
        while (a[x] === b[y]) { x++; y++; }
        if (x === N && y === M) return { d, iters, kept };
        if (Dup < Infinity && d + h(x, y) > Dup) continue;
        kept++;
        row[1 + i] = x;
      }
      prev = row;
    }
    return { d: -1, iters, kept };
  };
  const full = run(Infinity);
  const pr = run(full.d);
  console.log(c.id, 'D', full.d, 'full iters', full.iters, mode, 'pruned iters', pr.iters, 'kept', pr.kept, 'found D', pr.d, 'h(0,0)', h(0, 0));
  if (mode === 'last') break;
}
