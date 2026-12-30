// The host side of unpack.wasm, for worker.js: it copies bytes of the picked files in and results
// out. All parsing and decompression is in the Wasm (unpack/).
"use strict";
(() => {
const BUF = 1 << 20;
const CONSOLE = { psx: 1, gba: 2, nes: 3, snes: 4, gbc: 5 };
const KINDS = { 1: "cue", 2: "image", 3: "exe", 5: "extract" };

// inputs: [{ name, size, read(at, length) -> Uint8Array (null while the disc is filling) }]
self.makeUnpacker = async (code, inputs) => {
  let x = null;
  const view = (p, n) => new Uint8Array(x.memory.buffer, p, n);
  let waiting = false, broke = "";
  const hostRead = (file, at, ptr, length) => {
    try {
      const data = inputs[file >>> 0].read(at, length >>> 0);
      if (data === null) { waiting = true; return 0; }
      view(ptr >>> 0, data.length).set(data);
      return data.length;
    } catch (e) { broke = "This file could not be read. Pick it again."; return 0; }
  };
  const { instance } = await WebAssembly.instantiate(code, { env: { host_read: hostRead } });
  x = instance.exports;
  if (x.__wasm_call_ctors) x.__wasm_call_ctors();
  const h = x.unpack_create();
  const alloc = n => {
    const p = x.blood_alloc(n, 16) >>> 0;
    if (!p) throw new Error("Not enough memory to open this file.");
    return p;
  };
  const buf = alloc(BUF);
  const text = n => new TextDecoder().decode(view(buf, n >>> 0).slice());
  const lastError = () => broke || text(x.unpack_text(h, 0, buf, BUF)) || "This file could not be opened.";
  const give = (data, call) => {
    const n = data.length, p = alloc(Math.max(1, n));
    view(p, n).set(data);
    const result = call(p, n);
    x.blood_free(p, Math.max(1, n));
    return result;
  };
  const add = f => {
    if (!give(new TextEncoder().encode(f.name).slice(0, 1024), (p, n) => x.unpack_add(h, p, n, f.size))) throw new Error("Too many files.");
  };
  inputs = [...inputs];
  inputs.forEach(add);

  function read(i, at, length) {
    const out = new Uint8Array(length);
    let got = 0;
    waiting = false;
    while (got < length) {
      const n = x.unpack_read(h, i, at + got, buf, Math.min(BUF, length - got)) >>> 0;
      if (waiting) return null;
      if (n === 0xffffffff) throw new Error(lastError());
      if (!n) break;
      out.set(view(buf, n), got);
      got += n;
    }
    return got === length ? out : out.subarray(0, got);
  }

  function found() {
    const kind = KINDS[x.unpack_kind(h)];
    const files = [];
    for (let i = 0, n = x.unpack_count(h) >>> 0; i < n; i++) {
      const name = text(x.unpack_name(h, i, buf, BUF)), size = x.unpack_size(h, i);
      files.push({ name, size, read: (at, length) => read(i, at, Math.max(0, Math.min(length, size - at))) });
    }
    return { kind, files, cue: text(x.unpack_text(h, 1, buf, BUF)), note: text(x.unpack_text(h, 2, buf, BUF)) };
  }

  return {
    open(console) {
      if (!x.unpack_open(h, CONSOLE[console])) throw new Error(lastError());
      return found();
    },
    // Hands back what was taken out of the archive; the result is the game, or more to take.
    settle(taken) {
      for (const f of taken) { inputs.push(f); add(f); }
      if (!x.unpack_settle(h)) throw new Error(lastError());
      return found();
    },
    // Each view lasts until the next call into Wasm.
    piece(i) {
      const n = x.unpack_extract(h, i, buf, BUF) >>> 0;
      if (n === 0xffffffff) throw new Error(lastError());
      return n ? view(buf, n) : null;
    },
    extract(i, sink) {
      let at = 0;
      for (;;) {
        const piece = this.piece(i);
        if (!piece) return at;
        sink(piece, at);
        at += piece.length;
      }
    },
    // The 128 KB card inside an emulator's save file, or null.
    card(data) {
      const out = alloc(131072);
      const n = give(data, (p, len) => x.unpack_card(p, len, out, 131072)) >>> 0;
      const result = n === 131072 ? view(out, n).slice() : null;
      x.blood_free(out, 131072);
      return result;
    },
  };
};
})();
