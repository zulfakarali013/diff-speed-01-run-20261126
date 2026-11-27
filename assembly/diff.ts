// assembly/diff.ts: the whole of one case, compiled to WebAssembly (AssemblyScript, built by build.sh into diff.wasm).
// It is the same rule and the same steps as the JavaScript modules beside it (lines.js, myers.js, patch.js), on raw
// memory: cases.json's bytes sit in linear memory once, and each case's patch is written as a JSON string body.
//
//   cut + intern  lines end after each \n escape of the escaped JSON text; each line gets a small integer
//                 (JSON.stringify writes one string always as the same bytes, so equal bytes = equal lines)
//   edit script   common prefix and suffix, then cuts at long shared runs on a chain of once-only lines, then
//                 Myers's greedy search per piece (deletion wins ties, follow each snake fully), with a first beam
//                 pass giving a real script length as the cap and a fresh-line bound leaving out diagonals no
//                 shortest script can use (myers.js says why the answer cannot change)
//   patch         makefun-diff/1: header, hunks of 3 context lines, runs at most 6 kept lines apart share a hunk,
//                 deletions before insertions, a line with no final newline followed by %
//
// Memory is one bump region: the input first, then each case's arrays (reset after every case).

const BS: i32 = 92; // backslash
const NC: i32 = 110; // n
const UC: i32 = 117; // u

const KEEP: i32 = 0;
const DEL: i32 = 1;
const INS: i32 = 2;

// Timing for test builds only (asc --use TIMING=1); the shipped build compiles these calls away.
@external("env", "mark") declare function mark(phase: i32): void;
// @ts-ignore: a compile-time constant
const TIMING: bool = isDefined(TIMING_ON);
@inline function tick(phase: i32): void {
  if (TIMING) mark(phase);
}

// ---------------------------------------------------------------------------------------------------------- memory

let top: usize = 0;
let caseBase: usize = 0;

function ensure(end: usize): void {
  const have = (<usize>memory.size()) << 16;
  if (end > have) {
    const pages = <i32>((end - have + 0xffff) >> 16);
    if (memory.grow(pages) < 0) unreachable();
  }
}

/** bytes of fresh (not cleared) memory at the top of the region. */
function take(bytes: usize): usize {
  const p = (top + 15) & ~(<usize>15);
  top = p + bytes;
  ensure(top);
  return p;
}

@inline function ld(p: usize, i: i32): i32 {
  return load<i32>(p + ((<usize>i) << 2));
}
@inline function st(p: usize, i: i32, v: i32): void {
  store<i32>(p + ((<usize>i) << 2), v);
}

/** Room for the input (cases.json, len bytes); returns where to copy it. */
export function input(len: i32): usize {
  const p = (__heap_base + 15) & ~(<usize>15);
  top = p + <usize>len + 16;
  // Grow once, generously, before any work: untouched pages cost nothing, and each later grow would make the host
  // re-account the memory (and start garbage-collector work on other threads).
  ensure(top + (<usize>len) * 8 + (32 << 20));
  caseBase = top;
  inBase = p;
  return p;
}

// -------------------------------------------------------------------------------------------------- lines, intern

let tSlots: usize = 0; // open-addressing table of ids, -1 empty
let tMask: i32 = 0;
let tHash: usize = 0; // per id: hash, first byte, length, count in old, count in new
let tStart: usize = 0;
let tLen: usize = 0;
let tCa: usize = 0;
let tCb: usize = 0;
let tCount: i32 = 0;

function bytesEqual(a: usize, b: usize, len: i32): bool {
  let n = <usize>len;
  while (n >= 8) {
    if (load<u64>(a) != load<u64>(b)) return false;
    a += 8;
    b += 8;
    n -= 8;
  }
  while (n > 0) {
    if (load<u8>(a) != load<u8>(b)) return false;
    a++;
    b++;
    n--;
  }
  return true;
}

function rehash(): void {
  const size = (tMask + 1) << 1;
  const mask = size - 1;
  const slots = take((<usize>size) << 2);
  memory.fill(slots, 0xff, (<usize>size) << 2);
  for (let id = 0; id < tCount; id++) {
    let i = ld(tHash, id) & mask;
    while (ld(slots, i) >= 0) i = (i + 1) & mask;
    st(slots, i, id);
  }
  tSlots = slots;
  tMask = mask;
}

function lineId(s: usize, e: usize, inOld: bool): i32 {
  const len = <i32>(e - s);
  let h: u32 = (<u32>(len + 1)) * 0x9e3779b1;
  if (len >= 16) {
    h = (h ^ load<u32>(s)) * 0x85ebca6b;
    h = (h ^ load<u32>(s + 4)) * 0xc2b2ae35;
    h = (h ^ load<u32>(e - 8)) * 0x85ebca6b;
    h = (h ^ load<u32>(e - 4)) * 0xc2b2ae35;
    const mid = s + ((<usize>len) >> 1);
    h = (h ^ load<u32>(mid - 2)) * 0x27d4eb2f;
  } else {
    for (let p = s; p < e; p++) h = (h ^ <u32>load<u8>(p)) * 0x01000193;
  }
  h ^= h >> 15;
  h *= 0x2c1b3c6d;
  h ^= h >> 12;
  const hv = <i32>h;
  let i = hv & tMask;
  while (true) {
    const id = ld(tSlots, i);
    if (id < 0) break;
    if (ld(tHash, id) == hv && ld(tLen, id) == len && bytesEqual(<usize>ld(tStart, id), s, len)) {
      if (inOld) st(tCa, id, ld(tCa, id) + 1);
      else st(tCb, id, ld(tCb, id) + 1);
      return id;
    }
    i = (i + 1) & tMask;
  }
  const id = tCount++;
  st(tHash, id, hv);
  st(tStart, id, <i32>s);
  st(tLen, id, len);
  st(tCa, id, inOld ? 1 : 0);
  st(tCb, id, inOld ? 0 : 1);
  st(tSlots, i, id);
  if (tCount * 2 > tMask) rehash();
  return id;
}

let lastBare: bool = false;

/** Cut [start, end) into lines: offsets into off (count + 1 entries), integers into ids; returns the count. */
function cut(start: usize, end: usize, off: usize, ids: usize, inOld: bool): i32 {
  const pat = i8x16.splat(<i8>BS);
  let count = 0;
  let lineStart = start;
  let p = start;
  while (p < end) {
    if (p + 16 <= end) {
      const m = i8x16.bitmask(i8x16.eq(v128.load(p), pat));
      if (m == 0) {
        p += 16;
        continue;
      }
      p += <usize>ctz(m);
    } else if (<i32>load<u8>(p) != BS) {
      p++;
      continue;
    }
    // p is at a backslash: one escape.
    const c = <i32>load<u8>(p + 1);
    if (c == NC) {
      const e = p + 2;
      st(off, count, <i32>lineStart);
      st(ids, count, lineId(lineStart, e, inOld));
      count++;
      lineStart = e;
      p = e;
    } else {
      p += c == UC ? 6 : 2;
    }
  }
  lastBare = lineStart < end;
  if (lastBare) {
    st(off, count, <i32>lineStart);
    st(ids, count, lineId(lineStart, end, inOld));
    count++;
  }
  st(off, count, <i32>end);
  return count;
}

// ------------------------------------------------------------------------------------------------------ the search

let A0: usize = 0; // the whole texts' line integers
let B0: usize = 0;
let runs: usize = 0; // (kind, count) pairs
let nRuns: i32 = 0;

@inline function pushRun(kind: i32, count: i32): void {
  if (nRuns > 0 && ld(runs, 2 * nRuns - 2) == kind) {
    st(runs, 2 * nRuns - 1, ld(runs, 2 * nRuns - 1) + count);
  } else {
    st(runs, 2 * nRuns, kind);
    st(runs, 2 * nRuns + 1, count);
    nRuns++;
  }
}

const BEAM: i32 = 96;
const SMALL: i32 = 4096;
const RUN_MIN: i32 = 6;
const STRONG_MIN: i32 = 16;

/** Length of some real script of a into b (guarded), keeping only diagonals within BEAM of the furthest progress. */
function beamLength(a: usize, b: usize, N: i32, M: i32, x0: i32): i32 {
  const off = N + M + 2;
  const width = (<usize>(2 * off + 1)) << 2;
  let prev = take(width);
  let cur = take(width);
  st(prev, off, x0);
  let plo = 0;
  let phi = 0;
  let best = 2 * x0;
  for (let d = 1; ; d++) {
    const limit = best - BEAM;
    let nbest = -1;
    let lo = 0x7fffffff;
    let hi = -0x7fffffff;
    for (let k = plo - 1; k <= phi + 1; k += 2) {
      const rem = k - 1 >= plo ? ld(prev, off + k - 1) : -1;
      const add = k + 1 <= phi ? ld(prev, off + k + 1) : -1;
      const byDel = rem >= 0 && rem < N ? rem + 1 : -2;
      const byIns = add >= 0 && add - k - 1 < M ? add : -2;
      if (byDel == -2 && byIns == -2) {
        st(cur, off + k, -1);
        continue;
      }
      let x = byDel >= byIns ? byDel : byIns;
      let y = x - k;
      while (ld(a, x) == ld(b, y)) {
        x++;
        y++;
      }
      if (x == N && y == M) return d;
      const f = x + x - k;
      if (f < limit) {
        st(cur, off + k, -1);
        continue;
      }
      st(cur, off + k, x);
      if (f > nbest) nbest = f;
      if (k < lo) lo = k;
      hi = k;
    }
    best = nbest;
    plo = lo;
    phi = hi;
    const t = prev;
    prev = cur;
    cur = t;
  }
  return N + M; // never reached: the loop returns once a path reaches both ends
}

/** The reference's script of A0[alo, alo + N) into B0[blo, blo + M), appended to runs. */
function middleRuns(alo: i32, blo: i32, N: i32, M: i32): void {
  if (N == 0 && M == 0) return;
  const mark = top;
  const a = take((<usize>(N + 1)) << 2);
  const b = take((<usize>(M + 1)) << 2);
  memory.copy(a, A0 + ((<usize>alo) << 2), (<usize>N) << 2);
  st(a, N, -1);
  memory.copy(b, B0 + ((<usize>blo) << 2), (<usize>M) << 2);
  st(b, M, -2);

  let x0 = 0;
  while (ld(a, x0) == ld(b, x0)) x0++;
  if (x0 == N && x0 == M) {
    pushRun(KEEP, x0);
    top = mark;
    return;
  }
  const small = N + M <= SMALL;
  let fa: usize = 0;
  let fb: usize = 0;
  let Dup = N + M;
  if (!small) {
    fa = take((<usize>(N + 1)) << 2);
    fb = take((<usize>(M + 1)) << 2);
    st(fa, N, 0);
    for (let i = N - 1; i >= 0; i--) st(fa, i, ld(fa, i + 1) + (ld(tCb, ld(a, i)) == 0 ? 1 : 0));
    st(fb, M, 0);
    for (let j = M - 1; j >= 0; j--) st(fb, j, ld(fb, j + 1) + (ld(tCa, ld(b, j)) == 0 ? 1 : 0));
    const beamMark = top;
    Dup = beamLength(a, b, N, M, x0);
    top = beamMark;
  }

  const base = take((<usize>(Dup + 2)) << 2);
  const klo = take((<usize>(Dup + 2)) << 2);
  const khi = take((<usize>(Dup + 2)) << 2);
  // Rows: row d holds k = klo[d], klo[d] + 2, .. khi[d] at hist[base[d] + 1 + i], with a -1 guard on each side.
  const hist = take(64);
  let next = 3;
  st(hist, 0, -1);
  st(hist, 1, x0);
  st(hist, 2, -1);
  st(base, 0, 0);
  st(klo, 0, 0);
  st(khi, 0, 0);
  let t0 = 0;
  let t1 = 0;
  let D = -1;
  let endK = 0;
  for (let d = 1; d <= Dup; d++) {
    const lo = t0 - 1;
    const hi = t1 + 1;
    const cnt = ((hi - lo) >> 1) + 1;
    const row = next;
    next = row + cnt + 2;
    top = hist + ((<usize>next) << 2);
    ensure(top);
    const pbase = ld(base, d - 1);
    const plo = ld(klo, d - 1);
    st(base, d, row);
    st(klo, d, lo);
    st(khi, d, hi);
    st(hist, row, -1);
    st(hist, row + 1 + cnt, -1);
    let pi = pbase + 1 + ((lo - 1 - plo) >> 1);
    let n0 = -1;
    let n1 = -1;
    let k = lo;
    for (let i = 0; i < cnt; i++) {
      const rem = ld(hist, pi);
      const add = ld(hist, pi + 1);
      pi++;
      const byDel = rem >= 0 && rem < N ? rem + 1 : -2;
      const byIns = add >= 0 && add - k - 1 < M ? add : -2;
      if (byDel == -2 && byIns == -2) {
        st(hist, row + 1 + i, -1);
        k += 2;
        continue;
      }
      let x = byDel >= byIns ? byDel : byIns;
      let y = x - k;
      while (ld(a, x) == ld(b, y)) {
        x++;
        y++;
      }
      if (x == N && y == M) {
        st(hist, row + 1 + i, x);
        D = d;
        endK = k;
        break;
      }
      if (!small) {
        const A = N - x - ld(fa, x);
        const B = M - y - ld(fb, y);
        if (d + (N - x) + (M - y) - 2 * (A < B ? A : B) > Dup) {
          st(hist, row + 1 + i, -1);
          k += 2;
          continue;
        }
      }
      st(hist, row + 1 + i, x);
      if (n0 < 0) n0 = i;
      n1 = i;
      k += 2;
    }
    if (D >= 0) break;
    if (n0 < 0) unreachable();
    t0 = lo + 2 * n0;
    t1 = lo + 2 * n1;
  }
  if (D < 0) unreachable();
  tick(100 + (next >> 10)); // test builds: history size, in units of 1,024 entries

  // Read the script back from (D, endK), each row's choice made again from the row before; reversed into rev.
  const rev = take((<usize>(4 * D + 4)) << 2);
  let nr = 0;
  let k = endK;
  for (let d = D; d >= 1; d--) {
    const xe = valueAt(hist, base, klo, khi, d, k);
    const rem = valueAt(hist, base, klo, khi, d - 1, k - 1);
    const add = valueAt(hist, base, klo, khi, d - 1, k + 1);
    const byDel = rem >= 0 && rem < N ? rem + 1 : -2;
    const byIns = add >= 0 && add - k - 1 < M ? add : -2;
    if (byDel >= byIns) {
      if (xe > byDel) {
        st(rev, nr++, KEEP);
        st(rev, nr++, xe - byDel);
      }
      st(rev, nr++, DEL);
      st(rev, nr++, 1);
      k -= 1;
    } else {
      if (xe > byIns) {
        st(rev, nr++, KEEP);
        st(rev, nr++, xe - byIns);
      }
      st(rev, nr++, INS);
      st(rev, nr++, 1);
      k += 1;
    }
  }
  if (x0 > 0) {
    st(rev, nr++, KEEP);
    st(rev, nr++, x0);
  }
  for (let r = nr - 2; r >= 0; r -= 2) pushRun(ld(rev, r), ld(rev, r + 1));
  top = mark;
}

@inline function valueAt(hist: usize, base: usize, klo: usize, khi: usize, d: i32, k: i32): i32 {
  const lo = ld(klo, d);
  if (k < lo || k > ld(khi, d)) return -1;
  return ld(hist, ld(base, d) + 1 + ((k - lo) >> 1));
}

@inline function onceBoth(v: i32): bool {
  return ld(tCa, v) == 1 && ld(tCb, v) == 1;
}

/** The middle A0[lo, lo + N) into B0[lo, lo + M), cut at long shared runs on a chain of once-only lines. */
function splitRuns(lo: i32, N: i32, M: i32): void {
  const mark = top;
  const posB = take((<usize>tCount) << 2);
  for (let j = lo; j < lo + M; j++) st(posB, ld(B0, j), j);
  const pi = take((<usize>(N + 1)) << 2);
  const pj = take((<usize>(N + 1)) << 2);
  let P = 0;
  for (let i = lo; i < lo + N; i++) {
    const v = ld(A0, i);
    if (onceBoth(v)) {
      st(pi, P, i);
      st(pj, P, ld(posB, v));
      P++;
    }
  }
  // The longest chain with j increasing (patience sorting).
  const tailIdx = take((<usize>(P + 1)) << 2);
  const prevIdx = take((<usize>(P + 1)) << 2);
  let len = 0;
  for (let p = 0; p < P; p++) {
    const j = ld(pj, p);
    let l = 0;
    let h = len;
    while (l < h) {
      const mid = (l + h) >> 1;
      if (ld(pj, ld(tailIdx, mid)) < j) l = mid + 1;
      else h = mid;
    }
    st(prevIdx, p, l > 0 ? ld(tailIdx, l - 1) : -1);
    st(tailIdx, l, p);
    if (l == len) len++;
  }
  const chain = take((<usize>(len + 1)) << 2);
  let c = len - 1;
  for (let p = len > 0 ? ld(tailIdx, len - 1) : -1; p >= 0; p = ld(prevIdx, p)) st(chain, c--, p);

  let x = lo;
  let y = lo;
  const aEnd = lo + N;
  const bEnd = lo + M;
  for (let q = 0; q < len; q++) {
    const i = ld(pi, ld(chain, q));
    const j = ld(pj, ld(chain, q));
    if (i < x || j < y) continue;
    let s = 0;
    while (i - s - 1 >= x && j - s - 1 >= y && ld(A0, i - s - 1) == ld(B0, j - s - 1)) s++;
    let e = 1;
    while (i + e < aEnd && j + e < bEnd && ld(A0, i + e) == ld(B0, j + e)) e++;
    let strong = 0;
    for (let r = i - s; r < i + e; r++) if (onceBoth(ld(A0, r))) strong++;
    if (s + e < RUN_MIN || strong < STRONG_MIN) {
      while (q + 1 < len && ld(pi, ld(chain, q + 1)) < i + e) q++;
      continue;
    }
    let want = strong >> 1;
    let cx = i - s;
    while (true) {
      if (onceBoth(ld(A0, cx))) {
        if (want == 0) break;
        want--;
      }
      cx++;
    }
    const cy = cx - i + j;
    middleRuns(x, y, cx - x, cy - y);
    x = cx;
    y = cy;
    while (q + 1 < len && ld(pi, ld(chain, q + 1)) < i + e) q++;
  }
  middleRuns(x, y, aEnd - x, bEnd - y);
  top = mark;
}

// ------------------------------------------------------------------------------------------------------- the patch

let out: usize = 0;
let op: usize = 0;

@inline function put(c: i32): void {
  store<u8>(op, <u8>c);
  op++;
}

function putNum(v: i32): void {
  if (v == 0) {
    put(48);
    return;
  }
  let digits = 0;
  let t = v;
  while (t > 0) {
    digits++;
    t /= 10;
  }
  let q = op + <usize>digits;
  op = q;
  while (v > 0) {
    q--;
    store<u8>(q, <u8>(48 + (v % 10)));
    v /= 10;
  }
}

function putStr(s: string): void {
  for (let i = 0; i < s.length; i++) put(s.charCodeAt(i));
}

@inline function putNewline(): void {
  put(BS);
  put(NC);
}

function putLine(mark: i32, off: usize, i: i32, bare: bool): void {
  put(mark);
  const s = <usize>ld(off, i);
  const e = <usize>ld(off, i + 1);
  memory.copy(op, s, e - s);
  op += e - s;
  if (bare) {
    putNewline();
    put(37);
    putNewline();
  }
}

/** Solve one case: the old text's escaped body at [aS, aE), the new one's at [bS, bE). Returns the patch length;
 * the patch (a JSON string body) is at outPtr(). */
export function solve(aS: i32, aE: i32, bS: i32, bE: i32): i32 {
  top = caseBase;
  const aBytes = aE - aS;
  const bBytes = bE - bS;
  // Arrays are laid out for the largest case of the input (runAll sets gA, gB), so every case touches the same
  // memory pages: fresh pages are the dearest thing here.
  const capA = gA > aBytes ? gA : aBytes;
  const capB = gB > bBytes ? gB : bBytes;
  const maxA = (capA >> 1) + 2;
  const maxB = (capB >> 1) + 2;
  const maxIds = maxA + maxB;
  tHash = take((<usize>maxIds) << 2);
  tStart = take((<usize>maxIds) << 2);
  tLen = take((<usize>maxIds) << 2);
  tCa = take((<usize>maxIds) << 2);
  tCb = take((<usize>maxIds) << 2);
  // Slots for about one line in 40 bytes (a line here is ~35 bytes); the table doubles if it gets half full.
  let size = 4096;
  while (size < ((capA + capB) / 20)) size <<= 1;
  tMask = size - 1;
  tSlots = take((<usize>size) << 2);
  memory.fill(tSlots, 0xff, (<usize>size) << 2);
  tCount = 0;

  const aOff = take((<usize>(maxA + 1)) << 2);
  const bOff = take((<usize>(maxB + 1)) << 2);
  A0 = take((<usize>maxA) << 2);
  B0 = take((<usize>maxB) << 2);
  tick(0);
  const n = cut(<usize>aS, <usize>aE, aOff, A0, true);
  const aBare = lastBare;
  const m = cut(<usize>bS, <usize>bE, bOff, B0, false);
  const bBare = lastBare;
  tick(1);

  // The script.
  runs = take((<usize>(2 * (n + m) + 8)) << 2);
  nRuns = 0;
  let prefix = 0;
  while (prefix < n && prefix < m && ld(A0, prefix) == ld(B0, prefix)) prefix++;
  let suffix = 0;
  while (suffix < n - prefix && suffix < m - prefix && ld(A0, n - 1 - suffix) == ld(B0, m - 1 - suffix)) suffix++;
  const N = n - prefix - suffix;
  const M = m - prefix - suffix;
  if (prefix > 0) pushRun(KEEP, prefix);
  if (N > 0 || M > 0) splitRuns(prefix, N, M);
  if (suffix > 0) pushRun(KEEP, suffix);
  tick(2);

  // The change runs (o, p, dels, ins), each between kept lines.
  const cap = nRuns + 1;
  const co = take((<usize>cap) << 2);
  const cp = take((<usize>cap) << 2);
  const cd = take((<usize>cap) << 2);
  const ci = take((<usize>cap) << 2);
  let nc = 0;
  let o = 0;
  let p = 0;
  let deleted = 0;
  let inserted = 0;
  let open = false;
  for (let r = 0; r < nRuns; r++) {
    const kind = ld(runs, 2 * r);
    const count = ld(runs, 2 * r + 1);
    if (kind == KEEP) {
      o += count;
      p += count;
      open = false;
      continue;
    }
    if (!open) {
      st(co, nc, o);
      st(cp, nc, p);
      st(cd, nc, 0);
      st(ci, nc, 0);
      nc++;
      open = true;
    }
    if (kind == DEL) {
      st(cd, nc - 1, ld(cd, nc - 1) + count);
      o += count;
      deleted += count;
    } else {
      st(ci, nc - 1, ld(ci, nc - 1) + count);
      p += count;
      inserted += count;
    }
  }
  // Hunks: change runs at most 2 * 3 kept lines apart share one; hs[h] is hunk h's first change run.
  const hs = take((<usize>(nc + 1)) << 2);
  let nh = 0;
  for (let c = 0; c < nc; c++) {
    if (c > 0 && ld(co, c) - (ld(co, c - 1) + ld(cd, c - 1)) <= 6) continue;
    st(hs, nh++, c);
  }
  st(hs, nh, nc);

  // Room: every line is written at most once (kept and deleted lines from the old text, inserted from the new), each
  // with its mark and at most 5 bytes more, plus the header and the hunk headers.
  out = direct != 0 ? direct : take(<usize>(aBytes + bBytes) + 8 * (<usize>(n + m)) + 64 * (<usize>(nh + 1)) + 256);
  op = out;
  putStr('makefun-diff/1 old=');
  putNum(n);
  putStr(' new=');
  putNum(m);
  putStr(' hunks=');
  putNum(nh);
  putStr(' deleted=');
  putNum(deleted);
  putStr(' inserted=');
  putNum(inserted);
  putNewline();

  const aLast = aBare ? n - 1 : -1;
  const bLast = bBare ? m - 1 : -1;
  for (let h = 0; h < nh; h++) {
    const first = ld(hs, h);
    const last = ld(hs, h + 1) - 1;
    const cof = ld(co, first);
    const oldStart = cof - 3 > 0 ? cof - 3 : 0;
    const newStart = ld(cp, first) - (cof - oldStart);
    const lastEnd = ld(co, last) + ld(cd, last);
    const rest = n - lastEnd;
    const after = rest < 3 ? rest : 3;
    const oldEnd = lastEnd + after;
    const newEnd = ld(cp, last) + ld(ci, last) + after;
    put(64); // @
    put(32);
    putNum(oldStart + 1);
    put(32);
    putNum(oldEnd - oldStart);
    put(32);
    putNum(newStart + 1);
    put(32);
    putNum(newEnd - newStart);
    putNewline();
    let at = oldStart;
    for (let c = first; c <= last; c++) {
      const oc = ld(co, c);
      for (; at < oc; at++) putLine(61, aOff, at, at == aLast); // =
      const dc = ld(cd, c);
      for (let i = 0; i < dc; i++) putLine(45, aOff, oc + i, oc + i == aLast); // -
      const pc = ld(cp, c);
      const ic = ld(ci, c);
      for (let i = 0; i < ic; i++) putLine(43, bOff, pc + i, pc + i == bLast); // +
      at = oc + dc;
    }
    for (; at < oldEnd; at++) putLine(61, aOff, at, at == aLast);
  }
  tick(3);
  return <i32>(op - out);
}

/** Where the last solve() wrote its patch. */
export function outPtr(): usize {
  return out;
}

// --------------------------------------------------------------------------------------------- the whole cases.json

// The input's bytes [inBase, inEnd); a JSON walker over them that finds each case's input.old and input.new string
// bodies (still escaped), the same way json-raw.js does it in JavaScript.
let inBase: usize = 0;
let inEnd: usize = 0;
let wp: usize = 0;

function ws(): void {
  while (wp < inEnd) {
    const c = <i32>load<u8>(wp);
    if (c == 32 || c == 10 || c == 13 || c == 9) wp++;
    else break;
  }
}

let sS: usize = 0;
let sE: usize = 0;

/** The string at wp: body [sS, sE); wp moves past its closing quote. */
function str(): void {
  if (<i32>load<u8>(wp) != 34) unreachable();
  const start = wp + 1;
  let p = start;
  const quote = i8x16.splat(34);
  while (true) {
    // The next quote: 16 bytes at a time.
    while (p + 16 <= inEnd) {
      const m = i8x16.bitmask(i8x16.eq(v128.load(p), quote));
      if (m != 0) {
        p += <usize>ctz(m);
        break;
      }
      p += 16;
    }
    while (p < inEnd && <i32>load<u8>(p) != 34) p++;
    if (p >= inEnd) unreachable();
    // It closes the string unless an odd run of backslashes escapes it.
    let s = p;
    while (s > start && <i32>load<u8>(s - 1) == BS) s--;
    if (((p - s) & 1) == 0) {
      sS = start;
      sE = p;
      wp = p + 1;
      return;
    }
    p++;
  }
}

/** Skip any value at wp. */
function skip(): void {
  ws();
  const c = <i32>load<u8>(wp);
  if (c == 34) {
    str();
  } else if (c == 123 || c == 91) {
    const close = c == 123 ? 125 : 93;
    wp++;
    ws();
    if (<i32>load<u8>(wp) == close) {
      wp++;
      return;
    }
    while (true) {
      if (c == 123) {
        ws();
        str();
        ws();
        wp++; // :
      }
      skip();
      ws();
      const d = <i32>load<u8>(wp++);
      if (d == close) return;
    }
  } else {
    while (wp < inEnd) {
      const d = <i32>load<u8>(wp);
      if (d == 44 || d == 125 || d == 93 || d == 32 || d == 10 || d == 13 || d == 9) break;
      wp++;
    }
  }
}

/** The key [sS, sE) is the given ASCII word. */
function keyIs(word: string): bool {
  if (<i32>(sE - sS) != word.length) return false;
  for (let i = 0; i < word.length; i++) if (<i32>load<u8>(sS + <usize>i) != word.charCodeAt(i)) return false;
  return true;
}

let cOldS: usize = 0;
let cOldE: usize = 0;
let cNewS: usize = 0;
let cNewE: usize = 0;

/** The object at wp is a case's input: keep its old and new strings. */
function inputObject(): void {
  ws();
  if (<i32>load<u8>(wp) != 123) unreachable();
  wp++;
  ws();
  if (<i32>load<u8>(wp) == 125) {
    wp++;
    return;
  }
  while (true) {
    ws();
    str();
    const isOld = keyIs('old');
    const isNew = !isOld && keyIs('new');
    ws();
    wp++; // :
    ws();
    if (isOld || isNew) {
      if (<i32>load<u8>(wp) != 34) unreachable();
      str();
      if (isOld) {
        cOldS = sS;
        cOldE = sE;
      } else {
        cNewS = sS;
        cNewE = sE;
      }
    } else skip();
    ws();
    if (<i32>load<u8>(wp++) == 125) return;
  }
}

/** One case object at wp. */
function caseObject(): void {
  ws();
  if (<i32>load<u8>(wp) != 123) unreachable();
  wp++;
  ws();
  if (<i32>load<u8>(wp) == 125) {
    wp++;
    return;
  }
  while (true) {
    ws();
    str();
    const isInput = keyIs('input');
    ws();
    wp++; // :
    if (isInput) inputObject();
    else skip();
    ws();
    if (<i32>load<u8>(wp++) == 125) return;
  }
}

let allOut: usize = 0;
let gA: i32 = 0; // the largest old and new text of the input, in bytes (0 when solve is called on its own)
let gB: i32 = 0;
let direct: usize = 0; // where solve writes its patch (0: a buffer of its own)

/** Answer every case of the input (len bytes at input(len)'s place): answers.json's bytes, returned as their
 * length, at outPtr(). */
export function runAll(len: i32): i32 {
  inEnd = inBase + <usize>len;
  wp = inBase;
  // First pass: every case's two texts, and the largest of each.
  const spans = top;
  let nCases = 0;
  gA = 0;
  gB = 0;
  ws();
  if (<i32>load<u8>(wp) != 91) unreachable();
  wp++;
  ws();
  if (<i32>load<u8>(wp) == 93) wp++;
  else {
    while (true) {
      cOldS = 0;
      cNewS = 0;
      caseObject();
      if (cOldS == 0 || cNewS == 0) unreachable();
      const at = spans + (<usize>nCases) * 16;
      ensure(at + 16);
      store<u32>(at, <u32>cOldS);
      store<u32>(at + 4, <u32>cOldE);
      store<u32>(at + 8, <u32>cNewS);
      store<u32>(at + 12, <u32>cNewE);
      nCases++;
      const ab = <i32>(cOldE - cOldS);
      const bb = <i32>(cNewE - cNewS);
      if (ab > gA) gA = ab;
      if (bb > gB) gB = bb;
      ws();
      if (<i32>load<u8>(wp++) == 93) break;
    }
  }
  top = spans + (<usize>nCases) * 16;
  // The output's room: each patch is at most its texts' bytes plus 8 bytes a line and 64 a hunk (solve's bound),
  // and a case has at most bytes / 2 + 1 lines a text; the answers sit below the per-case region, and each patch is
  // written straight into its place there.
  const room = (<usize>len) * 6 + 4096;
  allOut = (top + 15) & ~(<usize>15);
  top = allOut + room;
  ensure(top);
  caseBase = (top + 15) & ~(<usize>15);
  let q = allOut;
  store<u8>(q++, 91); // [
  for (let c = 0; c < nCases; c++) {
    if (c > 0) store<u8>(q++, 44); // ,
    store<u8>(q++, 34);
    const at = spans + (<usize>c) * 16;
    direct = q;
    q += <usize>solve(load<i32>(at), load<i32>(at + 4), load<i32>(at + 8), load<i32>(at + 12));
    store<u8>(q++, 34);
  }
  direct = 0;
  gA = 0;
  gB = 0;
  store<u8>(q++, 93); // ]
  out = allOut;
  return <i32>(q - allOut);
}
