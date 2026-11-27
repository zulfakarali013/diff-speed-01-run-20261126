// lines.js: cut two texts into lines and give every distinct line one small integer, working on their escaped JSON
// string bodies (the bytes between the quotes in cases.json) without decoding them.
//
// Why escaped bytes are exact: the cases are written by JSON.stringify, which writes one string always as the same
// bytes, so two lines are the same code units exactly when their escaped bytes are the same, and a "\n" in a text is
// always the two bytes \ n. A line ends after every \n escape; a last line with no \n is a line too.
//
// tokenize(buf, aStart, aEnd, bStart, bEnd) returns
//   { buf, aOff, bOff, a, b, n, m, ca, cb, inA, inB, aBare, bBare }:
//   aOff[i] .. aOff[i + 1] are old line i's bytes (aOff has n + 1 entries), the same for bOff;
//   a[i], b[j] the lines' integers; ca[id] / cb[id] how often the line occurs in the old / new text, and
//   inA / inB the same counts (read as "occurs at all");
//   aBare / bBare true when that text's last line has no final newline.
//
// One pass per text: the bytes are scanned for backslashes; at each \n escape the line just ended is hashed from its
// length and up to 8 bytes at each end, and looked up in an open-addressing table keyed by that hash.

const BACKSLASH = 92;
const N_CHAR = 110; // 'n'
const U_CHAR = 117; // 'u'

/** The interning table, shared by both texts of a case. */
class Table {
  constructor(buf, expected) {
    this.buf = buf;
    let size = 1024;
    while (size < expected * 2) size *= 2;
    this.mask = size - 1;
    this.slots = new Int32Array(size).fill(-1);
    this.hashes = new Int32Array(expected + 2);
    this.starts = new Int32Array(expected + 2);
    this.lens = new Int32Array(expected + 2);
    this.count = 0;
  }

  /** The integer of line buf[s, e). */
  id(s, e) {
    const buf = this.buf;
    const len = e - s;
    let h = Math.imul(len + 1, 0x9e3779b1);
    if (len >= 16) {
      h = Math.imul(h ^ (buf[s] | (buf[s + 1] << 8) | (buf[s + 2] << 16) | (buf[s + 3] << 24)), 0x85ebca6b);
      h = Math.imul(h ^ (buf[s + 4] | (buf[s + 5] << 8) | (buf[s + 6] << 16) | (buf[s + 7] << 24)), 0xc2b2ae35);
      h = Math.imul(h ^ (buf[e - 8] | (buf[e - 7] << 8) | (buf[e - 6] << 16) | (buf[e - 5] << 24)), 0x85ebca6b);
      h = Math.imul(h ^ (buf[e - 4] | (buf[e - 3] << 8) | (buf[e - 2] << 16) | (buf[e - 1] << 24)), 0xc2b2ae35);
      const mid = s + (len >> 1);
      h = Math.imul(h ^ (buf[mid - 2] | (buf[mid - 1] << 8) | (buf[mid] << 16) | (buf[mid + 1] << 24)), 0x27d4eb2f);
    } else {
      for (let p = s; p < e; p++) h = Math.imul(h ^ buf[p], 0x01000193);
    }
    h ^= h >>> 15;
    h = Math.imul(h, 0x2c1b3c6d);
    h ^= h >>> 12;
    const mask = this.mask;
    const slots = this.slots;
    const hashes = this.hashes;
    let i = h & mask;
    for (;;) {
      const id = slots[i];
      if (id < 0) break;
      if (hashes[id] === h && this.lens[id] === len) {
        let o = this.starts[id];
        let p = s;
        while (p < e && buf[p] === buf[o]) {
          p++;
          o++;
        }
        if (p === e) return id;
      }
      i = (i + 1) & mask;
    }
    const id = this.count++;
    if (id >= this.hashes.length) this.grow();
    this.hashes[id] = h;
    this.starts[id] = s;
    this.lens[id] = len;
    this.slots[i] = id;
    if (this.count * 2 > this.mask) this.rehash();
    return id;
  }

  grow() {
    const cap = this.hashes.length * 2;
    for (const k of ['hashes', 'starts', 'lens']) {
      const g = new Int32Array(cap);
      g.set(this[k]);
      this[k] = g;
    }
  }

  rehash() {
    const size = (this.mask + 1) * 2;
    const mask = size - 1;
    const slots = new Int32Array(size).fill(-1);
    for (let id = 0; id < this.count; id++) {
      let i = this.hashes[id] & mask;
      while (slots[i] >= 0) i = (i + 1) & mask;
      slots[i] = id;
    }
    this.mask = mask;
    this.slots = slots;
  }
}

/** Cut buf[start, end) into lines: their offsets (count + 1 entries) and integers, and whether the last is bare. */
function cut(buf, start, end, table) {
  let cap = ((end - start) >> 4) + 64;
  let off = new Int32Array(cap + 2);
  let ids = new Int32Array(cap + 1);
  let count = 0;
  let lineStart = start;
  let p = start;
  while (p < end) {
    if (buf[p] !== BACKSLASH) {
      p++;
      continue;
    }
    const c = buf[p + 1];
    if (c === N_CHAR) {
      const e = p + 2;
      if (count >= cap) {
        cap *= 2;
        const g = new Int32Array(cap + 2);
        g.set(off);
        off = g;
        const gi = new Int32Array(cap + 1);
        gi.set(ids);
        ids = gi;
      }
      off[count] = lineStart;
      ids[count] = table.id(lineStart, e);
      count++;
      lineStart = e;
      p = e;
    } else {
      p += c === U_CHAR ? 6 : 2;
    }
  }
  const bare = lineStart < end;
  if (bare) {
    off[count] = lineStart;
    ids[count] = table.id(lineStart, end);
    count++;
  }
  off[count] = end;
  return { off: off.subarray(0, count + 1), ids: ids.subarray(0, count), bare };
}

/** Lines a text of these bytes can hold at most: every line takes at least the two bytes of its \n escape. */
const maxLinesOf = (start, end) => ((end - start) >> 1) + 1;

export function tokenize(buf, aStart, aEnd, bStart, bEnd) {
  // A first guess at the distinct lines (the table grows when there are more): lines average far more than 8 bytes.
  const table = new Table(buf, ((aEnd - aStart + bEnd - bStart) >> 4) + 1024);
  const A = cut(buf, aStart, aEnd, table);
  const B = cut(buf, bStart, bEnd, table);
  const n = A.ids.length;
  const m = B.ids.length;
  const ids = table.count;
  const ca = new Int32Array(ids);
  const cb = new Int32Array(ids);
  const a = A.ids;
  const b = B.ids;
  for (let i = 0; i < n; i++) ca[a[i]]++;
  for (let j = 0; j < m; j++) cb[b[j]]++;
  return { buf, aOff: A.off, bOff: B.off, a, b, n, m, ca, cb, inA: ca, inB: cb, aBare: A.bare, bBare: B.bare };
}
