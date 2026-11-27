#!/bin/sh
# build.sh: compile assembly/diff.ts into diff.wasm (AssemblyScript 0.27, SIMD on, no runtime, no asserts).
# -O3s: optimised for speed with size in mind; the smaller module compiles faster in V8, which wins on one pass.
set -e
ASC="${ASC:-$HOME/workspace/tools/asc/node_modules/.bin/asc}"
cd "$(dirname "$0")"
"$ASC" assembly/diff.ts -o diff.wasm -O3s --runtime stub --noAssert --enable simd --initialMemory 1
# The repository keeps the module as text: one line of base64 that wasm.js decodes.
base64 -w 0 diff.wasm > diff.wasm.b64
ls -l diff.wasm diff.wasm.b64
