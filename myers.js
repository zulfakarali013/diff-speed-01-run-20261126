// myers.js: Myers's greedy search exactly as makefun-diff 1.0.0 runs it, with no path objects and with the
// diagonals no shortest script can pass through left out.
//
// The rule (the reference's): x = old lines consumed, y = new lines consumed, diagonal k = x - y. For d = 0, 1, ..
// and k = -d .. d step 2, the furthest x a d-edit path reaches on k is the deletion candidate from k - 1 (x + 1, while
// that path has old lines left) or the insertion candidate from k + 1 (same x, while it has new lines left),
// whichever lies further into the old text, the deletion on a tie; then every line equal in both as far as it goes.
// The first path to reach both ends is the script.
//
// What is left out, and why the answer cannot change. Call a point on row d optimal when some shortest script
// (D edits) passes through it. The script read back from (D, k_end) only ever visits optimal points, and a point that
// is not optimal can never win a comparison against one that is (if its candidate reached at least as far, it would
// lie on a shortest script itself). So dropping points that are not optimal changes no row value an optimal point
// sees, and the same script comes out. A point (x, y) on row d is not optimal when d + h(x, y) > Dup, where Dup is
// the length of any real script (so Dup >= D) and h is a lower bound of the edits still needed from (x, y): an old
// line that occurs nowhere in the new text can never be kept (nor a new line that occurs nowhere in the old text),
// so at most min(old lines left that could match, new lines left that could match) lines are kept from there, and
// every other line left costs one edit.
//
// Dup comes from a quick first pass that keeps only the most promising diagonals of each row (a beam); it is a real
// script's length, so the exact pass that follows is the reference's search with only non-optimal points removed.

const KEEP = 0;
const DEL = 1;
const INS = 2;

let hist = new Int32Array(1 << 21);
function ensure(size) {
  if (size > hist.length) {
    let cap = hist.length;
    while (cap < size) cap *= 2;
    const g = new Int32Array(cap);
    g.set(hist);
    hist = g;
  }
}

/** The beam width of the first pass: diagonals more than BEAM behind the row's furthest (in x + y) are dropped. */
const BEAM = 96;

/**
 * Length of some real edit script of a into b (a, b with guards), found by Myers's search keeping only the diagonals
 * that got furthest. Any real script's length is a safe cap for the exact pass.
 */
function beamLength(a, b, N, M, x0) {
  const off = N + M + 2;
  let prev = new Int32Array(2 * off + 1);
  let cur = new Int32Array(2 * off + 1);
  prev[off] = x0;
  let plo = 0;
  let phi = 0;
  let best = 2 * x0;
  for (let d = 1; ; d++) {
    const limit = best - BEAM;
    let nbest = -1;
    let lo = 0x7fffffff;
    let hi = -0x7fffffff;
    for (let k = plo - 1; k <= phi + 1; k += 2) {
      const rem = k - 1 >= plo ? prev[off + k - 1] : -1;
      const add = k + 1 <= phi ? prev[off + k + 1] : -1;
      const byDel = rem >= 0 && rem < N ? rem + 1 : -2;
      const byIns = add >= 0 && add - k - 1 < M ? add : -2;
      if (byDel === -2 && byIns === -2) {
        cur[off + k] = -1;
        continue;
      }
      let x = byDel >= byIns ? byDel : byIns;
      let y = x - k;
      while (a[x] === b[y]) {
        x++;
        y++;
      }
      if (x === N && y === M) return d;
      const f = x + x - k; // progress x + y: keep the diagonals that got furthest
      if (f < limit) {
        cur[off + k] = -1;
        continue;
      }
      cur[off + k] = x;
      if (f > nbest) nbest = f;
      if (k < lo) lo = k;
      hi = k;
    }
    best = nbest; // the next row keeps what is within BEAM of this row's furthest
    plo = lo;
    phi = hi;
    const t = prev;
    prev = cur;
    cur = t;
  }
}

/**
 * The edit script of t.a into t.b (lines.js), as runs: a flat Int32Array of (kind, count) pairs in order, kinds 0
 * keep, 1 delete, 2 insert, neighbours of one kind merged.
 */
export function editRuns(t) {
  const { n, m, inA, inB } = t;
  const A0 = t.a;
  const B0 = t.b;
  let prefix = 0;
  while (prefix < n && prefix < m && A0[prefix] === B0[prefix]) prefix++;
  let suffix = 0;
  while (suffix < n - prefix && suffix < m - prefix && A0[n - 1 - suffix] === B0[m - 1 - suffix]) suffix++;
  const N = n - prefix - suffix;
  const M = m - prefix - suffix;

  const runs = [];
  if (prefix > 0) runs.push(KEEP, prefix);
  if (N > 0 || M > 0) {
    if (SPLIT) splitRuns(A0, B0, prefix, N, M, inA, inB, runs);
    else middleRuns(A0, B0, prefix, prefix, N, M, inA, inB, runs);
  }
  if (suffix > 0) runs.push(KEEP, suffix);

  const out = new Int32Array(runs.length);
  let o = 0;
  for (let r = 0; r < runs.length; r += 2) {
    const kind = runs[r];
    const count = runs[r + 1];
    if (o > 0 && out[o - 2] === kind) out[o - 1] += count;
    else {
      out[o++] = kind;
      out[o++] = count;
    }
  }
  return out.subarray(0, o);
}

/**
 * Split the middle at long runs of lines both texts share on a chain of lines that occur once in each.
 * RUN_MIN: a run shorter than this is never a cut. STRONG_MIN: the run must also hold this many once-only lines, so a
 * cut never lands in a short moved block whose few unique lines the chain picked up (6 / 3 failed one generated case of
 * 160; 6 / 16 matched all 380 generated cases and the practice set).
 */
let SPLIT = true; // the shipped settings: split on, runs of 6 lines or more holding 16 once-only lines or more
let RUN_MIN = 6;
let STRONG_MIN = 16;
export function setSplit(on, runMin, strongMin) {
  SPLIT = on;
  if (runMin) RUN_MIN = runMin;
  if (strongMin) STRONG_MIN = strongMin;
}

/**
 * The middle a[lo .. lo + N) into b[lo .. lo + M), cut at sync points: a line that occurs once in each text (counted
 * over the whole texts; such a line in one middle has its partner in the other's) gives a
 * pair (i, j); the longest chain of pairs increasing in both is kept, and where a pair sits in a run of at least
 * RUN_MIN lines equal in both, the run's middle point is a cut. Each piece between cuts is searched on its own.
 */
function splitRuns(A0, B0, lo, N, M, ca, cb, runs) {
  const inA = ca;
  const inB = cb;
  // Where each line that occurs once in each text sits in the new one (the counts are of the whole texts: such a
  // line in the middle of one text has its partner in the middle of the other, since prefix and suffix are shared).
  const posB = new Int32Array(ca.length);
  for (let j = lo; j < lo + M; j++) posB[B0[j]] = j;
  // The pairs in old-line order, and the longest chain with j increasing (patience sorting).
  const pi = new Int32Array(N);
  const pj = new Int32Array(N);
  let P = 0;
  for (let i = lo; i < lo + N; i++) {
    const v = A0[i];
    if (ca[v] === 1 && cb[v] === 1) {
      pi[P] = i;
      pj[P] = posB[v];
      P++;
    }
  }
  const tailIdx = new Int32Array(P + 1);
  const prevIdx = new Int32Array(P);
  let len = 0;
  for (let p = 0; p < P; p++) {
    const j = pj[p];
    let l = 0;
    let h = len;
    while (l < h) {
      const mid = (l + h) >> 1;
      if (pj[tailIdx[mid]] < j) l = mid + 1;
      else h = mid;
    }
    prevIdx[p] = l > 0 ? tailIdx[l - 1] : -1;
    tailIdx[l] = p;
    if (l === len) len++;
  }
  const chain = new Int32Array(len);
  for (let p = len > 0 ? tailIdx[len - 1] : -1, c = len - 1; p >= 0; p = prevIdx[p], c--) chain[c] = p;

  // Cuts: the middle of each long shared run around a chained pair.
  let x = lo;
  let y = lo;
  const aEnd = lo + N;
  const bEnd = lo + M;
  for (let c = 0; c < len; c++) {
    const i = pi[chain[c]];
    const j = pj[chain[c]];
    if (i < x || j < y) continue;
    let s = 0;
    while (i - s - 1 >= x && j - s - 1 >= y && A0[i - s - 1] === B0[j - s - 1]) s++;
    let e = 1;
    while (i + e < aEnd && j + e < bEnd && A0[i + e] === B0[j + e]) e++;
    // The run's strength: how many of its lines occur once in each middle.
    let strong = 0;
    for (let r = i - s; r < i + e; r++) if (ca[A0[r]] === 1 && cb[A0[r]] === 1) strong++;
    if (s + e < RUN_MIN || strong < STRONG_MIN) {
      while (c + 1 < len && pi[chain[c + 1]] < i + e) c++;
      continue;
    }
    // The cut is just before the run's middle once-only line: shortest paths keep it, so they pass through there.
    let want = strong >> 1;
    let cx = i - s;
    for (; ; cx++) if (ca[A0[cx]] === 1 && cb[A0[cx]] === 1 && want-- === 0) break;
    const cy = cx - i + j;
    middleRuns(A0, B0, x, y, cx - x, cy - y, inA, inB, runs);
    x = cx;
    y = cy;
    // Skip the chained pairs in the rest of this run.
    while (c + 1 < len && pi[chain[c + 1]] < i + e) c++;
  }
  middleRuns(A0, B0, x, y, aEnd - x, bEnd - y, inA, inB, runs);
}

/** Pieces with at most this many lines in all are searched without the first pass or the bound. */
const SMALL = 4096;

// Buffers reused across pieces and cases.
let pa = new Int32Array(1 << 12);
let pb = new Int32Array(1 << 12);
let pfa = new Int32Array(1 << 12);
let pfb = new Int32Array(1 << 12);
let rowBase = new Int32Array(1 << 12);
let rowLo = new Int32Array(1 << 12);
let rowHi = new Int32Array(1 << 12);
const grow = (arr, size) => {
  if (size <= arr.length) return arr;
  let cap = arr.length;
  while (cap < size) cap *= 2;
  return new Int32Array(cap);
};

/** The script of a[alo .. alo + N) into b[blo .. blo + M) by the reference's search, pushed onto runs in order. */
function middleRuns(A0, B0, alo, blo, N, M, inA, inB, runs) {
  if (N === 0 && M === 0) return;
  // The lines with a guard after each (values no line has), so a snake stops at either end by itself.
  pa = grow(pa, N + 1);
  pb = grow(pb, M + 1);
  const a = pa;
  const b = pb;
  for (let i = 0; i < N; i++) a[i] = A0[alo + i];
  a[N] = -1;
  for (let j = 0; j < M; j++) b[j] = B0[blo + j];
  b[M] = -2;

  let x0 = 0;
  while (a[x0] === b[x0]) x0++;
  if (x0 === N && x0 === M) {
    runs.push(KEEP, x0);
    return;
  }
  const small = N + M <= SMALL;
  // fa[x]: old lines from x on that occur nowhere in the new text; fb[y] the same for new lines.
  pfa = grow(pfa, N + 1);
  pfb = grow(pfb, M + 1);
  const fa = pfa;
  const fb = pfb;
  let Dup = N + M;
  if (!small) {
    fa[N] = 0;
    for (let i = N - 1; i >= 0; i--) fa[i] = fa[i + 1] + (inB[a[i]] === 0 ? 1 : 0);
    fb[M] = 0;
    for (let j = M - 1; j >= 0; j--) fb[j] = fb[j + 1] + (inA[b[j]] === 0 ? 1 : 0);
    Dup = beamLength(a, b, N, M, x0);
  }

  // Rows: row d stores k = klo[d], klo[d] + 2, .. khi[d] at base[d] + 1 + i, with a -1 guard before and after.
  rowBase = grow(rowBase, Dup + 2);
  rowLo = grow(rowLo, Dup + 2);
  rowHi = grow(rowHi, Dup + 2);
  const base = rowBase;
  const klo = rowLo;
  const khi = rowHi;
  ensure(3);
  hist[0] = -1;
  hist[1] = x0;
  hist[2] = -1;
  base[0] = 0;
  klo[0] = 0;
  khi[0] = 0;
  let next = 3;
  let t0 = 0; // kept range of the row before
  let t1 = 0;
  let D = -1;
  let endK = 0;
  for (let d = 1; d <= Dup; d++) {
    const lo = t0 - 1;
    const hi = t1 + 1;
    const cnt = ((hi - lo) >> 1) + 1;
    ensure(next + cnt + 2);
    const h = hist;
    const pb = base[d - 1];
    const plo = klo[d - 1];
    const row = next;
    base[d] = row;
    klo[d] = lo;
    khi[d] = hi;
    h[row] = -1;
    h[row + 1 + cnt] = -1;
    next = row + cnt + 2;
    // Entry of k - 1 in the row before: pb + 1 + ((k - 1 - plo) >> 1); k + 1 is the one after it.
    let pi = pb + 1 + ((lo - 1 - plo) >> 1);
    let n0 = -1;
    let n1 = -1;
    for (let i = 0, k = lo; i < cnt; i++, k += 2, pi++) {
      const rem = h[pi];
      const add = h[pi + 1];
      const byDel = rem >= 0 && rem < N ? rem + 1 : -2;
      const byIns = add >= 0 && add - k - 1 < M ? add : -2;
      if (byDel === -2 && byIns === -2) {
        h[row + 1 + i] = -1;
        continue;
      }
      let x = byDel >= byIns ? byDel : byIns;
      let y = x - k;
      while (a[x] === b[y]) {
        x++;
        y++;
      }
      if (x === N && y === M) {
        h[row + 1 + i] = x;
        D = d;
        endK = k;
        break;
      }
      if (!small) {
        const A = N - x - fa[x];
        const B = M - y - fb[y];
        if (d + (N - x) + (M - y) - 2 * (A < B ? A : B) > Dup) {
          h[row + 1 + i] = -1;
          continue;
        }
      }
      h[row + 1 + i] = x;
      if (n0 < 0) n0 = i;
      n1 = i;
    }
    if (D >= 0) break;
    if (n0 < 0) throw new Error('makefun-diff: every path was pruned');
    t0 = lo + 2 * n0;
    t1 = lo + 2 * n1;
  }
  if (D < 0) throw new Error('makefun-diff: the search ended without reaching both ends');

  // Read the script back from (D, endK): each row's choice made again from the row before it.
  const valueAt = (d, k) => (k < klo[d] || k > khi[d] ? -1 : hist[base[d] + 1 + ((k - klo[d]) >> 1)]);
  const rev = [];
  let k = endK;
  for (let d = D; d >= 1; d--) {
    const xe = valueAt(d, k);
    const rem = valueAt(d - 1, k - 1);
    const add = valueAt(d - 1, k + 1);
    const byDel = rem >= 0 && rem < N ? rem + 1 : -2;
    const byIns = add >= 0 && add - k - 1 < M ? add : -2;
    if (byDel >= byIns) {
      if (xe > byDel) rev.push(KEEP, xe - byDel);
      rev.push(DEL, 1);
      k -= 1;
    } else {
      if (xe > byIns) rev.push(KEEP, xe - byIns);
      rev.push(INS, 1);
      k += 1;
    }
  }
  if (x0 > 0) rev.push(KEEP, x0);
  for (let r = rev.length - 2; r >= 0; r -= 2) runs.push(rev[r], rev[r + 1]);
}
