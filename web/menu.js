// Everything the page knows about menu.wasm is in this file: the menu's numbers and calls.
// An unknown or broken menu.wasm leaves the page's plain HTML screens in use.
(() => {
"use strict";
const base = new URL(".", document.currentScript.src);
const SCREENS = { home: 1, psx: 2, gba: 3, pause: 4, saves: 5, message: 6, loading: 7, nes: 8, snes: 9, gbc: 10, board: 11 };
const FLAGS = { bios: 1, sound: 2, fullscreen: 4, still: 8, resume: 16, sticks: 32, analog: 64, disc: 128, picture: 256, twice: 512, four: 1024 };
const SLOTS = { message: 0, game: 1 };
const KEYS = { ArrowUp: 1, ArrowDown: 2, ArrowLeft: 3, ArrowRight: 4, Escape: 6 };
const ACTIONS = [null, "psx", "gba", "open", "biosLoad", "biosRemove", "saves", "back", "resume", "reset", "sound",
  "fullscreen", "home", "export", "import", "ok", "analog", "disc", "picture", "nes", "snes", "gbc", "emulators", "board", "poker"];
// font(slot, bytes), once at start: slot 0 is the one font the menu uses.
const FONTS = ["text.sdf"];
const SOUND_FRAMES = 48000;

const layer = document.getElementById("mui");
const title = document.getElementById("mui-title");
const cv = document.getElementById("mui-cv");
const items = document.getElementById("mui-items");
const probe = document.getElementById("safe");

let x = null, h = 0n, act = null, sound = null;
let smallPtr = 0, pxPtr = 0, pxRoom = 0, auPtr = 0;
let raf = 0, last = 0, size = "";

const bytes = (p, n) => new Uint8Array(x.memory.buffer, p, n);

function fail(e) {
  console.warn("menu.wasm:", e);
  x = null;
  cancelAnimationFrame(raf);
  layer.hidden = true;
  document.body.classList.remove("menu");
  if (act) act.lost();
}

async function start(handlers) {
  act = handlers;
  try {
    const res = await fetch(new URL("menu.wasm", base));
    if (!res.ok) return false;
    const { instance } = await WebAssembly.instantiate(await res.arrayBuffer(), {});
    x = instance.exports;
    if (x.__wasm_call_ctors) x.__wasm_call_ctors();
    h = x.create();
    smallPtr = x.blood_alloc(512, 16) >>> 0;
    auPtr = x.blood_alloc(SOUND_FRAMES * 8, 16) >>> 0;
    if (!smallPtr || !auPtr) throw new Error("no memory");
    if (x.font) await loadFonts();
    document.body.classList.add("menu");
    return true;
  } catch (e) { fail(e); return false; }
}

async function loadFonts() {
  const files = await Promise.all(FONTS.map(async name => {
    const res = await fetch(new URL(name, base));
    if (!res.ok) throw new Error("font " + res.status);
    return new Uint8Array(await res.arrayBuffer());
  }));
  files.forEach((data, slot) => {
    const p = x.blood_alloc(data.length, 16) >>> 0;
    if (!p) throw new Error("no memory");
    bytes(p, data.length).set(data);
    x.font(h, slot, p, data.length);
    x.blood_free(p, data.length);
  });
}

function text(slot, value) {
  const data = new TextEncoder().encode(value).slice(0, 512);
  bytes(smallPtr, data.length).set(data);
  x.text(h, slot, smallPtr, data.length);
}

function resize() {
  const s = getComputedStyle(probe);
  const inset = side => parseFloat(s["padding" + side]) || 0;
  const w = window.innerWidth, hgt = window.innerHeight, dpr = window.devicePixelRatio || 1;
  size = w + "x" + hgt + "@" + dpr;
  x.resize(h, w, hgt, dpr);
  // The bottom keeps room for the logo, which the page draws.
  x.safe_area(h, inset("Top"), inset("Right"), inset("Bottom") + 36, inset("Left"));
}

// name is a key of SCREENS, or null while the game is on screen.
function show(name, state) {
  if (!x) return;
  try {
    if (!name) {
      layer.hidden = true;
      cancelAnimationFrame(raf); raf = 0;
      return;
    }
    const opening = layer.hidden;
    layer.hidden = false;
    if (window.innerWidth + "x" + window.innerHeight + "@" + (window.devicePixelRatio || 1) !== size) resize();
    let flags = 0;
    for (const k in FLAGS) if (state.flags[k]) flags |= FLAGS[k];
    x.flags(h, flags);
    for (const k in SLOTS) text(SLOTS[k], state[k] || "");
    // The menu moves between some screens by itself, so ask it where it is.
    const changed = (x.screen(h) >>> 0) !== SCREENS[name];
    if (changed || opening) x.show(h, SCREENS[name]);
    frame(0);
    // Blood may have switched screens while handling the action, ahead of show().
    const heading = { home: "Bloodline: choose a console", board: "Bloodline: board games", pause: "Paused", saves: "Saves",
      loading: "Loading", message: state.message }[name] || name.toUpperCase();
    const moved = title.textContent !== heading;
    if (moved) title.textContent = heading;
    if (changed || opening || moved) {
      // Start the animation clock after laying out the new screen.
      last = 0;
      focusItem();
    }
    if (!raf) { last = 0; raf = requestAnimationFrame(loop); }
  } catch (e) { fail(e); }
}

function draw() {
  const w = x.width(h) >>> 0, hgt = x.height(h) >>> 0;
  if (!w || !hgt || w * hgt > 8e6) return;
  if (w * hgt > pxRoom) {
    if (pxPtr) x.blood_free(pxPtr, pxRoom * 4);
    pxRoom = w * hgt; pxPtr = x.blood_alloc(pxRoom * 4, 16) >>> 0;
    if (!pxPtr) { pxRoom = 0; throw new Error("no memory"); }
  }
  if ((x.read_pixels(h, pxPtr, pxRoom) >>> 0) !== w * hgt) return;
  if (cv.width !== w || cv.height !== hgt) { cv.width = w; cv.height = hgt; }
  // Whole art pixels may overhang the viewport by less than one of them.
  const scale = x.css_scale(h);
  cv.style.width = w * scale + "px"; cv.style.height = hgt * scale + "px";
  cv.getContext("2d", { alpha: false }).putImageData(new ImageData(new Uint8ClampedArray(x.memory.buffer, pxPtr, w * hgt * 4), w, hgt), 0, 0);
}

// Real buttons lie over the drawn items, for taps, tabbing, screen readers and the file picker.
let focusedItem = -1;
function overlay() {
  const n = Math.min(64, x.item_count(h) >>> 0);
  while (items.children.length > n) items.lastChild.remove();
  while (items.children.length < n) {
    const b = document.createElement("button");
    b.type = "button";
    const i = items.children.length;
    b.addEventListener("click", () => activate(i));
    b.addEventListener("focus", () => { if (x) try { x.focus(h, i); } catch (e) { fail(e); } });
    items.append(b);
  }
  focusedItem = -1;
  for (let i = 0; i < n; i++) {
    const b = items.children[i];
    if (!x.item(h, i, smallPtr, 7)) continue;
    const [ix, iy, iw, ih, action, focused, enabled] = new Int32Array(x.memory.buffer, smallPtr, 7);
    const len = x.item_label(h, i, smallPtr, 512) >>> 0;
    const label = new TextDecoder().decode(bytes(smallPtr, len).slice());
    if (b.getAttribute("aria-label") !== label) b.setAttribute("aria-label", label);
    b.style.left = ix + "px"; b.style.top = iy + "px"; b.style.width = iw + "px"; b.style.height = ih + "px";
    b.dataset.action = ACTIONS[action] || "";
    b.setAttribute("aria-disabled", String(!enabled));
    if (focused) focusedItem = i;
  }
}
function focusItem() {
  const b = items.children[focusedItem] || items.querySelector("button:not([aria-disabled=true])");
  if (b) b.focus({ preventScroll: true });
}

// Called straight from the tap, so the file picker and sound unlocking are allowed.
function take() {
  for (let guard = 0; guard < 4 && x; guard++) {
    const a = x.take_action(h) >>> 0;
    if (!a) break;
    if (ACTIONS[a]) act.run(ACTIONS[a]);
  }
}
function activate(i) {
  if (!x || items.children[i].getAttribute("aria-disabled") === "true") return;
  try { x.activate(h, i); take(); if (x) play(); } catch (e) { fail(e); }
}

function play() {
  const n = Math.min(SOUND_FRAMES, x.read_sound(h, auPtr, SOUND_FRAMES * 2) >>> 0);
  if (n) sound(new Float32Array(x.memory.buffer, auPtr, n * 2).slice(), n);
}

function frame(ms) {
  x.tick(h, ms);
  draw();
  overlay();
}
function loop(now) {
  raf = requestAnimationFrame(loop);
  try {
    if (window.innerWidth + "x" + window.innerHeight + "@" + (window.devicePixelRatio || 1) !== size) resize();
    frame(last ? Math.min(100, now - last) : 0);
    last = now;
    take();
    if (x && raf) play();
  } catch (e) { fail(e); }
}

// Over a button only movement is sent: its click activates it, and a menu that also saw the release
// would act twice.
for (const [type, state] of [["pointermove", 0], ["pointerdown", 1], ["pointerup", 2]]) {
  layer.addEventListener(type, e => {
    if (!x) return;
    const button = e.target.closest("button");
    try {
      x.pointer(h, e.clientX, e.clientY, button ? 0 : state);
      // Keep Enter on the highlighted item without taking focus from the footer.
      if (button && e.pointerType === "mouse" && items.contains(document.activeElement) &&
          button.getAttribute("aria-disabled") !== "true") button.focus({ preventScroll: true });
    } catch (err) { fail(err); }
  });
}
function press(code) {
  if (!x || !KEYS[code]) return;
  try {
    x.key(h, KEYS[code]);
    frame(0);
    if (code !== "Escape") focusItem();
    take();
  } catch (err) { fail(err); }
}
layer.addEventListener("keydown", e => {
  if (!x || !KEYS[e.code]) return;
  e.preventDefault();
  press(e.code);
});

// A picture to share, w by h, with the game's picture (an ImageData) hung in it if there is one.
function card(w, hgt, kind, shot) {
  const n = w * hgt, m = shot ? shot.width * shot.height : 0;
  let out = 0, src = 0;
  try {
    out = x.blood_alloc(n * 4, 16) >>> 0;
    src = x.blood_alloc(Math.max(4, m * 4), 16) >>> 0;
    if (!out || !src) throw new Error("no memory");
    if (m) bytes(src, m * 4).set(shot.data);
    if ((x.card(h, w, hgt, kind, src, m, shot ? shot.width : 0, shot ? shot.height : 0, out, n) >>> 0) !== n) throw new Error("no picture");
    return new ImageData(new Uint8ClampedArray(bytes(out, n * 4)), w, hgt);
  } catch (e) {
    if (e instanceof WebAssembly.RuntimeError) fail(e);
    throw e;
  } finally {
    if (x && out) x.blood_free(out, n * 4);
    if (x && src) x.blood_free(src, Math.max(4, m * 4));
  }
}

window.MenuGlue = { card, get cards() { return !!(x && x.card); }, start, show, press, chosen: () => items.children[focusedItem] || null, playWith: fn => { sound = fn; }, get on() { return !!x; } };
})();
