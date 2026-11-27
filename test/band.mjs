// test/band.mjs <cases.json>: how many forward entries survive if the bound were the exact distance to the end.
// Backward Myers from the end stores, per row e and diagonal k, the least x reached; dist(x, y) = least e with
// Vb[e][k] <= x (moving forward along a diagonal never costs more).
import { readFileSync } from 'node:fs';
import { caseSpans } from '../json-raw.js';
import { tokenize } from '../lines.js';

const buf = readFileSync(process.argv[2]);
for (const s of caseSpans(buf)) {
  const t = tokenize(buf, s.oldStart, s.oldEnd, s.newStart, s.newEnd);
  const { a, b, n: N, m: M } = t;
  // backward: rows of Map k -> least x
  const off = N + M + 1;
  const rows = [];
  let prev = new Int32Array(2 * off + 1).fill(0x7fffffff);
  let x = N, y = M;
  while (x > 0 && y > 0 && a[x - 1] === b[y - 1]) { x--; y--; }
  const kE = N - M;
  prev[off + kE] = x;
  rows.push({ lo: kE, hi: kE, v: prev.slice(off + kE, off + kE + 1) });
  let lo = kE, hi = kE, D = -1;
  if (x === 0 && y === 0) D = 0;
  for (let e = 1; D < 0; e++) {
    const cur = new Int32Array(2 * off + 1).fill(0x7fffffff);
    const nlo = Math.max(lo - 1, -M), nhi = Math.min(hi + 1, N);
    for (let k = nlo; k <= nhi; k++) {
      let best = 0x7fffffff;
      // from k+1 by undoing a deletion: x - 1 ; from k-1 by undoing an insertion: same x
      if (k + 1 <= hi && prev[off + k + 1] !== 0x7fffffff) { const xx = prev[off + k + 1] - 1; if (xx >= 0 && xx - k >= 0) best = Math.min(best, xx); }
      if (k - 1 >= lo && prev[off + k - 1] !== 0x7fffffff) { const xx = prev[off + k - 1]; if (xx - k >= 0 && xx >= 0) best = Math.min(best, xx); }
      if (best === 0x7fffffff) continue;
      let xx = best, yy = best - k;
      while (xx > 0 && yy > 0 && a[xx - 1] === b[yy - 1]) { xx--; yy--; }
      cur[off + k] = xx;
      if (xx === 0 && yy === 0) D = e;
    }
    lo = nlo; hi = nhi;
    rows.push({ lo, hi, v: cur.slice(off + lo, off + hi + 1) });
    prev = cur;
  }
  const vb = (e, k) => { const r = rows[e]; return k < r.lo || k > r.hi ? 0x7fffffff : r.v[k - r.lo]; };
  const dist = (x, k) => { const e0 = Math.abs(k - kE) & 1; let l = 0, h = (D - e0) >> 1;
    if (vb(e0 + 2 * h, k) > x) return 1e9; while (l < h) { const mid = (l + h) >> 1; if (vb(e0 + 2 * mid, k) <= x) h = mid; else l = mid + 1; } return e0 + 2 * l; };
  // forward, pruned by exact distance
  let fprev = new Map(); let fx = 0; while (fx < N && fx < M && a[fx] === b[fx]) fx++;
  fprev.set(0, fx); let entries = 1, width = 0;
  for (let d = 1; d <= D; d++) {
    const cur = new Map();
    const ks = [...fprev.keys()];
    const kmin = Math.min(...ks) - 1, kmax = Math.max(...ks) + 1;
    for (let k = kmin; k <= kmax; k++) {
      const rem = fprev.has(k - 1) ? fprev.get(k - 1) : -1, add = fprev.has(k + 1) ? fprev.get(k + 1) : -1;
      const bd = rem >= 0 && rem < N ? rem + 1 : -2, bi = add >= 0 && add - k - 1 < M ? add : -2;
      if (bd === -2 && bi === -2) continue;
      let xx = bd >= bi ? bd : bi, yy = xx - k;
      while (xx < N && yy < M && a[xx] === b[yy]) { xx++; yy++; }
      entries++;
      if (d + dist(xx, k) <= D) cur.set(k, xx);
    }
    width = Math.max(width, cur.size);
    fprev = cur;
  }
  console.log(`D ${D} computed entries ${entries} max kept width ${width}`);
}
