// json-raw.js: find each case's two texts in the raw bytes of /input/cases.json without decoding the file.
//
// cases.json is a JSON array of {"id", "input": {"old", "new"}}. This walks the JSON grammar over the bytes and keeps,
// for every case, where the old and the new text's string bodies sit (the bytes between their quotes, still escaped).
// The texts are never decoded: lines are cut, compared and copied as escaped bytes (json lines.js explains why that
// is exact).

const QUOTE = 34;
const BACKSLASH = 92;

/** A tiny JSON walker over bytes; records string spans for the keys it is asked about. */
class Walker {
  constructor(buf) {
    this.buf = buf;
    this.pos = 0;
  }

  ws() {
    const buf = this.buf;
    let p = this.pos;
    for (;;) {
      const c = buf[p];
      if (c === 32 || c === 10 || c === 13 || c === 9) p++;
      else break;
    }
    this.pos = p;
  }

  /** The body span [start, end) of the string at pos (pos at its opening quote); pos moves past the closing quote. */
  string() {
    const buf = this.buf;
    if (buf[this.pos] !== QUOTE) throw new SyntaxError(`cases.json: a string expected at byte ${this.pos}`);
    const start = this.pos + 1;
    let p = start;
    for (;;) {
      const q = buf.indexOf(QUOTE, p);
      if (q < 0) throw new SyntaxError('cases.json: an unterminated string');
      // The quote ends the string unless an odd run of backslashes escapes it.
      let s = q - 1;
      while (s >= start && buf[s] === BACKSLASH) s--;
      if ((q - 1 - s) % 2 === 0) {
        this.pos = q + 1;
        return [start, q];
      }
      p = q + 1;
    }
  }

  /** Skip any JSON value. */
  skip() {
    this.ws();
    const c = this.buf[this.pos];
    if (c === QUOTE) {
      this.string();
    } else if (c === 123 || c === 91) {
      const close = c === 123 ? 125 : 93;
      this.pos++;
      this.ws();
      if (this.buf[this.pos] === close) {
        this.pos++;
        return;
      }
      for (;;) {
        if (c === 123) {
          this.ws();
          this.string();
          this.ws();
          this.pos++; // ':'
        }
        this.skip();
        this.ws();
        const d = this.buf[this.pos++];
        if (d === close) return;
      }
    } else {
      // number, true, false, null
      while (this.pos < this.buf.length) {
        const d = this.buf[this.pos];
        if (d === 44 || d === 125 || d === 93 || d === 32 || d === 10 || d === 13 || d === 9) break;
        this.pos++;
      }
    }
  }

  /** Read an object, calling onKey(keyText) to let the caller read a member's value; others are skipped. */
  object(onKey) {
    this.ws();
    if (this.buf[this.pos] !== 123) throw new SyntaxError(`cases.json: an object expected at byte ${this.pos}`);
    this.pos++;
    this.ws();
    if (this.buf[this.pos] === 125) {
      this.pos++;
      return;
    }
    for (;;) {
      this.ws();
      const [ks, ke] = this.string();
      const key = this.buf.latin1Slice ? this.buf.latin1Slice(ks, ke) : String.fromCharCode(...this.buf.subarray(ks, ke));
      this.ws();
      this.pos++; // ':'
      this.ws();
      if (!onKey(key)) this.skip();
      this.ws();
      const d = this.buf[this.pos++];
      if (d === 125) return;
    }
  }
}

/** Every case of the raw cases.json bytes: [{ oldStart, oldEnd, newStart, newEnd }] (escaped string bodies). */
export function caseSpans(buf) {
  const w = new Walker(buf);
  const out = [];
  w.ws();
  if (buf[w.pos] !== 91) throw new SyntaxError('cases.json: an array expected');
  w.pos++;
  w.ws();
  if (buf[w.pos] === 93) return out;
  for (;;) {
    const span = { oldStart: -1, oldEnd: -1, newStart: -1, newEnd: -1 };
    w.object((key) => {
      if (key !== 'input') return false;
      w.object((k2) => {
        if (k2 === 'old' || k2 === 'new') {
          const [s, e] = w.string();
          if (k2 === 'old') {
            span.oldStart = s;
            span.oldEnd = e;
          } else {
            span.newStart = s;
            span.newEnd = e;
          }
          return true;
        }
        return false;
      });
      return true;
    });
    if (span.oldStart < 0 || span.newStart < 0) throw new SyntaxError('cases.json: a case without input.old and input.new strings');
    out.push(span);
    w.ws();
    const d = buf[w.pos++];
    if (d === 93) return out;
  }
}
