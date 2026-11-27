// wasm.js: answer a whole cases.json with diff.wasm (built from assembly/diff.ts by build.sh).
//
// The file's bytes are read straight into the module's memory; runAll walks them, solves every case and leaves
// answers.json's bytes in that memory, which are written out from there. Nothing is decoded in JavaScript.

import { readFileSync, openSync, fstatSync, readSync, closeSync, writeFileSync } from 'node:fs';

// The module is kept as one line of base64 (diff.wasm.b64, written by build.sh) so the repository holds text only.
const wasmBytes = Buffer.from(readFileSync(new URL('./diff.wasm.b64', import.meta.url), 'latin1').trim(), 'base64');
const instance = new WebAssembly.Instance(new WebAssembly.Module(wasmBytes), {
  env: {
    abort() {
      throw new Error('diff.wasm: abort');
    },
  },
});
const x = instance.exports;

/** answers.json's bytes (a view into the module's memory, valid until the next call) for the cases.json at path. */
export function answersFor(path) {
  const fd = openSync(path, 'r');
  const len = fstatSync(fd).size;
  const base = x.input(len);
  const view = new Uint8Array(x.memory.buffer, base, len);
  let got = 0;
  while (got < len) {
    const r = readSync(fd, view, got, len - got, got);
    if (r <= 0) throw new Error('cases.json: short read');
    got += r;
  }
  closeSync(fd);
  const outLen = x.runAll(len);
  return new Uint8Array(x.memory.buffer, x.outPtr(), outLen);
}

/** Answer the cases.json at inPath into outPath. */
export function answerFile(inPath, outPath) {
  writeFileSync(outPath, answersFor(inPath));
}

/** One case's answer, for run(input): the texts as one cases.json of one case. */
export function patchOf(oldText, newText) {
  const json = JSON.stringify([{ input: { old: oldText, new: newText } }]);
  const bytes = Buffer.from(json, 'utf8');
  const base = x.input(bytes.length);
  new Uint8Array(x.memory.buffer, base, bytes.length).set(bytes);
  const outLen = x.runAll(bytes.length);
  const answers = Buffer.from(new Uint8Array(x.memory.buffer, x.outPtr(), outLen)).toString('utf8');
  return JSON.parse(answers)[0];
}
