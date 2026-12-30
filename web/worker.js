// Runs one core. The page sends a tick per screen refresh; the sound buffer steers the speed.
"use strict";
const TARGET = 3600, LOW = 1600, MAX_FRAMES = 4;
const PIXELS = 1024 * 576, AUDIO_FRAMES = 8192;
// A disc game that has shown and played nothing for DARK ticks is loading: hurry, for a minute of its time at most.
const DARK = 20, HURRY_MS = 24, HURRY_FRAMES = 3600;

let x = null, h = 0n, files = [], link = null;
let pxPtr = 0, auPtr = 0, smallPtr = 0;
let paused = false, dead = false, running = false;
let credit = 0, last = 0, rate = 60;
let disc = false, dark = DARK, hurried = 0;
let sent = 0, report = null, reportAt = 0;
const latest = [0, 0], sticky = [0, 0];
let sticks = [[128, 128, 128, 128], [128, 128, 128, 128]];
// The left sticks as arrows, for a game that reads a pad without sticks.
let lean = [0, 0];
let padState = "";
const posted = [0, 0], postedAt = [0, 0];
const spare = [];
let inFlight = 0;
// The GPU's renderer (gl.js) and the canvas it draws on, while the player wants a sharper picture.
let gl = null, glCanvas = null, room = null, dim = false, peek = 0;
// Milliseconds since the last report: the console, handing its work to the GPU, showing; and ticks spent waiting.
const spent = { run: 0, gpu: 0, show: 0, waits: 0 };
const stats = { frames: 0, at: 0 };
const reader = new FileReaderSync();

const bytes = (ptr, n) => new Uint8Array(x.memory.buffer, ptr, n);
function alloc(n) {
  const p = x.blood_alloc(n, 16) >>> 0;
  if (!p) throw new Error("Not enough memory for this file.");
  return p;
}
function give(data, call) {
  const n = data.byteLength, p = alloc(Math.max(1, n));
  bytes(p, n).set(data);
  // A trapped Blood instance is retired. Let the worker fail without re-entering it.
  const result = call(p, n) >>> 0;
  x.blood_free(p, Math.max(1, n));
  return result;
}
function lastError() {
  const n = x.core_last_error(h, smallPtr, 512) >>> 0;
  return new TextDecoder().decode(bytes(smallPtr, n).slice());
}
const load = (kind, data) => give(data, (p, n) => x.core_load(h, kind, p, n)) === 1;
const readAll = blob => new Uint8Array(reader.readAsArrayBuffer(blob));
// A picked file as the core and the unpacker read it: any stretch of it, on demand.
const disk = (blob, name = blob.name) => ({
  name, size: blob.size,
  read(at, n) {
    try { return readAll(blob.slice(at, at + n)); }
    catch (e) { throw new Error("Could not read " + name + ". Pick the file again."); }
  },
});
const whole = f => f.read(0, f.size);

/* ---------- containers: unpack.wasm, fetched only when such a file is opened ---------- */
let unpackCode = null;
async function unpacker(inputs) {
  if (!unpackCode) {
    importScripts("unpack.js");
    const res = await fetch("unpack.wasm");
    if (res.status === 404) throw new Error("The site was updated. Reload the page.");
    if (!res.ok) throw new Error("Could not download the unpacker (" + res.status + ").");
    unpackCode = await res.arrayBuffer();
  }
  return self.makeUnpacker(unpackCode, inputs);
}

const NO_STORAGE = "This browser cannot unpack a disc from an archive. Unpack it first, then open the files.";
const mega = n => Math.ceil(n / 1048576) + " MB";

// Takes a disc out of an archive into the browser's own storage, a piece at a time.
let round = 0;             // discs unpacked for this game; the one playing keeps its files until the next is in
async function takeOut(u, list, scratch, first = 0, stream = false) {
  if (!navigator.storage || !navigator.storage.getDirectory || !scratch) throw new Error(NO_STORAGE);
  const total = list.reduce((n, f) => n + f.size, 0);
  const full = "There is not enough free space to unpack this disc (" + mega(total) + "). Free some space, or unpack it first.";
  let dir;
  try { dir = await (await navigator.storage.getDirectory()).getDirectoryHandle(scratch, { create: true }); }
  catch (e) { throw new Error(NO_STORAGE); }
  const room = navigator.storage.estimate ? await navigator.storage.estimate() : null;
  if (room && room.quota && room.quota - room.usage < total) throw new Error(full);
  const out = [];
  let done = 0, told = 0;
  // In the background, send closed files. A snapshot of a file still being written can go stale.
  const order = list.map((_, i) => i);
  const cue = list.findIndex(f => /\.cue$/i.test(f.name));
  if (stream && cue > 0) order.unshift(...order.splice(cue, 1));
  for (const i of order) {
    let start = 0;
    do {
      let file, access;
      try {
        // The names inside an archive are not to be trusted as file names.
        const name = "f" + round + "-" + (first + i) + (stream ? "-" + start : "");
        file = await dir.getFileHandle(name, { create: true });
        access = await file.createSyncAccessHandle();
      } catch (e) { throw new Error(e.name === "QuotaExceededError" ? full : NO_STORAGE); }
      let at = 0;
      try {
        access.truncate(0);
        for (;;) {
          const piece = u.piece(i);
          if (!piece) {
            if (start + at !== list[i].size) throw new Error("This file is damaged.");
            break;
          }
          let wrote = 0;
          try { wrote = access.write(piece, { at }); } catch (e) {}
          if (wrote !== piece.length) throw new Error(full);
          done += wrote;
          at += wrote;
          const now = performance.now();
          if (now - told > 200) { told = now; postMessage({ t: "progress", text: "Unpacking " + Math.floor(done * 100 / (total || 1)) + "%" }); }
          // Always take the final step: that is where a bad checksum can be reported.
          if (stream && at >= 8 * 1048576 && start + at < list[i].size) break;
        }
        try { access.flush(); } catch (e) { throw new Error(full); }
      } finally { access.close(); }
      const blob = await file.getFile();
      if (stream) postMessage({ t: "part", i, blob });
      else out.push(disk(blob, list[i].name));
      start += at;
    } while (start < list[i].size);
  }
  return out;
}

// The cue and the sizes suffice for a plain disc. Other formats can ask for any byte at open.
let copying = null;
function streamDisc(m, list) {
  if (!self.Worker || m.files.length !== 1 || !list.some(f => f.size >= 16 * 1048576 && /\.(bin|img|iso)$/i.test(f.name))) return null;
  if (!list.every(f => /\.(bin|img|iso|cue)$/i.test(f.name))) return null;
  if (list.filter(f => /\.cue$/i.test(f.name)).length > 1) return null;
  // A cue late in a solid folder has to wait for the rest of it anyway.
  if (/\.7z$/i.test(m.files[0].name) && list.some((f, i) => i && /\.cue$/i.test(f.name))) return null;
  let w;
  try { w = new Worker("worker.js"); } catch (e) { return null; }
  copying = w;
  return new Promise((resolve, reject) => {
    const out = list.map(({ name, size }) => ({
      name, size, data: new Blob(),
      read(at, n) { return at + n <= this.data.size ? readAll(this.data.slice(at, at + n)) : null; },
    }));
    let started = false;
    const finish = err => {
      w.terminate();
      if (copying !== w) return;
      copying = null;
      if (err) {
        if (started) { saves(performance.now(), true); fail(err); }
        else reject(err);
      }
    };
    w.onerror = w.onmessageerror = e => {
      e.preventDefault();
      if (!started) { finish(); resolve(null); }
      else finish(new Error("Could not finish unpacking this disc."));
    };
    w.onmessage = ({ data: msg }) => {
      if (copying !== w) return;
      if (msg.t === "failed") return finish(new Error(msg.msg));
      if (msg.t === "progress") {
        progress = msg.text;
        if (!started) postMessage(msg);
        else if (waiting && !paused) postMessage({ t: "wait", text: progress });
      } else if (msg.t === "part") {
        const f = out[msg.i];
        f.data = new Blob([f.data, msg.blob]);
        if (!started && !/\.cue$/i.test(f.name)) { started = true; resolve(out); }
      } else if (msg.t === "complete") {
        if (!started || out.some(f => f.data.size !== f.size)) finish(new Error("This file is damaged."));
        else finish();
      }
    };
    try { w.postMessage({ t: "copy", files: m.files, scratch: m.scratch, round }); }
    catch (e) { finish(); resolve(null); }
  });
}

// Returns what the core should be fed: { kind, cue, files }, with any .sbi that was in an archive.
async function unpackDisc(m, swap) {
  const u = await unpacker(m.files.map(f => disk(f)));
  let disc = u.open("psx");
  const note = disc.note;
  let taken = [];
  // One round, unless a sheet inside turns out to name something else in the archive.
  while (disc.kind === "extract") {
    const early = !swap && !taken.length && await streamDisc(m, disc.files);
    const got = early || await takeOut(u, disc.files, m.scratch, taken.length);
    taken = taken.concat(got);
    disc = u.settle(got);
  }
  disc.sbi = taken.find(f => /\.sbi$/i.test(f.name));
  // Something learned only from inside, which the page has not said yet.
  disc.later = disc.note === note ? "" : disc.note;
  return disc;
}

// Asked by the page before a game starts: is this a game, and for cartridge consoles, the file inside.
async function probe(m) {
  const u = await unpacker(m.files.map(f => disk(f)));
  const found = u.open(m.console);
  if (m.console === "psx") return postMessage({ t: "probed", note: found.note });
  const item = found.files[0];
  const limit = m.console === "gba" ? 32 * 1048576
    : m.console === "gbc" ? 8 * 1048576
    : 16 * 1048576 + (m.console === "snes" ? 512 : 0);
  const label = m.console === "gba" ? "A GBA game is at most 32 MB."
    : m.console === "gbc" ? "A GBC game is at most 8 MB."
    : m.console === "nes" ? "A NES game is at most 16 MB."
    : "A SNES game is at most 16 MB.";
  if (item.size > limit) throw new Error(label);
  const data = new Uint8Array(item.size);
  u.extract(0, (piece, at) => data.set(piece, at));
  postMessage({ t: "probed", note: found.note, name: item.name, data: data.buffer }, [data.buffer]);
}

async function card(m) {
  const found = (await unpacker([])).card(new Uint8Array(m.data));
  postMessage({ t: "card", data: found && found.buffer });
}

// GBA shows the visitor's local time; GBC stores UTC, so it gets no timezone offset. The PSX has none.
let utcClock = false;
function setClock() {
  const now = new Date();
  if (x.core_clock) x.core_clock(h, now / 1000 - (utcClock ? 0 : now.getTimezoneOffset() * 60));
}

// Puts a disc in the drive. Returns what the player should know about it.
async function insert(m, swap) {
  let { media } = m, cue = null, next, note = "";
  let sbi = m.sbi ? disk(m.sbi) : null;
  if (media === "pack") {
    round++;
    const got = await unpackDisc(m, swap);
    next = got.files;
    media = got.kind;
    sbi = sbi || got.sbi;
    note = got.later;
    if (media === "cue") cue = new TextEncoder().encode(got.cue);
  } else {
    next = m.files.map(f => disk(f));
    if (media === "cue") cue = readAll(m.cue);
  }
  if (media === "exe") {
    if (swap) throw new Error("That is a program, not a disc.");
    if (!load(2, whole(next[0]))) throw new Error(lastError());
  } else {
    for (let i = 0; i < next.length; i++) {
      if (!x.core_disc_file(h, i, next[i].size)) throw new Error(lastError());
    }
    if (swap) x.core_disc_swap(h, 1);
    const ok = media === "cue" ? load(4, cue) : load(7, next[0].read(0, 65536));
    if (swap) x.core_disc_swap(h, 0);
    if (!ok) throw new Error(lastError());
    if (sbi && !load(8, whole(sbi))) note = lastError();
  }
  files = next;
  return note;
}
async function dropRound(scratch, old) {
  try {
    const dir = await (await navigator.storage.getDirectory()).getDirectoryHandle(scratch);
    // A just-terminated worker can still have the last part open.
    for (let tries = 0; tries < 5; tries++) {
      let busy = false;
      for await (const name of dir.keys()) {
        if (name.startsWith("f" + old + "-")) {
          try { await dir.removeEntry(name); } catch (e) { busy = true; }
        }
      }
      if (!busy) break;
      await new Promise(done => setTimeout(done, 100));
    }
  } catch (e) {}
}
async function swapDisc(m) {
  const before = round;
  let note = "", ok = true;
  try { note = await insert(m, true); } catch (e) {
    if (e instanceof WebAssembly.RuntimeError) throw e;
    ok = false; note = e.message || String(e);
  }
  if (ok && copying) { copying.terminate(); copying = null; }
  if (ok) waiting = false;
  if (m.scratch && (ok || round !== before)) await dropRound(m.scratch, ok ? before : round);
  if (!ok) round = before;
  postMessage({ t: "swapped", ok, msg: note });
}

async function boot(m) {
  const res = await fetch(m.core + ".wasm");
  if (res.status === 404) throw new Error("The site was updated. Reload the page.");
  if (!res.ok) throw new Error("Could not download the emulator (" + res.status + ").");
  const { instance } = await WebAssembly.instantiate(await res.arrayBuffer(), {});
  x = instance.exports;
  if (x.__wasm_call_ctors) x.__wasm_call_ctors();
  h = x.core_create();
  smallPtr = alloc(512); pxPtr = alloc(PIXELS * 4); auPtr = alloc(AUDIO_FRAMES * 8);
  link = m.link;
  link.onmessage = e => { report = e.data; reportAt = performance.now(); };

  const notes = [];
  if (m.bios && !load(3, new Uint8Array(m.bios))) notes.push(lastError());
  disc = m.media !== "gba" && m.media !== "nes" && m.media !== "snes" && m.media !== "gbc";
  if (disc) notes.push(await insert(m, false));
  else if (!load(1, readAll(m.files[0]))) throw new Error(lastError());
  m.saves.forEach((data, card) => {
    if (data && !load(5 + card, new Uint8Array(data))) notes.push(lastError());
  });
  for (const card of [0, 1]) posted[card] = x.core_save_changed(h, card) >>> 0;
  utcClock = m.media === "gbc";
  setClock();
  rate = x.core_frame_rate(h) || 60;
  if (m.sharp > 1) sharpen(m.sharp);
  running = true;
  postMessage({ t: "ready", note: notes.filter(Boolean).join(" ") });
}

let waiting = false, progress = "Unpacking";
function supplyDisc() {
  const lba = x.core_disc_wanted(h);
  if (lba < 0 || !x.core_disc_place(h, lba, smallPtr, 3)) throw new Error("The disc read failed. " + lastError());
  const [file, offset, length] = new Uint32Array(x.memory.buffer, smallPtr, 3);
  const f = files[file];
  if (!f) throw new Error("The game asked for a disc file that was not opened.");
  const data = f.read(offset, length);
  if (!data) {
    if (!copying) throw new Error("This file is damaged.");
    if (!waiting) postMessage({ t: "wait", text: progress });
    waiting = true;
    return false;
  }
  if (waiting) { waiting = false; postMessage({ t: "wait", text: "" }); }
  if (!give(data, (p, n) => x.core_disc_supply(h, lba, p, n))) throw new Error(lastError() || "The disc file is shorter than the .cue says.");
  return true;
}

function runOne() {
  for (let pad = 0; pad < 2; pad++) {
    const sees = x.core_analog && x.core_analog(h, pad);
    x.core_buttons(h, pad, latest[pad] | sticky[pad] | (sees ? 0 : lean[pad]));
    x.core_sticks(h, pad, ...sticks[pad]);
  }
  for (let reads = 0; reads < 256; reads++) {
    const code = x.core_run_frame(h);
    if (code === 0) {
      if (gl) {
        const at = performance.now();
        gl.run(false);
        spent.gpu += performance.now() - at;
      }
      sticky[0] = sticky[1] = 0; stats.frames++;
      return true;
    }
    // The game reads back what the GPU drew.
    if (code === 3 && gl) { if (!gl.read()) sharpen(1, true); continue; }
    if (code !== 1) throw new Error(lastError() || "The game stopped.");
    if (!supplyDisc()) return false;
  }
  return false;
}

// Tells the page when the game takes the sticks into use, or wants a controller to shake.
function pads() {
  if (!x.core_analog) return;
  const analog = [0, 1].map(p => x.core_analog(h, p) === 1), rumble = [0, 1].map(p => x.core_rumble(h, p) >>> 0);
  const now = analog.join() + rumble.join();
  if (now === padState) return;
  padState = now;
  postMessage({ t: "pads", analog, rumble });
}

// Returns whether there was anything to hear. With `quiet`, silence is not passed on.
function drainAudio(deliver, quiet) {
  let loud = false;
  for (let guard = 0; guard < 8; guard++) {
    if (!(x.core_audio_frames(h) >>> 0)) break;
    const n = x.core_audio(h, auPtr, AUDIO_FRAMES * 2) >>> 0;
    if (!n) break;
    loud = loud || new Float32Array(x.memory.buffer, auPtr, n * 2).some(v => v > 0.0005 || v < -0.0005);
    if (deliver && (loud || !quiet)) {
      const samples = new Float32Array(x.memory.buffer, auPtr, n * 2).slice();
      link.postMessage({ samples }, [samples.buffer]);
      sent += n;
    }
  }
  return loud;
}

function black() {
  if (gl) {
    // Fetching the picture holds the GPU up, so look only now and then.
    if (gl.off) return true;
    if (peek-- > 0) return dim;
    peek = 7;
    gl.picture();
  }
  const n = x.core_picture(h, pxPtr, PIXELS) >>> 0;
  return dim = !new Uint32Array(x.memory.buffer, pxPtr, n).some(v => v & 0xffffff);
}

// Run through a loading screen as fast as the device can, up to the first picture or sound.
function hurry(now, heard) {
  while (hurried < HURRY_FRAMES && performance.now() - now < HURRY_MS) {
    if (!runOne()) return;
    hurried++;
    if (drainAudio(!report || heard, true) || !black()) { dark = hurried = 0; present(); return; }
  }
}

// Picture at 1, 2 or 4 times the size: 1 is the core's own exact drawing, the others the GPU's.
function sharpen(scale, lost) {
  if (gl) gl.stop();
  gl = null;
  // A canvas whose GPU went away stays without one.
  if (lost) glCanvas = null;
  if (scale > 1 && x.core_gpu_mode && self.OffscreenCanvas) {
    try {
      if (!self.makeGl) importScripts("gl.js");
      glCanvas = glCanvas || new OffscreenCanvas(320, 240);
      gl = self.makeGl(glCanvas, x, h, { scale, onlost: () => {
        if (dead) return;
        try { sharpen(1, true); } catch (e) { fail(e); }
      } });
    } catch (e) {
      if (e instanceof WebAssembly.RuntimeError) throw e;
      x.core_gpu_mode(h, 0);
    }
    if (gl && gl.scale < 2) { gl.stop(); gl = null; }
    // It may be lost without having said so yet.
    if (!gl) glCanvas = null;
  }
  dim = false; peek = 0;
  postMessage({ t: "sharp", scale: gl ? gl.scale : 1, asked: scale, lost: !!lost });
  if (running) present();
}

function present() {
  if (inFlight > 1) return;
  if (gl) {
    const at = performance.now();
    gl.run(true, room);
    // The canvas of a lost GPU has no picture to take, and its event may come later.
    if (gl.lost) return sharpen(1, true);
    const image = glCanvas.transferToImageBitmap();
    spent.show += performance.now() - at;
    inFlight++;
    postMessage({ t: "frame", w: image.width, h: image.height, image }, [image]);
    return;
  }
  const w = x.core_picture_width(h) >>> 0, hgt = x.core_picture_height(h) >>> 0;
  if (!w || !hgt || w * hgt > PIXELS) return;
  if ((x.core_picture(h, pxPtr, PIXELS) >>> 0) !== w * hgt) return;
  let buf = spare.pop();
  if (!buf || buf.byteLength !== w * hgt * 4) buf = new ArrayBuffer(w * hgt * 4);
  new Uint8Array(buf).set(bytes(pxPtr, w * hgt * 4));
  inFlight++;
  postMessage({ t: "frame", w, h: hgt, buf }, [buf]);
}

function saves(now, force) {
  for (const card of [0, 1]) {
    const changed = x.core_save_changed(h, card) >>> 0;
    if (changed === posted[card] || (!force && now - postedAt[card] < 250)) continue;
    const size = x.core_save_size(h, card) >>> 0;
    if (!size) continue;
    const p = alloc(size);
    if ((x.core_save_read(h, card, p, size) >>> 0) === size) {
      const data = bytes(p, size).slice().buffer;
      posted[card] = changed; postedAt[card] = now;
      postMessage({ t: "save", card, data }, [data]);
    }
    x.blood_free(p, size);
  }
}

function tick(m) {
  const now = performance.now();
  const dt = last ? Math.min(100, Math.max(0, m.now - last)) : 1000 / 60;
  last = m.now;
  rate = x.core_frame_rate(h) || rate;
  const heard = report && now - reportAt < 250;
  const fill = heard ? report.fill + Math.max(0, sent - report.received) : TARGET;
  const error = Math.max(-1, Math.min(1, (TARGET - fill) / TARGET));
  credit += dt * rate / 1000 * (1 + 0.02 * error);
  if (heard && fill < LOW) credit += 0.5;
  let n = Math.max(0, Math.round(credit));
  if (heard && fill > 12000) n = 0;
  if (n > MAX_FRAMES) { n = MAX_FRAMES; credit = n; }
  if (gl && gl.behind()) { spent.waits++; n = 0; credit = Math.min(credit, 1); }
  credit -= n;
  let ran = 0, loud = false;
  const began = performance.now();
  for (let i = 0; i < n; i++) {
    if (!runOne()) break;
    ran++;
    if (drainAudio(!report || heard)) loud = true;
  }
  spent.run += performance.now() - began;
  if (ran) {
    present();
    if (!disc || loud || !black()) dark = hurried = 0;
    else if (++dark > DARK) hurry(now, heard);
    if (gl) gl.mark();
  }
  saves(now, false);
  if (now - stats.at > 250) {
    stats.at = now;
    postMessage({ t: "stats", at: now, rate: x.core_frame_rate(h), frames: stats.frames,
      fill: heard ? fill : -1, underruns: report ? report.underruns : 0, rate,
      loading: hurried > 0 || waiting || !!copying, spent: { ...spent, late: gl ? gl.late : 0 } });
    spent.run = spent.gpu = spent.show = spent.waits = 0;
  }
}

function fail(e) {
  dead = true;
  const trap = e instanceof WebAssembly.RuntimeError;
  postMessage({ t: "fatal", msg: trap ? "The emulator crashed (" + e.message + ")." : e.message || String(e) });
}

const handle = {
  tick(m) {
    if (paused) return postMessage({ t: "ticked" });
    for (let pad = 0; pad < 2; pad++) { latest[pad] = m.pads[pad]; sticky[pad] |= m.taps[pad]; }
    sticks = m.sticks;
    lean = m.lean;
    tick(m);
    pads();
    postMessage({ t: "ticked" });
  },
  buf(m) { inFlight--; if (m.buf && spare.length < 2) spare.push(m.buf); },
  pause() {
    paused = true;
    latest[0] = latest[1] = sticky[0] = sticky[1] = 0;
    lean = [0, 0];
    link.postMessage({ clear: true });
    saves(performance.now(), true);
  },
  resume() { paused = false; last = 0; credit = 0; setClock(); },
  flush(m) { saves(performance.now(), true); postMessage({ t: "flushed", id: m.id }); },
  reset() {
    x.core_reset(h);
    dark = DARK; hurried = 0;
    link.postMessage({ clear: true });
    credit = 0;
    if (paused && runOne()) { drainAudio(false); present(); }
  },
  analog() { x.core_analog_press(h); pads(); },
  sharp(m) { sharpen(m.scale); },
  // The dots the picture has on the screen.
  room(m) { room = [m.w, m.h]; if (gl && paused) present(); },
  swap(m) { return swapDisc(m); },
  import(m) {
    const ok = load(5 + m.card, new Uint8Array(m.data));
    if (ok) {
      posted[m.card] = x.core_save_changed(h, m.card) >>> 0;
      if (utcClock) setClock();
      handle.reset();
    }
    // Older NES exports may include volatile RAM after the persistent bytes.
    postMessage({ t: "imported", ok, size: ok ? x.core_save_size(h, m.card) >>> 0 : 0, msg: ok ? "" : lastError() });
  },
};

onmessage = async e => {
  const m = e.data;
  if (dead) { if (m.t === "flush") postMessage({ t: "flushed", id: m.id }); return; }
  if (m.t === "probe" || m.t === "card" || m.t === "copy") {
    try {
      if (m.t !== "copy") return await (m.t === "probe" ? probe(m) : card(m));
      round = m.round;
      const u = await unpacker(m.files.map(f => disk(f)));
      await takeOut(u, u.open("psx").files, m.scratch, 0, true);
      postMessage({ t: "complete" });
    } catch (err) {
      postMessage({ t: "failed", msg: err instanceof WebAssembly.RuntimeError ? "This file is damaged." : err.message || String(err) });
    }
    return;
  }
  try {
    if (m.t === "boot") await boot(m);
    else if (running) await handle[m.t](m);
    // Nothing to write yet, but the page is waiting.
    else if (m.t === "flush") postMessage({ t: "flushed", id: m.id });
  } catch (err) { fail(err); }
};
