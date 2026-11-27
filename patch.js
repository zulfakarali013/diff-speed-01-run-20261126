// patch.js: make.fun's own patch (makefun-diff/1) of an edit script, written straight into a byte buffer as the body
// of a JSON string (the lines are copied as the escaped bytes they came in, lines.js).
//
// Header "makefun-diff/1 old=N new=M hunks=H deleted=D inserted=I", then each hunk "@ os ol ns nl" and one line per
// line it covers: "=" kept, "-" deleted, "+" inserted. A change run lists its deletions before its insertions; a hunk
// shows up to 3 kept lines before and after each run, and runs at most 6 kept lines apart share a hunk. A line with no
// final newline is written with one and followed by "%". In the JSON body a newline is the two bytes \ n.

const CONTEXT = 3;
const BACKSLASH = 92;
const N_CHAR = 110;

/** A growable byte buffer. */
export class Out {
  constructor(size) {
    this.buf = Buffer.allocUnsafe(size);
    this.pos = 0;
  }
  room(extra) {
    if (this.pos + extra > this.buf.length) {
      let cap = this.buf.length * 2;
      while (cap < this.pos + extra) cap *= 2;
      const g = Buffer.allocUnsafe(cap);
      this.buf.copy(g, 0, 0, this.pos);
      this.buf = g;
    }
  }
  ascii(s) {
    this.room(s.length);
    this.pos += this.buf.latin1Write(s, this.pos);
  }
  byte(c) {
    this.room(1);
    this.buf[this.pos++] = c;
  }
}

/**
 * Write the patch of tokenized texts t (lines.js) with runs (myers.js: (kind, count) pairs, 0 keep, 1 delete,
 * 2 insert) into out, as a JSON string body.
 */
export function writePatch(t, runs, out) {
  const { buf, aOff, bOff, n, m } = t;
  // The index of a text's last line when it has no final newline, else -1.
  const aLast = t.aBare ? n - 1 : -1;
  const bLast = t.bBare ? m - 1 : -1;

  // The change runs: (o, p, dels, ins) at old line o and new line p, each between two kept lines.
  const cap = (runs.length >> 1) + 1;
  const co = new Int32Array(cap);
  const cp = new Int32Array(cap);
  const cd = new Int32Array(cap);
  const ci = new Int32Array(cap);
  let nc = 0;
  let o = 0;
  let p = 0;
  let deleted = 0;
  let inserted = 0;
  let open = false;
  for (let r = 0; r < runs.length; r += 2) {
    const kind = runs[r];
    const count = runs[r + 1];
    if (kind === 0) {
      o += count;
      p += count;
      open = false;
      continue;
    }
    if (!open) {
      co[nc] = o;
      cp[nc] = p;
      cd[nc] = 0;
      ci[nc] = 0;
      nc++;
      open = true;
    }
    if (kind === 1) {
      cd[nc - 1] += count;
      o += count;
      deleted += count;
    } else {
      ci[nc - 1] += count;
      p += count;
      inserted += count;
    }
  }

  // The hunks: runs at most 2 * CONTEXT kept lines apart share one. hs[h] is the first change of hunk h.
  const hs = new Int32Array(nc + 1);
  let nh = 0;
  for (let c = 0; c < nc; c++) {
    if (c > 0 && co[c] - (co[c - 1] + cd[c - 1]) <= 2 * CONTEXT) continue;
    hs[nh++] = c;
  }
  hs[nh] = nc;

  out.ascii(`makefun-diff/1 old=${n} new=${m} hunks=${nh} deleted=${deleted} inserted=${inserted}\\n`);

  // One line: op, its bytes; the last line of a text with no final newline gets \n%\n.
  const line = (op, off, i, bare) => {
    const s = off[i];
    const e = off[i + 1];
    const len = e - s;
    out.room(len + 6);
    const ob = out.buf;
    let q = out.pos;
    ob[q++] = op;
    for (let r = s; r < e; r++) ob[q++] = buf[r];
    if (bare) {
      ob[q++] = BACKSLASH;
      ob[q++] = N_CHAR;
      ob[q++] = 37; // %
      ob[q++] = BACKSLASH;
      ob[q++] = N_CHAR;
    }
    out.pos = q;
  };

  for (let h = 0; h < nh; h++) {
    const first = hs[h];
    const last = hs[h + 1] - 1;
    const oldStart = Math.max(0, co[first] - CONTEXT);
    const newStart = cp[first] - (co[first] - oldStart);
    const lastEnd = co[last] + cd[last];
    const after = Math.min(CONTEXT, n - lastEnd);
    const oldEnd = lastEnd + after;
    const newEnd = cp[last] + ci[last] + after;
    out.ascii(`@ ${oldStart + 1} ${oldEnd - oldStart} ${newStart + 1} ${newEnd - newStart}\\n`);
    let at = oldStart;
    for (let c = first; c <= last; c++) {
      for (; at < co[c]; at++) line(61, aOff, at, at === aLast); // '='
      const oc = co[c];
      for (let i = 0; i < cd[c]; i++) line(45, aOff, oc + i, oc + i === aLast); // '-'
      const pc = cp[c];
      for (let i = 0; i < ci[c]; i++) line(43, bOff, pc + i, pc + i === bLast); // '+'
      at = oc + cd[c];
    }
    for (; at < oldEnd; at++) line(61, aOff, at, at === aLast);
  }
}
