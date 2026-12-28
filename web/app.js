// The page: choosing a console, opening files, saves, controls. The emulator runs in worker.js.
(() => {
"use strict";
const base = new URL(".", document.currentScript.src);
const $ = id => document.getElementById(id);
const all = sel => Array.from(document.querySelectorAll(sel));
const MIB = 1024 * 1024;

const CONSOLES = {
  psx: { name: "PSX", aspect: 4 / 3, ext: ["cue", "bin", "iso", "img", "exe", "chd", "pbp", "zip", "7z", "ccd", "sub", "mds", "mdf", "ecm", "m3u", "toc", "sbi", "psexe", "ps-exe"],
    bits: { select: 0, l3: 1, r3: 2, start: 3, up: 4, right: 5, down: 6, left: 7, l2: 8, r2: 9, l1: 10, r1: 11, triangle: 12, circle: 13, cross: 14, square: 15 },
    keys: { ArrowUp: "up", ArrowDown: "down", ArrowLeft: "left", ArrowRight: "right", KeyX: "circle", KeyZ: "cross", KeyS: "triangle", KeyA: "square", KeyQ: "l2", KeyW: "l1", KeyE: "r1", KeyR: "r2", Enter: "start", Backspace: "select", ShiftRight: "select" },
    pad: ["cross", "circle", "square", "triangle", "l1", "r1", "l2", "r2", "select", "start", "l3", "r3", "up", "down", "left", "right"] },
  gba: { name: "GBA", aspect: 3 / 2, ext: ["gba", "agb", "bin", "zip", "7z"],
    bits: { a: 0, b: 1, select: 2, start: 3, right: 4, left: 5, up: 6, down: 7, r: 8, l: 9 },
    keys: { ArrowUp: "up", ArrowDown: "down", ArrowLeft: "left", ArrowRight: "right", KeyX: "a", KeyZ: "b", KeyA: "l", KeyS: "r", Enter: "start", Backspace: "select", ShiftRight: "select" },
    pad: ["b", "a", null, null, "l", "r", "l", "r", "select", "start", null, null, "up", "down", "left", "right"] },
  nes: { name: "NES", aspect: 4 / 3, ext: ["nes", "zip", "7z"],
    bits: { a: 0, b: 1, select: 2, start: 3, up: 4, down: 5, left: 6, right: 7 },
    keys: { ArrowUp: "up", ArrowDown: "down", ArrowLeft: "left", ArrowRight: "right", KeyX: "a", KeyZ: "b", Enter: "start", Backspace: "select", ShiftRight: "select" },
    pad: ["b", "a", "b", "a", null, null, null, null, "select", "start", null, null, "up", "down", "left", "right"] },
  snes: { name: "SNES", aspect: 4 / 3, ext: ["sfc", "smc", "swc", "fig", "zip", "7z"],
    bits: { b: 0, y: 1, select: 2, start: 3, up: 4, down: 5, left: 6, right: 7, a: 8, x: 9, l: 10, r: 11 },
    keys: { ArrowUp: "up", ArrowDown: "down", ArrowLeft: "left", ArrowRight: "right", KeyZ: "b", KeyX: "a", KeyA: "y", KeyS: "x", KeyQ: "l", KeyW: "r", Enter: "start", Backspace: "select", ShiftRight: "select" },
    pad: ["b", "a", "y", "x", "l", "r", "l", "r", "select", "start", null, null, "up", "down", "left", "right"] },
  gbc: { name: "GBC", aspect: 160 / 144, ext: ["gbc", "gb", "zip", "7z"],
    bits: { a: 0, b: 1, select: 2, start: 3, right: 4, left: 5, up: 6, down: 7 },
    keys: { ArrowUp: "up", ArrowDown: "down", ArrowLeft: "left", ArrowRight: "right", KeyX: "a", KeyZ: "b", Enter: "start", Backspace: "select", ShiftRight: "select" },
    pad: ["b", "a", "b", "a", null, null, null, null, "select", "start", null, null, "up", "down", "left", "right"] },
};
// Keys that work the page, not the game. They are kept per console, next to its own keys.
const PAGE_KEYS = { KeyP: "pause", KeyM: "mute", KeyF: "full" };
const KEY_NAMES = { up: "Up", down: "Down", left: "Left", right: "Right", l3: "L3", r3: "R3", pause: "Pause", mute: "Mute", full: "Full screen" };
const FIXED_HELP = [["Always pauses", "Esc"], ["Controller pause", "Select + Start"]];

const ext = name => (name.match(/\.([^.]+)$/) || [, ""])[1].toLowerCase();
const kept = key => { try { return JSON.parse(sessionStorage.getItem(key)); } catch (e) { return null; } };
const stem = name => name.replace(/\.[^.]+$/, "");
const baseName = path => path.split(/[\\/]/).pop();

/* ---------- storage ---------- */
let db = null;
const dbReady = new Promise(done => {
  try {
    const req = indexedDB.open("games", 1);
    req.onupgradeneeded = () => req.result.createObjectStore("kv");
    req.onsuccess = () => { db = req.result; done(); };
    req.onerror = () => done();
  } catch (e) { done(); }
});
// One tab at a time keeps a save: every PSX game shares the same two cards, and the last writer would win.
async function holdSaves(s) {
  if (!navigator.locks) return true;
  const held = await Promise.all(s.game.saveKeys.map(key => new Promise(done => {
    navigator.locks.request("save:" + key, { ifAvailable: true }, lock => {
      done(!!lock);
      return lock && new Promise(free => s.locks.push(free));
    }).catch(() => done(true));
  })));
  return held.every(Boolean);
}
const freeSaves = s => { for (const free of s.locks.splice(0)) free(); };
function dbDo(mode, run) {
  return dbReady.then(() => new Promise((ok, no) => {
    if (!db) return no(new Error("no storage"));
    const tx = db.transaction("kv", mode), req = run(tx.objectStore("kv"));
    tx.oncomplete = () => ok(req.result);
    tx.onabort = tx.onerror = () => no(tx.error);
  }));
}
const get = key => dbDo("readonly", s => s.get(key)).catch(() => undefined);
const put = (key, value) => dbDo("readwrite", s => s.put(value, key));
const del = key => dbDo("readwrite", s => s.delete(key));

// Formats unpack.wasm reads. Lowest first: the file a set is named after.
const PACKED = ["m3u", "ccd", "mds", "toc", "cue", "chd", "pbp", "zip", "7z", "ecm"];

/* ---------- state ---------- */
let turn = 0;              // counts file choices, so a slow one that was overtaken is dropped
let kind = "psx";          // console on screen
let picked = null;         // { media, files, cue, saveKeys, label, note }
let session = null;        // the running game
let importing = null;      // save slot waiting for a file

/* ---------- messages ---------- */
function say(text, where) {
  const el = where || $(session ? "menu-msg" : "msg");
  el.textContent = text || "";
  message = text || "";
  sync();
}

/* ---------- menu.wasm ---------- */
const ui = window.MenuGlue;
let message = "";          // shown on menu.wasm's message screen
let saving = false;        // on menu.wasm's saves screen
let biosLoaded = false;
let section = "emulators"; // "emulators" | "board"
let pokerActive = false, pokerReady = false;
let pokerLoading = null;
function applySectionDom() {
  for (const t of all(".sec-tab")) {
    const on = t.dataset.section === section;
    t.classList.toggle("on", on);
    t.setAttribute("aria-selected", String(on));
  }
  $("emu-choices").hidden = section !== "emulators";
  $("board-choices").hidden = section !== "board";
}
function sync() {
  const s = session;
  if (s) {
    $("analog").hidden = !withSticks();
    $("analog").setAttribute("aria-pressed", String(s.analog[0]));
    $("disc").hidden = !onDisc(s);
    $("picture").hidden = s.kind !== "psx";
    $("picture").textContent = "Picture " + s.sharp + "x";
  }
  if (!ui || !ui.on) return;
  let name;
  if (pokerActive) name = null;
  else if (pokerLoading) name = "loading";
  else if (s && !s.ready) name = "loading";
  else if (s && !s.paused) name = null;
  else if (message) name = "message";
  else if (saving) name = "saves";
  else name = s ? "pause" : document.body.dataset.screen === "home" ? (section === "board" ? "board" : "home") : kind;
  // The menu lies over the game's own buttons.
  $("bar").inert = $("pads").inert = !!name;
  ui.show(name, {
    game: pokerLoading ? "Bloody Poker" : (picked ? picked.label : ""),
    message,
    flags: { bios: biosLoaded, sound: !muted, fullscreen: canFull, still: window.matchMedia("(prefers-reduced-motion: reduce)").matches, resume: !!s,
      sticks: withSticks(), analog: !!s && s.analog[0], disc: !!s && onDisc(s),
      picture: !!s && s.kind === "psx", twice: !!s && s.sharp === 2, four: !!s && s.sharp === 4 },
  });
  placeCredit();
  $("keys-float").hidden = pokerActive || !name || !(hasKeyboard.matches || keyed);
  $("sound-float").hidden = name !== "home" && name !== "board";
  $("share-float").hidden = pokerActive || !name || name === "loading";
}
const menuActions = {
  psx: () => openConsole("psx"), gba: () => openConsole("gba"),
  nes: () => openConsole("nes"), snes: () => openConsole("snes"), gbc: () => openConsole("gbc"),
  emulators: () => openEmulators(),
  board: () => openBoardGames(),
  poker: () => { unlockAudio(); openBloodyPoker(""); },
  back: () => { if (!saving) return goHome(); saving = false; sync(); },
  // The menu has no Play item: the tap on Open unlocks sound, and picking the file starts the game.
  open: () => { unlockAudio(); $("open").click(); },
  analog: () => $("analog").click(), disc: () => $("disc").click(), picture: () => $("picture").click(),
  resume, reset: () => $("reset").click(), home: () => $("quit").click(),
  sound: () => { setMuted(!muted); sync(); }, fullscreen: toggleFull,
  saves: () => { saving = true; sync(); },
  // The menu has one Export and one Import: export every card, ask which card to import into.
  export: exportAll, import: menuImport,
  biosLoad: () => $("bios-load").click(), biosRemove: () => $("bios-remove").click(),
  ok: () => { if (message) message = ""; else saving = false; sync(); },
};
function openEmulators() {
  section = "emulators";
  applySectionDom();
  show("home");
}
function openBoardGames() {
  section = "board";
  applySectionDom();
  show("home");
}
function loadAssetStyle(href) {
  return new Promise((ok, no) => {
    const existing = document.querySelector(`link[href="${href}"]`);
    if (existing) return ok();
    const l = document.createElement("link");
    l.rel = "stylesheet"; l.href = href;
    l.onload = ok; l.onerror = () => { l.remove(); no(new Error("Could not load " + href)); };
    document.head.append(l);
  });
}
function loadAssetScript(src) {
  return new Promise((ok, no) => {
    if (window.BloodyPoker) return ok();
    const s = document.createElement("script");
    s.src = src; s.async = true;
    s.onload = ok; s.onerror = () => no(new Error("Could not load " + src));
    document.head.append(s);
  });
}
async function openBloodyPoker(joinCode) {
  section = "board";
  applySectionDom();
  if (!pokerReady) {
    if (!pokerLoading) {
      pokerLoading = (async () => {
        await Promise.all([
          loadAssetStyle(new URL("poker.css", base).toString()),
          loadAssetScript(new URL("poker.js", base).toString()),
        ]);
        await window.BloodyPoker.init({
          base,
          mount: $("poker"),
          playSound: menuSound,
          isMuted: () => muted,
          onMuteToggle: () => { setMuted(!muted); },
          onExit: exitBloodyPoker,
        });
        pokerReady = true;
      })();
      sync();
    }
    try {
      await pokerLoading;
    } catch (e) {
      pokerLoading = null;
      say("Could not download Bloody Poker. Check your connection and try again.");
      return;
    }
    pokerLoading = null;
  }
  pokerActive = true;
  $("home").hidden = true;
  $("setup").hidden = true;
  $("play").hidden = true;
  $("poker").hidden = false;
  document.body.dataset.screen = "poker";
  sync();
  window.BloodyPoker.open(joinCode || "");
}
function exitBloodyPoker() {
  pokerActive = false;
  $("poker").hidden = true;
  section = "board";
  applySectionDom();
  show("home");
  freshen();
}
async function exportAll() {
  let any = false;
  for (let card = 0; card < saveKeys().length; card++) any = await exportSave(card, true) || any;
  if (!any) say(saveKeys().length ? "There is nothing saved yet." : "Open a game first.");
}
function askImport(card) {
  const key = saveKeys()[card];
  if (!key) return say("Open a game first.");
  if ((kind === "nes" || kind === "snes" || kind === "gbc") && !session?.ready) return say("Start the game, then import its save from the pause menu.");
  importing = { card, key, turn }; $("savefile").value = ""; $("savefile").click();
}
// The drawn menu has one Import: on PSX, ask which card. The tap on the card opens the file picker.
function menuImport() {
  if (saveKeys().length > 1) $("ask").showModal();
  else askImport(0);
}
// Menu and table cues are immediate feedback. A suspended tab must not build a playlist.
const cues = new Set();
function menuSound(samples, frames) {
  if (muted || !audio || audio.state !== "running") return;
  const buf = audio.createBuffer(2, frames, 48000);
  for (let ch = 0; ch < 2; ch++) {
    const out = buf.getChannelData(ch);
    for (let i = 0; i < frames; i++) out[i] = samples[i * 2 + ch];
  }
  const src = audio.createBufferSource();
  src.buffer = buf; src.connect(gain);
  if (cues.size >= 4) {
    const oldest = cues.values().next().value;
    oldest.stop();
    cues.delete(oldest);
  }
  cues.add(src);
  src.onended = () => { cues.delete(src); src.disconnect(); };
  src.start();
}
let toastTimer = 0;
function toast(text, stay) {
  $("toast").textContent = text;
  clearTimeout(toastTimer);
  if (!stay) toastTimer = setTimeout(() => { $("toast").textContent = ""; }, 4000);
}

/* ---------- screens ---------- */
function show(screen) {
  document.body.dataset.screen = screen;
  $("home").hidden = screen !== "home";
  $("setup").hidden = screen !== "setup";
  $("play").hidden = screen !== "play";
  if ($("poker")) $("poker").hidden = screen !== "poker";
  placeCredit();
  window.scrollTo(0, 0);
  sync();
}

function openConsole(name) {
  if (name !== kind) picked = null;
  turn++;
  kind = name;
  document.body.dataset.console = name;
  const c = CONSOLES[name];
  $("setup-title").textContent = c.name;
  $("file").multiple = name === "psx";
  // iOS greys out types it does not know, so the list is only a hint elsewhere.
  const apple = /iP(hone|ad|od)/.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
  if (apple) $("file").removeAttribute("accept"); else $("file").accept = c.ext.map(e => "." + e).join(",");
  say("", $("msg"));
  fillHelp();
  showPicked();
  show("setup");
  refreshExtras();
}

function goHome() {
  turn++;
  picked = null;
  saving = false; message = "";
  show("home");
  const b = document.querySelector('[data-console="' + kind + '"].choice');
  if (b) b.focus({ preventScroll: true });
}

/* ---------- keys ---------- */
const binds = {};                   // console -> { key code: button name }
const defaultKeys = name => ({ ...CONSOLES[name].keys, ...PAGE_KEYS });
const bindable = name => Object.values(defaultKeys(name)).filter((n, i, list) => list.indexOf(n) === i);
{
  let kept = {};
  try { kept = JSON.parse(localStorage.getItem("keys")) || {}; } catch (e) {}
  for (const name in CONSOLES) {
    const names = bindable(name), own = kept[name];
    const good = own && typeof own === "object" && Object.values(own).every(n => names.includes(n)) && names.every(n => Object.values(own).includes(n));
    binds[name] = good ? own : defaultKeys(name);
  }
}
function keepKeys() {
  try { localStorage.setItem("keys", JSON.stringify(binds)); }
  catch (e) { toast("The keys will not be kept in this browser."); }
}
// Key codes name places on a US keyboard; where the browser tells, show what is printed there.
let layoutMap = null;
if (navigator.keyboard && navigator.keyboard.getLayoutMap) navigator.keyboard.getLayoutMap().then(m => { layoutMap = m; }, () => {});
const ARROWS = { ArrowUp: "\u2191", ArrowDown: "\u2193", ArrowLeft: "\u2190", ArrowRight: "\u2192" };
function keyLabel(code) {
  if (ARROWS[code]) return ARROWS[code];
  const printed = layoutMap && layoutMap.get(code);
  if (printed && printed.trim()) return printed.toUpperCase();
  return code.replace(/^(Key|Digit)/, "").replace(/^Numpad/, "Num ").replace(/^(Shift|Control|Alt)(Left|Right)$/, "$2 $1");
}
const keyOf = (name, button) => Object.keys(binds[name]).find(code => binds[name][code] === button);

// Gives a button a new key. If another button had that key, it takes the old one.
function bind(name, button, code) {
  const map = binds[name], other = map[code], old = keyOf(name, button);
  if (other === button) return;
  for (const c in map) if (map[c] === button) delete map[c];
  map[code] = button;
  if (other && !keyOf(name, other)) {
    map[old] = other;
    toast(titleOf(other) + " is now " + keyLabel(old) + ".");
  }
  keepKeys();
}
const titleOf = button => KEY_NAMES[button] || button[0].toUpperCase() + button.slice(1);

let waiting = null;                 // { name, button, el } while the next key press is the new key
function stopWaiting() {
  if (!waiting) return;
  const { name, button, el } = waiting;
  waiting = null;
  el.classList.remove("wait");
  el.textContent = keyLabel(keyOf(name, button));
}
function waitForKey(name, button, el) {
  stopWaiting();
  waiting = { name, button, el };
  el.classList.add("wait");
  el.textContent = "Press a key";
  el.setAttribute("aria-label", titleOf(button) + ": press a key");
}
window.addEventListener("keydown", e => {
  if (!waiting) return;
  e.preventDefault(); e.stopImmediatePropagation();
  if (e.repeat) return;
  if (e.code === "Escape") return stopWaiting();
  // These belong to the browser or the system.
  if (!e.code || e.ctrlKey || e.altKey || e.metaKey || /^(Control|Alt|Meta|OS|F\d|CapsLock|ContextMenu|Unidentified)/.test(e.code)) return;
  const { name, button, el } = waiting;
  bind(name, button, e.code);
  swallow = e.code;
  stopWaiting();
  refreshKeys();
  el.focus();
}, true);
// Letting go of Space would press the button that asked for the key.
let swallow = "";
window.addEventListener("keyup", e => { if (e.code === swallow) { swallow = ""; e.preventDefault(); } }, true);
window.addEventListener("pointerdown", e => { if (waiting && !waiting.el.contains(e.target)) stopWaiting(); }, true);

function keyList(dl, name) {
  dl.replaceChildren();
  const row = (what, value) => {
    const dt = document.createElement("dt"), dd = document.createElement("dd");
    dt.textContent = what; dd.append(value);
    dl.append(dt, dd);
  };
  for (const button of bindable(name)) {
    const b = document.createElement("button");
    b.type = "button"; b.className = "bind";
    b.dataset.bind = button; b.dataset.of = name;
    b.addEventListener("click", () => waitForKey(name, button, b));
    row(titleOf(button), b);
  }
  for (const [what, key] of FIXED_HELP) row(what, key);
  const again = document.createElement("button");
  again.type = "button"; again.className = "btn again"; again.textContent = "Reset keys";
  again.addEventListener("click", () => { stopWaiting(); binds[name] = defaultKeys(name); keepKeys(); refreshKeys(); });
  dl.append(again);
  refreshKeys();
}
function refreshKeys() {
  for (const b of all("[data-bind]")) {
    if (waiting && waiting.el === b) continue;
    b.textContent = keyLabel(keyOf(b.dataset.of, b.dataset.bind));
    b.setAttribute("aria-label", titleOf(b.dataset.bind) + ": " + b.textContent + ". Change");
  }
}
function fillHelp() {
  for (const dl of all("#setup .keys, #menu .keys")) keyList(dl, kind);
}
// The drawn menu has no key list, so a keyboard gets a small "Keys" word beside it.
const hasKeyboard = window.matchMedia("(any-pointer: fine)"), coarse = window.matchMedia("(pointer: coarse)");
let keyed = false;
function openHelp() {
  const box = $("help-lists");
  box.replaceChildren();
  const names = document.body.dataset.screen === "home" ? Object.keys(CONSOLES) : [kind];
  for (const name of names) {
    const title = document.createElement("h3"), dl = document.createElement("dl");
    title.textContent = CONSOLES[name].name; dl.className = "keys";
    box.append(title, dl);
    keyList(dl, name);
  }
  $("help").showModal();
}

/* ---------- opening files ---------- */
// Consoles this build cannot play yet.

async function choose(list) {
  const files = Array.from(list);
  if (!files.length) return;
  if (session) return changeDisc(files);
  say("", $("msg"));
  picked = null;
  showPicked();
  const mine = ++turn;
  let found = null, why = "";
  try {
    found = kind === "gba" ? await checkGba(files)
      : kind === "nes" ? await checkNes(files)
      : kind === "snes" ? await checkSnes(files)
      : kind === "gbc" ? await checkGbc(files)
      : await checkPsx(files);
  }
  catch (e) { why = e.message; }
  if (mine !== turn) return;
  picked = found;
  if (why) say(why, $("msg"));
  showPicked();
  await refreshExtras();
  if (!picked || mine !== turn) return;
  if (ui && ui.on) play();
  else {
    if (picked.note) say(picked.note, $("msg"));
    $("go").focus();
  }
}

const onDisc = s => s.kind === "psx" && s.game.media !== "exe";
// Another disc for the game that is running.
async function changeDisc(files) {
  const s = session;
  const note = $("menu-msg");
  let found;
  say("", note);
  try {
    found = await checkPsx(files);
    if (found.media === "exe") throw new Error("That is a program, not a disc.");
  } catch (e) { return say(e.message, note); }
  if (session !== s || !s.paused) return;
  if (found.media === "pack" && !s.scratch) claimScratch(s);
  s.ready = false;
  $("loading").hidden = false;
  $("loading").textContent = "Changing disc";
  sync();
  s.worker.postMessage({ t: "swap", media: found.media, files: found.files, cue: found.cue, sbi: found.sbi, scratch: s.scratch });
}

// A short-lived worker for one question about a file, answered by unpack.wasm.
function ask(message) {
  return new Promise((ok, no) => {
    let w;
    try { w = new Worker(new URL("worker.js", base)); }
    catch (e) { return no(new Error("Could not start the unpacker.")); }
    const done = (fn, v) => { w.terminate(); fn(v); };
    w.onmessage = e => e.data.t === "failed" ? done(no, new Error(e.data.msg)) : done(ok, e.data);
    w.onerror = () => done(no, new Error("Could not load the unpacker. Reload the page."));
    w.postMessage(message);
  });
}
async function probe(name, files) {
  // A big archive can take a while, so this stays up until there is an answer.
  toast("Opening the file.", true);
  try { return await ask({ t: "probe", console: name, files }); }
  finally { toast(""); }
}

async function checkGba(files) {
  if (files.length !== 1) throw new Error("Pick one .gba file.");
  let f = files[0], label = f.name, note = "";
  if (["zip", "7z"].includes(ext(f.name))) {
    const r = await probe("gba", files);
    f = new File([r.data], r.name);
    note = r.note;
  } else if (!["gba", "agb", "bin"].includes(ext(f.name))) throw new Error(f.name + " is not a .gba file.");
  if (f.size > 32 * MIB) throw new Error("A GBA game is at most 32 MB.");
  if (f.size < 192) throw new Error(f.name + " is too small to be a game.");
  const head = new Uint8Array(await f.slice(0, 192).arrayBuffer());
  if (head[0xB2] !== 0x96) throw new Error(f.name + " is not a GBA game.");
  const word = new TextDecoder().decode(head.slice(0xA0, 0xB0)).replace(/[^\x20-\x7e]/g, "").trim();
  return { media: "gba", files: [f], label, note, saveKeys: ["gba:" + (word || stem(f.name))] };
}

async function checkNes(files) {
  if (files.length !== 1) throw new Error("Pick one .nes file.");
  let f = files[0], label = f.name, note = "";
  if (["zip", "7z"].includes(ext(f.name))) {
    const r = await probe("nes", files);
    f = new File([r.data], r.name);
    note = r.note;
  } else if (ext(f.name) !== "nes") throw new Error(f.name + " is not a .nes file.");
  if (f.size > 16 * MIB) throw new Error("A NES game is at most 16 MB.");
  if (f.size < 16) throw new Error(f.name + " is too small to be a game.");
  const head = new Uint8Array(await f.slice(0, 16).arrayBuffer());
  if (head[0] !== 0x4E || head[1] !== 0x45 || head[2] !== 0x53 || head[3] !== 0x1A) throw new Error(f.name + " is not a NES game.");
  return { media: "nes", files: [f], label, note, saveKeys: [await contentKey("nes", f)] };
}

// Keep the cartridge identity separate from the old, ambiguous filename keys.
async function contentKey(media, f) {
  if (!globalThis.crypto?.subtle) throw new Error("Open Bloodline over HTTPS or on localhost to identify cartridges for saves.");
  // Match the copier header rule in snes/cart.blood.
  const bytes = media === "snes" && (f.size & 1023) === 512 ? f.slice(512) : f;
  const digest = await crypto.subtle.digest("SHA-256", await bytes.arrayBuffer());
  const hex = Array.from(new Uint8Array(digest), b => b.toString(16).padStart(2, "0")).join("");
  return "cart:" + media + ":" + hex;
}

async function checkSnes(files) {
  if (files.length !== 1) throw new Error("Pick one SNES file.");
  let f = files[0], label = f.name, note = "";
  if (["zip", "7z"].includes(ext(f.name))) {
    const r = await probe("snes", files);
    f = new File([r.data], r.name);
    note = r.note;
  } else if (!["sfc", "smc", "swc", "fig"].includes(ext(f.name))) throw new Error(f.name + " is not a SNES file.");
  if (f.size > 16 * MIB + 512) throw new Error("A SNES game is at most 16 MB.");
  if (f.size < 32 * 1024) throw new Error(f.name + " is too small to be a game.");
  return { media: "snes", files: [f], label, note, saveKeys: [await contentKey("snes", f)] };
}

async function checkGbc(files) {
  if (files.length !== 1) throw new Error("Pick one .gbc or .gb file.");
  let f = files[0], label = f.name, note = "";
  if (["zip", "7z"].includes(ext(f.name))) {
    const r = await probe("gbc", files);
    f = new File([r.data], r.name);
    note = r.note;
  } else if (!["gbc", "gb"].includes(ext(f.name))) throw new Error(f.name + " is not a .gbc or .gb file.");
  if (f.size > 8 * MIB) throw new Error("A GBC game is at most 8 MB.");
  if (f.size < 32 * 1024) throw new Error(f.name + " is too small to be a game.");
  return { media: "gbc", files: [f], label, note, saveKeys: [await contentKey("gbc", f)] };
}

const psxKeys = ["ps1:card1", "ps1:card2"];

async function checkPsx(all) {
  // A .sbi goes with its disc: the one named like the disc, or the only one picked.
  const sbis = all.filter(f => ext(f.name) === "sbi"), files = all.filter(f => ext(f.name) !== "sbi");
  if (sbis.length && !files.length) throw new Error("Also pick the disc. Select it together with the .sbi.");
  const found = await checkDisc(files);
  const sbi = sbis.find(f => stem(f.name).toLowerCase() === stem(found.label).toLowerCase()) || (sbis.length === 1 ? sbis[0] : null);
  if (sbi && sbi.size > MIB) throw new Error(sbi.name + " is not a .sbi file.");
  return { ...found, sbi };
}

async function checkDisc(files) {
  if (files.some(f => ext(f.name) !== "cue" && PACKED.includes(ext(f.name)))) {
    const r = await probe("psx", files);
    const main = PACKED.map(e => files.find(f => ext(f.name) === e)).find(Boolean);
    return { media: "pack", files, label: main.name, note: r.note, saveKeys: psxKeys };
  }
  const cues = files.filter(f => ext(f.name) === "cue");
  if (cues.length > 1) throw new Error("Pick one .cue at a time.");
  if (cues.length === 1) {
    const cue = cues[0];
    if (cue.size > 64 * 1024) throw new Error(cue.name + " is not a .cue file.");
    const names = [];
    for (const line of (await cue.text()).split(/\r?\n/)) {
      const m = line.trim().match(/^FILE\s+(?:"([^"]*)"|(\S+))\s+\S+$/i);
      if (m) names.push(baseName(m[1] !== undefined ? m[1] : m[2]));
    }
    if (!names.length) throw new Error(cue.name + " lists no disc files.");
    const found = names.map(n => files.find(f => f.name.toLowerCase() === n.toLowerCase()));
    const missing = names.filter((n, i) => !found[i]);
    if (missing.length) throw new Error("Also pick " + missing.join(", ") + ". Select the .cue and its .bin files together.");
    return { media: "cue", cue, files: found, label: cue.name, saveKeys: psxKeys };
  }
  if (files.length !== 1) throw new Error("Several files need their .cue. Select the .cue and its .bin files together.");
  const f = files[0], e = ext(f.name);
  if (e === "exe" || e === "psexe" || e === "ps-exe") {
    if (f.size > 8 * MIB || f.size < 2048 || (await f.slice(0, 8).text()) !== "PS-X EXE") throw new Error(f.name + " is not a PSX program.");
    return { media: "exe", files: [f], label: f.name, saveKeys: psxKeys };
  }
  if (!["bin", "iso", "img"].includes(e)) throw new Error(f.name + " is not a PSX file. Use .chd, .pbp, .cue with .bin, .bin, .iso, .img, .ccd, .mds, .toc, .ecm, .m3u, .exe, .zip or .7z.");
  if (f.size < 2048) throw new Error(f.name + " is too small to be a disc.");
  if (f.size > 900 * MIB) throw new Error(f.name + " is too big for a PSX disc.");
  return { media: "image", files: [f], label: f.name, saveKeys: psxKeys };
}

function showPicked() {
  $("picked").hidden = !picked;
  $("picked-name").textContent = picked ? picked.label : "";
  $("open").classList.toggle("main", !picked);
  $("open").textContent = picked ? "Open another" : "Open game";
  sync();
}

/* ---------- saves and BIOS ---------- */
const saveKeys = () => kind === "psx" ? psxKeys : picked ? picked.saveKeys : [];
const saveLabel = card => kind === "psx" ? "Memory card " + (card + 1) : "Save";
const saveName = card => kind === "psx" ? "memory-card-" + (card + 1) + ".mcr" : stem(picked.files[0].name) + (kind === "snes" ? ".srm" : ".sav");

async function refreshExtras() {
  const keys = saveKeys();
  for (const box of all(".saves")) {
    box.replaceChildren();
    for (let card = 0; card < keys.length; card++) {
      const row = document.createElement("div"), label = document.createElement("span");
      row.className = "row"; label.textContent = saveLabel(card);
      const make = (text, fn) => {
        const b = document.createElement("button");
        b.type = "button"; b.className = "btn"; b.textContent = text;
        b.setAttribute("aria-label", text + " " + saveLabel(card).toLowerCase());
        b.dataset.act = text.toLowerCase() + "-" + card;
        b.addEventListener("click", fn);
        return b;
      };
      row.append(label, make("Export", () => exportSave(card)), make("Import", () => askImport(card)));
      box.append(row);
    }
  }
  $("bios-box").hidden = kind !== "psx";
  if (kind === "psx") {
    const bios = await get("bios");
    biosLoaded = !!bios;
    $("bios-state").textContent = bios ? "Your BIOS is loaded" : "";
    $("bios-load").hidden = !!bios;
    $("bios-remove").hidden = !bios;
  }
  sync();
}

async function exportSave(card, quiet) {
  if (!quiet) say("");
  const key = saveKeys()[card];
  if (session) await flush(session);
  const data = await get(key);
  if (!data) { if (!quiet) say("There is nothing saved yet."); return false; }
  const a = document.createElement("a");
  a.href = URL.createObjectURL(new Blob([data], { type: "application/octet-stream" }));
  a.download = saveName(card);
  document.body.append(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 30000);
  return true;
}

async function importSave(file) {
  if (!importing || importing.turn !== turn) return;
  const { card, key } = importing, s = session;
  importing = null;
  if (key !== saveKeys()[card]) return;
  say("");
  const here = { game: { saveKeys: [key] }, locks: [] };
  // Bound the read here. The cartridge core knows the exact size, including mixed NES 2.0 RAM and MBC3 RTC trailers.
  const cartridge = kind === "nes" || kind === "snes" || kind === "gbc";
  if (cartridge && !s?.ready) return say("Open a game first.");
  const fits = cartridge ? file.size > 0 && file.size <= (kind === "nes" ? 32768 : kind === "gbc" ? 131072 + 48 : 131072)
    : kind === "psx" ? file.size === 131072 : [512, 8192, 32768, 65536, 131072].includes(file.size);
  const wrong = kind === "psx" ? "A memory card file is exactly 128 KB." : file.name + " is not a " + CONSOLES[kind].name + " save.";
  // Some emulators put a header before the card: DexDrive .gme, VGS, PSP .vmp.
  const wrapped = kind === "psx" && [131136, 131200, 134976].includes(file.size);
  if (!fits && !wrapped) return say(wrong);
  let data = await file.arrayBuffer();
  if (wrapped) {
    try { data = (await ask({ t: "card", data })).data; }
    catch (e) { return say(e.message); }
    if (!data) return say(wrong);
  }
  if (session !== s || key !== saveKeys()[card]) return;
  if (s ? !s.keeps : !await holdSaves(here)) return say("Another tab is using these saves. Close its game first.");
  if (s) {
    await flush(s);
    if (session !== s) return;
    const reply = new Promise(done => { s.imported = done; });
    s.worker.postMessage({ t: "import", card, data: data.slice(0) });
    const r = await reply;
    if (!r.ok) return say(r.msg || "That save could not be loaded.");
    if (kind === "nes" && r.size < data.byteLength) data = data.slice(0, r.size);
    s.dirty.delete(card);
  }
  try {
    if (session !== s || key !== saveKeys()[card]) return;
    await put(key, data);
  } catch (e) { return say("This browser would not keep the save."); }
  finally { freeSaves(here); }
  say(saveLabel(card) + " imported." + (session ? " The game restarted." : ""));
}

async function loadBios(file) {
  say("", $("msg"));
  if (file.size !== 512 * 1024) return say("A PSX BIOS is exactly 512 KB.", $("msg"));
  try { await put("bios", await file.arrayBuffer()); }
  catch (e) { return say("This browser would not keep the BIOS.", $("msg")); }
  refreshExtras();
}

/* ---------- sound ---------- */
let audio = null, gain = null, node = null, moduleReady = null;
let muted = false;
try { muted = localStorage.getItem("muted") === "true"; } catch {}
function unlockAudio() {
  const AC = window.AudioContext || window.webkitAudioContext;
  if (!AC) return;
  if (!audio) {
    soundKind();
    try { audio = new AC({ sampleRate: 48000, latencyHint: "interactive" }); } catch (e) { audio = new AC(); }
    gain = audio.createGain();
    gain.gain.value = muted ? 0 : 1;
    gain.connect(audio.destination);
    moduleReady = audio.audioWorklet ? audio.audioWorklet.addModule(new URL("worklet.js", base)) : Promise.reject(new Error("no worklet"));
    moduleReady.catch(() => {});
  }
  if (audio.state !== "running") audio.resume().catch(() => {});
}
// Touch browsers let sound start or come back only when a finger lifts, not when it goes down.
// iOS stops it for the file window, a call or another app, and can leave it "running" but still.
let soundAt = -1, still = 0, hinted = false;
function wakeAudio(event) {
  if (muted || !event.isTrusted || event.target.closest?.("[data-mute], #pk-mute, [data-action=sound]")) return;
  if (!audio) return unlockAudio();
  if (audio.state === "running" && still > 3) { still = 0; audio.suspend().then(() => audio.resume()).catch(() => {}); }
  else if (audio.state !== "running") audio.resume().catch(() => {});
}
for (const type of ["pointerup", "touchend", "click", "keydown"]) window.addEventListener(type, wakeAudio, true);
// Looked at four times a second while a game runs.
function watchSound() {
  if (!audio) return;
  still = audio.currentTime === soundAt ? still + 1 : 0;
  soundAt = audio.currentTime;
  if (!still) hinted = false;
  if (still < 6 || muted || hinted) return;
  hinted = true;
  audio.resume().catch(() => {});
  toast("The sound has stopped. Tap any button to bring it back.");
}
// As a player of sound, not a page that beeps: the silent switch of an iPhone would mute that.
function soundKind() {
  try { if (navigator.audioSession) navigator.audioSession.type = muted ? "auto" : "playback"; } catch (e) {}
}
async function connectAudio(link) {
  try {
    await moduleReady;
    if (!node) {
      node = new AudioWorkletNode(audio, "feed", { numberOfInputs: 0, outputChannelCount: [2] });
      node.connect(gain);
    }
    node.port.postMessage({ link }, [link]);
    return true;
  } catch (e) { return false; }
}
function setMuted(v) {
  muted = v;
  soundKind();
  try { localStorage.setItem("muted", String(v)); } catch {}
  if (v) {
    for (const src of cues) src.stop();
    cues.clear();
  } else {
    unlockAudio();
  }
  if (gain) gain.gain.value = v ? 0 : 1;
  showMute(v);
}
function showMute(v) {
  for (const b of all("[data-mute]")) {
    b.setAttribute("aria-pressed", String(v));
    b.textContent = v ? "Muted" : "Sound";
  }
}

/* ---------- unpacked discs ---------- */
// A disc taken out of an archive lies in the browser's storage while its game runs. Each game has
// its own folder, held by a lock, so another tab's game is left alone.
const SCRATCH = "unpack-";
function claimScratch(s) {
  s.scratch = SCRATCH + Date.now().toString(36) + "-" + Math.random().toString(36).slice(2, 8);
  if (navigator.locks) navigator.locks.request(s.scratch, () => new Promise(release => { s.release = release; })).catch(() => {});
}
async function removeScratch(root, name) {
  // A worker just stopped may hold its file a moment longer.
  for (let tries = 0; tries < 5; tries++) {
    try { return await root.removeEntry(name, { recursive: true }); }
    catch (e) { if (e.name === "NotFoundError") return; }
    await new Promise(done => setTimeout(done, 200));
  }
}
async function dropScratch(s) {
  if (!s.scratch) return;
  try { await removeScratch(await navigator.storage.getDirectory(), s.scratch); } catch (e) {}
  if (s.release) s.release();
}
// What a closed tab or a crash left behind.
async function sweepScratch() {
  try {
    const root = await navigator.storage.getDirectory();
    for await (const name of root.keys()) {
      if (!name.startsWith(SCRATCH)) continue;
      if (!navigator.locks) await removeScratch(root, name);
      else await navigator.locks.request(name, { ifAvailable: true }, lock => lock ? removeScratch(root, name) : null);
    }
  } catch (e) {}
}

/* ---------- sharper picture ---------- */
let sharp = 1;                      // what the player wants; session.sharp is what the device gives
try { sharp = [1, 2, 4].find(n => String(n) === localStorage.getItem("picture")) || 1; } catch (e) {}
function setSharp(n) {
  sharp = n;
  try { localStorage.setItem("picture", String(n)); } catch (e) {}
}
function sharpened(s, m) {
  s.sharp = m.scale;
  if (m.lost) toast("The device stopped drawing the sharper picture. It is back at 1x.");
  else if (m.scale < m.asked) toast("This device can only draw the picture at " + m.scale + "x.");
  if (m.scale < m.asked) setSharp(m.scale);
  // After a loss the player may try again, and the next game does.
  else if (m.lost) sharp = 1;
  if (s.paused) sync();
}

/* ---------- running ---------- */
async function play() {
  if (!picked || session) return;
  unlockAudio();
  const game = picked;
  const s = session = { kind, game, worker: null, ready: false, paused: false, dirty: new Map(), keeps: true, locks: [], flushes: new Map(), raf: 0, pending: 0, sharp: 1, analog: [false, false], rumble: [0, 0], shaken: 0 };
  say("", $("menu-msg"));
  $("loading").hidden = false;
  $("loading").textContent = "Loading";
  if (game.media === "pack") claimScratch(s);
  buildPads();
  showSticks();
  speeds.length = 0; $("fps").textContent = "";
  const screen = $("screen");
  const size = { psx: [320, 240], gba: [240, 160], nes: [256, 240], snes: [256, 224], gbc: [160, 144] }[kind] || [320, 240];
  screen.width = size[0]; screen.height = size[1];
  s.ctx = screen.getContext("2d", { alpha: false });
  show("play");
  layout();
  holdBack();
  stayAwake(true);
  screen.focus({ preventScroll: true });

  const bios = kind === "psx" ? await get("bios") : null;
  s.keeps = await holdSaves(s);
  if (session !== s) return freeSaves(s);
  const saves = [];
  for (const key of game.saveKeys) saves.push((await get(key)) || null);
  const channel = new MessageChannel();
  const sounded = await connectAudio(channel.port1);
  if (session !== s) return;
  if (!sounded) toast("Sound is not available here.");
  // Said once the game runs: the messages of an unpacking disc would wipe it away.
  s.warn = !db ? "Saves will not be kept in this browser." : !s.keeps ? "Another tab is using these saves. What you save here will not be kept." : "";
  try { s.worker = new Worker(new URL("worker.js", base)); }
  catch (e) { return fatal("Could not start the emulator."); }
  s.worker.onmessage = e => fromWorker(s, e.data);
  s.worker.onerror = () => fatal("Could not load the emulator. Reload the page.");
  s.worker.postMessage({ t: "boot", core: kind, media: game.media, files: game.files, cue: game.cue, sbi: game.sbi, scratch: s.scratch, bios, saves, sharp: kind === "psx" ? sharp : 1, link: channel.port2 }, [channel.port2]);
}

function fromWorker(s, m) {
  if (session !== s) return;
  if (m.t === "frame") {
    const screen = $("screen");
    if (screen.width !== m.w || screen.height !== m.h) { screen.width = m.w; screen.height = m.h; }
    // Whole dots for the console's own picture; a sharper one has more dots than the screen may have.
    screen.classList.toggle("fine", !!m.image);
    if (m.image) {
      s.ctx.drawImage(m.image, 0, 0);
      m.image.close();
      return s.worker.postMessage({ t: "buf" });
    }
    s.ctx.putImageData(new ImageData(new Uint8ClampedArray(m.buf), m.w, m.h), 0, 0);
    s.worker.postMessage({ t: "buf", buf: m.buf }, [m.buf]);
  } else if (m.t === "ticked") {
    s.pending--;
  } else if (m.t === "ready") {
    s.ready = true;
    $("loading").hidden = true;
    const note = [s.game.note, m.note, s.warn].filter(Boolean).join(" ");
    if (note) toast(note);
    else if (s.progressed) toast("");
    if (s.paused || document.hidden) s.worker.postMessage({ t: "pause" });
    sync();
    tellRoom();
    s.raf = requestAnimationFrame(loop);
  } else if (m.t === "save") {
    const key = s.game.saveKeys[m.card];
    if (!key || !s.keeps) return;
    s.dirty.set(m.card, m.data);
    put(key, m.data).catch(() => toast("The save could not be kept."));
  } else if (m.t === "flushed") {
    const done = s.flushes.get(m.id);
    if (done) { s.flushes.delete(m.id); done(); }
  } else if (m.t === "pads") {
    s.analog = m.analog;
    showSticks();
    s.rumble = m.rumble;
    if (s.paused) sync();
    shake(performance.now(), true);
  } else if (m.t === "sharp") {
    sharpened(s, m);
  } else if (m.t === "swapped") {
    s.ready = true;
    $("loading").hidden = true;
    toast("");
    if (!m.ok) { say(m.msg, $("menu-msg")); return sync(); }
    toast(m.msg || "The disc is changed.");
    resume();
  } else if (m.t === "imported") {
    if (s.imported) s.imported(m);
  } else if (m.t === "wait") {
    if (s.ready) { $("loading").hidden = !m.text; $("loading").textContent = m.text; }
  } else if (m.t === "progress") {
    s.progressed = true;
    $("loading").textContent = m.text;
    toast(m.text);
  } else if (m.t === "stats") {
    showSpeed(m);
    watchSound();
  } else if (m.t === "fatal") {
    fatal(m.msg);
  }
}

let flushId = 0;
function flush(s) {
  if (!s.worker || !s.ready) return Promise.resolve();
  return new Promise(done => {
    const id = ++flushId;
    s.flushes.set(id, done);
    s.worker.postMessage({ t: "flush", id });
    setTimeout(done, 1000);
  });
}

async function stop() {
  const s = session;
  if (!s) return;
  cancelAnimationFrame(s.raf);
  clearInput();
  await flush(s);
  if (session !== s) return;
  session = null;
  stayAwake(false);
  if (s.worker) s.worker.terminate();
  freeSaves(s);
  dropScratch(s);
  if (node) node.port.postMessage({});
  if ($("menu").open) $("menu").close();
  if (fullscreenElement()) exitFullscreen();
}

async function fatal(msg) {
  await stop();
  show("setup");
  say(msg, $("msg"));
  refreshExtras();
  // An update may have taken this page's files away.
  freshen(true);
}

function loop(now) {
  const s = session;
  if (!s) return;
  s.raf = requestAnimationFrame(loop);
  const pad = gamepads();
  shake(now);
  // A slow device must not build a queue of ticks: input would lag further and further behind.
  if (s.paused) return;
  pad.masks.forEach((m, i) => { padTaps[i] |= m & ~padMasks[i]; padMasks[i] = m; });
  if (s.pending >= 2) return;
  s.pending++;
  const own = mask(), taps = [tapped | padTaps[0], padTaps[1]];
  tapped = 0; padTaps.fill(0);
  s.worker.postMessage({ t: "tick", now, pads: [own | pad.masks[0], pad.masks[1]], taps, sticks: pad.sticks, lean: pad.lean });
}

function pause() {
  const s = session;
  if (!s || s.paused) return;
  s.paused = true;
  clearInput();
  shake(performance.now(), true);
  stayAwake(false);
  if (s.ready) s.worker.postMessage({ t: "pause" });
  refreshExtras();
  say("", $("menu-msg"));
  if (ui && ui.on) sync();
  else {
    if (!$("menu").open) $("menu").showModal();
    $("resume").focus();
  }
}
function resume() {
  const s = session;
  if (!s || !s.ready) return;
  unlockAudio();
  s.paused = false;
  saving = false; message = "";
  holdBack();
  stayAwake(true);
  if ($("menu").open) $("menu").close();
  sync();
  s.worker.postMessage({ t: "resume" });
  $("screen").focus({ preventScroll: true });
}

/* ---------- full screen ---------- */
const root = document.documentElement;
const canFull = !!(root.requestFullscreen || root.webkitRequestFullscreen);
const fullscreenElement = () => document.fullscreenElement || document.webkitFullscreenElement;
const exitFullscreen = () => (document.exitFullscreen || document.webkitExitFullscreen).call(document);
function toggleFull() {
  if (!canFull) return;
  if (fullscreenElement()) return void exitFullscreen();
  const p = (root.requestFullscreen || root.webkitRequestFullscreen).call(root);
  if (p && p.catch) p.catch(() => {});
}

/* ---------- speed ---------- */
const speeds = [];                  // the last second of the worker's counts
function showSpeed(m) {
  // After a pause, start counting again.
  if (speeds.length && m.at - speeds[speeds.length - 1].at > 700) speeds.length = 0;
  speeds.push(m);
  while (speeds.length > 5) speeds.shift();
  const first = speeds[0], span = m.at - first.at;
  if (span < 700) return;
  // While a disc loads the game runs ahead of its clock; that is not a speed to show.
  // One frame more or less in a second is only where the count was cut.
  const counted = (m.frames - first.frames) * 1000 / span, now = counted > m.rate - 1.5 ? m.rate : counted;
  $("fps").textContent = Math.round(now) + " fps";
  $("fps").classList.toggle("slow", now < m.rate * 0.95);
  if (timing) {
    const sum = k => speeds.slice(1).reduce((n, v) => n + v.spent[k], 0), each = k => (sum(k) / Math.max(1, m.frames - first.frames)).toFixed(1);
    $("fps").textContent += ` ${session.sharp}x run ${each("run")} gpu ${each("gpu")} show ${each("show")} late ${Math.round(m.spent.late)} wait ${sum("waits")} sound ${audio ? audio.state : "none"}${still ? " still" : ""} ${m.fill} gaps ${m.underruns}`;
  }
  ease(session, m, now);
}

const timing = new URLSearchParams(location.search).has("gpu");
// A sharper picture that the device cannot keep up with is taken down a step. Never while a disc loads or unpacks,
// and not again once the player has insisted.
function ease(s, m, now) {
  if (s.sharp < 2 || s.insisted || m.loading || now >= m.rate * 0.85) { s.slowSince = 0; return; }
  s.slowSince = s.slowSince || m.at;
  if (m.at - s.slowSince < 5000) return;
  s.slowSince = 0; s.eased = true;
  const to = s.sharp === 4 ? 2 : 1;
  toast("Picture " + s.sharp + "x is too much for this device. It is now at " + to + "x.");
  setSharp(to);
  s.worker.postMessage({ t: "sharp", scale: to });
}

/* ---------- controls ---------- */
const held = new Set();             // key codes
const pointers = new Map();         // pointerId -> { dpad, stick, names, at: where the stick leans }
let tapped = 0;                     // pressed since the last tick
const padTaps = [0, 0], padMasks = [0, 0];  // the same for controllers, and what they held last

const bitsOf = names => {
  let m = 0;
  for (const n of names) if (n != null) m |= 1 << CONSOLES[kind].bits[n];
  return m >>> 0;
};
function mask() {
  const names = [];
  for (const code of held) names.push(binds[kind][code]);
  for (const p of pointers.values()) names.push(...p.names);
  return bitsOf(names);
}
function paint() {
  const down = new Set();
  for (const p of pointers.values()) for (const n of p.names) down.add(n);
  for (const el of all("#pads [data-btn]")) el.classList.toggle("on", down.has(el.dataset.btn));
  for (const el of all("#pads .stick")) {
    const p = [...pointers.values()].find(p => p.stick === el), r = el.clientWidth * 0.24;
    el.classList.toggle("held", !!p);
    el.classList.toggle("deep", !!p && p.names.length > 0);
    el.firstChild.style.transform = p ? `translate(${p.at[0] * r}px,${p.at[1] * r}px)` : "";
  }
}
function clearInput() {
  held.clear(); pointers.clear(); tapped = 0; padTaps.fill(0); paint();
}

/* The sticks on the screen, there once the game or the player has switched them on. */
const lastStick = { l: 0, r: 0 };   // when each was last let go; a quick second press is L3 or R3
function showSticks() {
  const on = !!session && session.kind === "psx" && session.analog[0];
  if (root.classList.contains("sticks") === on) return;
  root.classList.toggle("sticks", on);
  if (!on) for (const [id, p] of pointers) if (p.stick) pointers.delete(id);
  paint(); layout();
}
function stickAt(el, x, y) {
  const r = el.getBoundingClientRect(), reach = r.width * 0.36;
  let dx = (x - r.left - r.width / 2) / reach, dy = (y - r.top - r.height / 2) / reach;
  const far = Math.hypot(dx, dy);
  if (far < 0.12) return [0, 0];
  if (far > 1) { dx /= far; dy /= far; }
  return [dx, dy];
}

function buildPads() {
  $("pads").replaceChildren($("pads-" + kind).content.cloneNode(true));
}

function dpadNames(rect, x, y) {
  const dx = x - (rect.left + rect.width / 2), dy = y - (rect.top + rect.height / 2);
  if (Math.hypot(dx, dy) < rect.width * 0.11) return [];
  const names = [], a = Math.atan2(dy, dx) * 180 / Math.PI;
  if (a > -157.5 && a < -22.5) names.push("up");
  if (a > 22.5 && a < 157.5) names.push("down");
  if (Math.abs(a) < 67.5) names.push("right");
  if (Math.abs(a) > 112.5) names.push("left");
  return names;
}
function buttonsAt(x, y) {
  const names = [];
  for (const el of all("#pads button[data-btn]")) {
    const r = el.getBoundingClientRect();
    if (x >= r.left - 4 && x <= r.right + 4 && y >= r.top - 4 && y <= r.bottom + 4) names.push(el.dataset.btn);
  }
  return names;
}
function track(e) {
  const p = pointers.get(e.pointerId);
  if (!p) return;
  if (p.stick) { p.at = stickAt(p.stick, e.clientX, e.clientY); paint(); return; }
  const before = bitsOf(p.names);
  p.names = p.dpad ? dpadNames(p.dpad.getBoundingClientRect(), e.clientX, e.clientY) : buttonsAt(e.clientX, e.clientY);
  tapped |= bitsOf(p.names) & ~before;
  paint();
}

$("pads").addEventListener("pointerdown", e => {
  if (!session) return;
  e.preventDefault();
  unlockAudio();
  const dpad = e.target.closest(".dpad"), stick = e.target.closest(".stick");
  const names = stick && e.timeStamp - lastStick[stick.dataset.stick] < 250 ? [stick.dataset.stick + "3"] : [];
  tapped |= bitsOf(names);
  pointers.set(e.pointerId, { dpad, stick, names, at: [0, 0] });
  if (e.target.releasePointerCapture && e.target.hasPointerCapture(e.pointerId)) e.target.releasePointerCapture(e.pointerId);
  track(e);
});
window.addEventListener("pointermove", track);
for (const type of ["pointerup", "pointercancel"]) window.addEventListener(type, e => {
  const p = pointers.get(e.pointerId);
  if (!p) return;
  // Only a short tap in the middle starts a double tap, so steering never presses L3.
  if (p.stick) lastStick[p.stick.dataset.stick] = !p.names.length && !p.at[0] && !p.at[1] ? e.timeStamp : 0;
  pointers.delete(e.pointerId);
  paint();
});
for (const type of ["touchstart", "touchmove", "touchend", "gesturestart", "dblclick"]) {
  $("play").addEventListener(type, e => {
    // Buttons outside the pad keep their click.
    if (!e.target.closest("#bar, #menu")) e.preventDefault();
  }, { passive: false });
}
$("play").addEventListener("contextmenu", e => e.preventDefault());

window.addEventListener("keydown", e => {
  const s = session;
  if (e.ctrlKey || e.metaKey || e.altKey || openDialog()) return;
  if (!s) {
    if (e.code === "KeyM" && !e.repeat && !$("sound-float").hidden) {
      setMuted(!muted);
      sync();
    }
    return;
  }
  const name = binds[s.kind][e.code];
  if (name === "pause" || (e.code === "Escape" && !s.paused)) {
    e.preventDefault();
    if (!e.repeat) s.paused ? resume() : pause();
    return;
  }
  if (s.paused) return;
  if (name === "mute") { if (!e.repeat) setMuted(!muted); return; }
  if (name === "full") { if (!e.repeat) toggleFull(); return; }
  if (!name) return;
  // Enter on a focused button still presses that button.
  if (e.code === "Enter" && e.target.closest && e.target.closest("button, a")) return;
  e.preventDefault();
  // A key still down from choosing Resume is not meant for the game.
  if (e.repeat && !held.has(e.code)) return;
  unlockAudio();
  touchOff();
  held.add(e.code);
  if (!e.repeat) tapped |= bitsOf([name]);
});
window.addEventListener("keyup", e => { held.delete(e.code); });
for (const type of ["blur", "orientationchange"]) window.addEventListener(type, clearInput);

/* ---------- controllers ---------- */
const PAD = { confirm: 0, back: 1, select: 8, start: 9, up: 12, down: 13, left: 14, right: 15, guide: 16 };
const PAD_KEYS = { [PAD.up]: "ArrowUp", [PAD.down]: "ArrowDown", [PAD.left]: "ArrowLeft", [PAD.right]: "ArrowRight" };
const padSeen = new Map();          // controller index -> { down, block, combo, next }
let padRaf = 0;

// Some keyboards and receivers show up as controllers too; the well-known layout goes first.
function padList() {
  const list = navigator.getGamepads ? Array.from(navigator.getGamepads()).filter(g => g && g.buttons.length >= 4) : [];
  return list.sort((a, b) => (b.mapping === "standard") - (a.mapping === "standard")).slice(0, 2);
}
const pressed = g => new Set(g.buttons.flatMap((b, n) => b.pressed ? [n] : []));
const axisOf = (g, n) => Math.abs(g.axes[n] || 0) < 0.12 ? 0 : g.axes[n];
function stickNames(g) {
  const x = axisOf(g, 0), y = axisOf(g, 1), names = [];
  if (x < -0.5) names.push("left");
  if (x > 0.5) names.push("right");
  if (y < -0.5) names.push("up");
  if (y > 0.5) names.push("down");
  return names;
}
function seen(g) {
  if (!padSeen.has(g.index)) padSeen.set(g.index, { down: null, block: new Set(), combo: 0, next: 0 });
  return padSeen.get(g.index);
}
// What is down right now belongs to the menu; the game only sees it after a release.
function holdBack() {
  for (const g of padList()) seen(g).block = pressed(g);
}

const stickByte = v => Math.max(0, Math.min(255, Math.round(128 + v * 127)));
// What the game sees.
function gamepads() {
  const out = { masks: [0, 0], lean: [0, 0], sticks: [[128, 128, 128, 128], [128, 128, 128, 128]] };
  const c = CONSOLES[session.kind];
  padList().forEach((g, i) => {
    const down = pressed(g), block = seen(g).block;
    for (const n of block) if (!down.has(n)) block.delete(n);
    const names = [];
    for (const n of down) if (c.pad[n] && !block.has(n)) names.push(c.pad[n]);
    // Until the game reads the sticks, the left one works as the arrows.
    out.lean[i] = bitsOf(stickNames(g));
    if (session.kind === "psx") out.sticks[i] = [2, 3, 0, 1].map(n => stickByte(axisOf(g, n)));
    out.masks[i] = bitsOf(names);
  });
  for (const p of pointers.values()) if (p.stick) {
    const n = p.stick.dataset.stick === "l" ? 2 : 0;
    p.at.forEach((v, k) => { out.sticks[0][n + k] = stickByte(v); });
  }
  return out;
}

const withSticks = () => !!session && session.kind === "psx" && (root.classList.contains("touch") || padList().some(g => g.axes.length >= 4));
// Controllers shake for a moment at a time, so a long shake is asked for again and again.
function shake(now, fresh) {
  const s = session;
  if (!s || (!fresh && (now - s.shaken < 150 || !(s.rumble[0] || s.rumble[1])))) return;
  s.shaken = now;
  padList().forEach((g, i) => {
    const motor = g.vibrationActuator, r = s.paused ? 0 : s.rumble[i];
    if (!motor || !motor.playEffect) return;
    motor.playEffect("dual-rumble", { duration: r ? 250 : 1, strongMagnitude: (r & 255) / 255, weakMagnitude: r >> 8 ? 1 : 0 }).catch(() => {});
  });
}

// Menus and pausing, for as long as a controller is connected.
function padTick(now) {
  const list = padList();
  padRaf = list.length ? requestAnimationFrame(padTick) : 0;
  for (const g of list) {
    const p = seen(g), down = pressed(g);
    for (const name of stickNames(g)) down.add(PAD[name]);
    const fresh = p.down ? Array.from(down).filter(n => !p.down.has(n)) : [];
    p.down = down;
    if (fresh.length) touchOff();
    if (session && !session.paused) {
      const both = down.size === 2 && down.has(PAD.select) && down.has(PAD.start);
      if (!both) p.combo = 0; else if (!p.combo) p.combo = now;
      if (fresh.includes(PAD.guide) || (both && now - p.combo > 500)) { p.combo = 0; pause(); }
      continue;
    }
    const way = Array.from(down).find(n => PAD_KEYS[n]);
    if (fresh.some(n => PAD_KEYS[n])) { p.next = now + 400; padMove(PAD_KEYS[fresh.find(n => PAD_KEYS[n])]); }
    else if (way && now > p.next) { p.next = now + 130; padMove(PAD_KEYS[way]); }
    if (fresh.includes(PAD.back)) padBack();
    else if (session && !openDialog() && (fresh.includes(PAD.guide) || fresh.includes(PAD.start))) resume();
    else if (fresh.includes(PAD.confirm) || fresh.includes(PAD.start)) padConfirm();
  }
}
const openDialog = () => ["ask", "help", "share"].map($).find(d => d.open) || null;
const drawn = () => !openDialog() && ui && ui.on;
// The plain screens and the small dialogs: step through their buttons.
function plainButtons() {
  const box = openDialog() || ($("menu").open ? $("menu") : $(document.body.dataset.screen));
  return Array.from(box.querySelectorAll("button")).filter(b => b.offsetParent !== null);
}
function padMove(code) {
  if (drawn()) return ui.press(code);
  const list = plainButtons(), at = list.indexOf(document.activeElement);
  const step = code === "ArrowUp" || code === "ArrowLeft" ? -1 : 1;
  const b = list[at < 0 ? 0 : (at + step + list.length) % list.length];
  if (b) b.focus();
}
function padConfirm() {
  const b = drawn() ? ui.chosen() : plainButtons().find(el => el === document.activeElement);
  if (!b) return padMove("ArrowDown");
  // Browsers open files and full screen only for a tap, click or key, never for a controller.
  const what = b.dataset.action || "";
  const guarded = ["open", "disc", "biosLoad", "fullscreen"].includes(what) || (what === "import" && saveKeys().length === 1)
    || b.matches("#open, #disc, #bios-load, [data-full], [data-card], [data-act^=import]");
  if (guarded && navigator.userActivation && !navigator.userActivation.isActive) {
    return toast(coarse.matches ? "Tap this one. Browsers don't let a controller do it." : "Click this one or press Enter. Browsers don't let a controller do it.");
  }
  b.click();
}
function padBack() {
  const d = openDialog();
  if (d) d.close();
  else if (drawn()) ui.press("Escape");
  else if (session) resume();
  else if (document.body.dataset.screen === "setup") goHome();
}
window.addEventListener("gamepadconnected", () => {
  toast("Controller ready. Hold Select + Start to pause.");
  if (!padRaf) padRaf = requestAnimationFrame(padTick);
});
window.addEventListener("gamepaddisconnected", e => {
  if (!padSeen.delete(e.gamepad.index)) return;
  if (coarse.matches && !padList().length) touchOn();
  if (session && !session.paused) { pause(); toast("Controller disconnected."); }
});

/* ---------- keeping the screen on ---------- */
// With a controller nobody touches the phone, and it would dim and lock mid-game.
let wake = null, wakeWanted = false;
async function stayAwake(on) {
  wakeWanted = on;
  if (!on) { if (wake) wake.release().catch(() => {}); wake = null; return; }
  if (wake || !navigator.wakeLock) return;
  try {
    const lock = await navigator.wakeLock.request("screen");
    if (!wakeWanted || wake) return void lock.release();
    wake = lock;
    lock.addEventListener("release", () => { if (wake === lock) wake = null; });
  } catch (e) {}
}

/* ---------- sharing ---------- */
const SHAPES = { story: [1080, 1920], post: [1440, 1080] };
const LINK = "https://games.musaddiqr.com/";
let shape = "story", shareFile = null, shareTurn = 0;
const canShareFiles = !!(navigator.canShare && navigator.canShare({ files: [new File([new Uint8Array(1)], "a.png", { type: "image/png" })] }));

function openShare() {
  if (openDialog()) return;
  const cards = !!(ui && ui.on && ui.cards);
  $("share-card").hidden = $("share-save").hidden = !cards;
  // Without a share sheet, saving the picture is the main thing to do.
  $("share-go").hidden = cards ? !canShareFiles : !navigator.share;
  $("share-save").classList.toggle("main", cards && !canShareFiles);
  $("share-msg").textContent = "";
  shareFile = null;
  $("share").showModal();
  if (cards) drawShare();
}
// The game's picture, a sharper one made no wider than a share picture can show.
function takeShot(s) {
  const from = $("screen"), k = Math.min(1, 720 / from.width);
  if (k === 1) return s.ctx.getImageData(0, 0, from.width, from.height);
  const cv = document.createElement("canvas"), g = cv.getContext("2d");
  cv.width = Math.round(from.width * k); cv.height = Math.round(from.height * k);
  g.imageSmoothingQuality = "high";
  g.drawImage(from, 0, 0, cv.width, cv.height);
  return g.getImageData(0, 0, cv.width, cv.height);
}
// The picture is ready before the tap: browsers only open the share sheet straight from one.
async function drawShare() {
  const turn = ++shareTurn, [w, h] = SHAPES[shape], cv = document.createElement("canvas"), s = session;
  shareFile = null;
  $("share-go").disabled = $("share-save").disabled = true;
  for (const b of all("[data-shape]")) b.setAttribute("aria-pressed", String(b.dataset.shape === shape));
  $("share-cv").dataset.now = shape;
  cv.width = w; cv.height = h;
  try {
    const g = cv.getContext("2d");
    const shot = s && s.ready ? takeShot(s) : null;
    const cardKind = { psx: 1, gba: 2, nes: 5, snes: 6, gbc: 7 }[kind] || 1;
    g.putImageData(ui.card(w, h, cardKind, shot), 0, 0);
    drawLogo(g, w, h);
    previewShare(cv);
    const blob = await new Promise(done => cv.toBlob(done, "image/png"));
    if (turn !== shareTurn) return;
    if (!blob) throw new Error("no picture");
    shareFile = new File([blob], "bloodline-" + shape + ".png", { type: "image/png" });
    $("share-go").disabled = $("share-save").disabled = false;
  } catch (e) {
    if (turn === shareTurn) $("share-msg").textContent = "Could not make the picture.";
  }
}
// Drawn at the size it is shown, halving first: shrinking the fine dots in one go loses lines.
function previewShare(full) {
  const cv = $("share-cv");
  cv.width = full.width; cv.height = full.height;
  const want = Math.max(1, Math.round(cv.getBoundingClientRect().width * (window.devicePixelRatio || 1)));
  let from = full;
  while (from.width > want * 2) {
    const half = document.createElement("canvas");
    half.width = from.width >> 1; half.height = from.height >> 1;
    half.getContext("2d").drawImage(from, 0, 0, half.width, half.height);
    from = half;
  }
  cv.width = want; cv.height = Math.round(want * full.height / full.width);
  const g = cv.getContext("2d");
  g.imageSmoothingQuality = "high";
  g.drawImage(from, 0, 0, cv.width, cv.height);
}
// The page's own logo, small at the bottom as everywhere else; higher in a story, clear of the app's buttons.
function drawLogo(g, w, h) {
  const tall = h > w, size = Math.min(w, h) * 0.024, k = size / 355;
  g.save();
  g.translate(w / 2 - 1283 * k / 2, tall ? h * 0.832 : h * 0.982 - size);
  g.scale(k, k); g.translate(0, 4);
  g.fillStyle = "#dc1f3a";
  const [drop, word] = $("credit").querySelectorAll("path");
  g.fill(new Path2D(word.getAttribute("d")));
  g.translate(-272.8, -229.24); g.scale(0.7706, 0.7706);
  g.fill(new Path2D(drop.getAttribute("d")));
  g.restore();
}
async function sendShare() {
  // Only the file: with a link beside it, some apps drop out of the list.
  const what = shareFile ? { files: [shareFile] } : { url: LINK };
  try { await navigator.share(what); }
  catch (e) { if (e.name !== "AbortError") $("share-msg").textContent = "Sharing did not work here. Save the image instead."; }
}
function saveShare() {
  if (!shareFile) return;
  const a = document.createElement("a"), url = URL.createObjectURL(shareFile);
  a.href = url; a.download = shareFile.name; a.click();
  setTimeout(() => URL.revokeObjectURL(url), 10000);
}
async function copyLink() {
  try { await navigator.clipboard.writeText(LINK); $("share-msg").textContent = "Link copied."; }
  catch (e) { $("share-msg").textContent = LINK; }
}

/* ---------- updates ---------- */
// Each release has its own address, so an open page can tell from the site's front page that there is
// a newer one. It reloads by itself, but never while a game or a file is open or being chosen.
const versionIn = text => (text.match(/\/v\/([0-9a-f]{16})\//) || [])[1];
const version = versionIn(base.href);
const updated = kept("updated"); // { to, screen, kind, failed }: why this page was reloaded, if it was
let picking = false, opening = 0, checking = false;
const idle = () => !session && !pokerActive && !pokerLoading && !picking && !opening && !waiting && !openDialog();
async function freshen(failed) {
  // A file that is picked but not played yet would be lost, unless it could not be played anyway.
  const free = () => idle() && (!picked || failed === true);
  if (checking || !version || document.hidden || !free()) return;
  checking = true;
  try {
    const reply = await fetch("/", { cache: "no-cache" });
    const now = reply.ok ? versionIn(await reply.text()) : null;
    // Reloading once for a version is enough: if that did not bring it, something keeps the old page.
    if (!now || now === version || (updated && updated.to === now) || !free()) return;
    sessionStorage.setItem("updated", JSON.stringify({ to: now, screen: document.body.dataset.screen, kind, failed: failed === true }));
    location.reload();
  } catch (e) {} finally { checking = false; }
}
setInterval(freshen, 60000);
window.addEventListener("online", freshen);
window.addEventListener("pageshow", e => { if (e.persisted) freshen(); });
// No update may reload the page under an open file window. Older browsers don't say when it closes without a
// choice: there the next tap ends the wait.
for (const id of ["file", "savefile", "biosfile"]) {
  $(id).addEventListener("click", () => { picking = true; });
  for (const type of ["change", "cancel"]) $(id).addEventListener(type, () => { picking = false; });
}
window.addEventListener("pointerdown", () => { picking = false; }, true);
async function whileOpening(work) {
  opening++;
  try { return await work; } finally { opening--; }
}

/* ---------- layout ---------- */
// A sharper picture is drawn in no more dots than it gets on the screen.
function tellRoom() {
  const s = session, box = $("screen").style, dots = window.devicePixelRatio || 1;
  if (!s || !s.ready || s.kind !== "psx") return;
  const w = Math.round(parseInt(box.width) * dots), h = Math.round(parseInt(box.height) * dots);
  if (!(w > 0 && h > 0) || s.room === w + "x" + h) return;
  s.room = w + "x" + h;
  s.worker.postMessage({ t: "room", w, h });
}
function layout() {
  if (!session) return;
  const screen = $("screen"), stage = $("stage").getBoundingClientRect();
  const a = CONSOLES[session.kind].aspect;
  const w = Math.floor(Math.min(stage.width, stage.height * a));
  screen.style.width = w + "px";
  screen.style.height = Math.floor(w / a) + "px";
  tellRoom();
  // Centred, the picture leaves half the slack below it. Lift it if that makes room for the logo.
  const slack = stage.height - Math.floor(w / a);
  const under = window.innerHeight - stage.bottom + slack / 2;
  const lift = under < 30 && under + slack / 2 >= 30 ? 30 - under : 0;
  screen.style.transform = lift ? "translateY(" + -lift + "px)" : "";
  placeCredit();
}
// The logo stays at the bottom centre; during play it hides if it would cover the picture or a button.
function placeCredit() {
  const credit = $("credit");
  credit.style.visibility = "";
  if (document.body.dataset.screen !== "play") return;
  const c = credit.getBoundingClientRect();
  // With the menu over the game, only the menu's own items matter.
  const over = $("mui").hidden ? "#screen, #pads [data-btn], #pads .dpad, #pads .stick, #bar button" : "#mui-items button";
  const covered = all(over).some(el => {
    const r = el.getBoundingClientRect();
    return r.width && c.left < r.right && c.right > r.left && c.top < r.bottom && c.bottom > r.top;
  });
  if (covered) credit.style.visibility = "hidden";
}
new ResizeObserver(layout).observe($("stage"));
window.addEventListener("resize", () => layout());

/* ---------- wiring ---------- */
for (const b of all(".choice")) for (const type of ["pointerenter", "focus"]) b.addEventListener(type, () => {
  for (const other of all(".choice")) other.classList.toggle("on", other === b);
});
for (const b of all("[data-card]")) b.addEventListener("click", () => { $("ask").close(); askImport(Number(b.dataset.card)); });
for (const b of all("[data-close]")) b.addEventListener("click", () => b.closest("dialog").close());
$("keys-float").addEventListener("click", openHelp);
for (const b of all("[data-share]")) b.addEventListener("click", openShare);
for (const b of all("[data-shape]")) b.addEventListener("click", () => { if (shape !== b.dataset.shape) { shape = b.dataset.shape; drawShare(); } });
$("share-go").addEventListener("click", sendShare);
$("share-save").addEventListener("click", saveShare);
$("share-link").addEventListener("click", copyLink);
for (const id of ["help", "menu"]) $(id).addEventListener("close", stopWaiting);
// After a click on the bar, keys belong to the game again, not to the clicked button.
$("bar").addEventListener("click", e => { if (e.detail && session && !session.paused) $("screen").focus({ preventScroll: true }); });
window.addEventListener("keydown", () => { if (!keyed) { keyed = true; sync(); } });
for (const b of all(".choice[data-console]")) b.addEventListener("click", () => openConsole(b.dataset.console));
for (const t of all(".sec-tab")) t.addEventListener("click", () => {
  if (t.dataset.section === "board") openBoardGames();
  else openEmulators();
});
for (const b of all("[data-board=\"poker\"]")) b.addEventListener("click", () => { unlockAudio(); openBloodyPoker(""); });
$("back").addEventListener("click", goHome);
$("open").addEventListener("click", () => {
  $("file").value = ""; $("file").click(); });
$("file").addEventListener("change", e => whileOpening(choose(e.target.files)));
$("savefile").addEventListener("change", e => { if (e.target.files[0]) whileOpening(importSave(e.target.files[0])); });
$("savefile").addEventListener("cancel", () => { importing = null; });
$("bios-load").addEventListener("click", () => { $("biosfile").value = ""; $("biosfile").click(); });
$("biosfile").addEventListener("change", e => { if (e.target.files[0]) whileOpening(loadBios(e.target.files[0])); });
$("bios-remove").addEventListener("click", async () => {
  try { await del("bios"); } catch (e) { say("Could not remove the BIOS.", $("msg")); }
  refreshExtras();
});
$("go").addEventListener("click", play);
$("pause").addEventListener("click", pause);
$("resume").addEventListener("click", resume);
$("reset").addEventListener("click", () => { if (session && session.ready) { session.worker.postMessage({ t: "reset" }); resume(); } });
$("analog").addEventListener("click", () => { if (session && session.ready) { session.worker.postMessage({ t: "analog" }); } });
$("picture").addEventListener("click", () => {
  if (!session || !session.ready) return;
  setSharp(sharp === 1 ? 2 : sharp === 2 ? 4 : 1);
  // Turned up again after it was taken down: leave it to the player.
  if (session.eased && sharp > 1) session.insisted = true;
  session.worker.postMessage({ t: "sharp", scale: sharp });
});
$("disc").addEventListener("click", () => { if (session && session.ready) { $("file").value = ""; $("file").click(); } });
$("quit").addEventListener("click", async () => {
  await stop();
  goHome();
  freshen();
});
$("menu").addEventListener("cancel", e => { e.preventDefault(); resume(); });
showMute(muted);
for (const b of all("[data-mute]")) b.addEventListener("click", () => { setMuted(!muted); sync(); });
for (const b of all("[data-full]")) { b.hidden = !canFull; b.addEventListener("click", toggleFull); }
for (const b of all("[data-keys]")) b.addEventListener("click", () => {
  const dl = $(b.getAttribute("aria-controls"));
  dl.hidden = !dl.hidden;
  b.setAttribute("aria-expanded", String(!dl.hidden));
});

window.addEventListener("dragover", e => { e.preventDefault(); document.body.classList.add("dragging"); });
window.addEventListener("dragleave", e => { if (!e.relatedTarget) document.body.classList.remove("dragging"); });
window.addEventListener("drop", e => {
  e.preventDefault();
  document.body.classList.remove("dragging");
  if (session || !e.dataTransfer.files.length) return;
  const files = Array.from(e.dataTransfer.files);
  // .bin and archives may be more than one console's: they go to the one on screen (or PSX for .bin from home).
  const allConsoles = Object.keys(CONSOLES);
  const only = name => files.some(f => CONSOLES[name].ext.includes(ext(f.name)) && !allConsoles.some(o => o !== name && CONSOLES[o].ext.includes(ext(f.name))));
  const shared = files.some(f => allConsoles.filter(n => CONSOLES[n].ext.includes(ext(f.name))).length > 1);
  const unique = allConsoles.find(only);
  const want = unique || (!shared ? null : !$("setup").hidden ? kind : files.some(f => ext(f.name) === "bin") ? "psx" : kind);
  if (want && (want !== kind || $("setup").hidden)) openConsole(want);
  if (!want && $("setup").hidden) openConsole(kind);
  whileOpening(choose(files));
});

document.addEventListener("visibilitychange", () => {
  if (document.hidden) {
    pause();
    if (session) flush(session);
  } else freshen();
});
window.addEventListener("pagehide", () => {
  const s = session;
  if (!s || !db) return;
  if (s.worker) s.worker.postMessage({ t: "flush", id: 0 });
  for (const [card, data] of s.dirty) {
    try { db.transaction("kv", "readwrite").objectStore("kv").put(data, s.game.saveKeys[card]); } catch (e) {}
  }
});

// Touch controls show on touch screens, or as soon as a finger is used. A controller or keyboard puts
// them away and gives the picture their room; touching the game brings them back.
function touchOn() {
  if (root.classList.contains("touch")) return;
  root.classList.add("touch"); layout();
}
function touchOff() {
  if (pointers.size || !session || !root.classList.contains("touch")) return;
  root.classList.remove("touch"); layout();
}
if (coarse.matches) touchOn();
window.addEventListener("touchstart", e => {
  if (!session || e.target.closest("#stage, #pads")) touchOn();
}, { passive: true });

sweepScratch();
const inviteRoom = (new URLSearchParams(window.location.search).get("poker") || "").trim().toUpperCase();
const savedPoker = kept("pokerSeat");
const hasSavedPoker = !!(savedPoker && typeof savedPoker.roomCode === "string" && savedPoker.roomCode &&
  typeof savedPoker.seatToken === "string" && savedPoker.seatToken);
if (inviteRoom) {
  openBloodyPoker(inviteRoom);
} else if (hasSavedPoker) {
  openBloodyPoker("");
} else if (updated && updated.to === version && updated.screen !== "home" && CONSOLES[updated.kind]) openConsole(updated.kind);
else show("home");
if (updated && updated.to === version) toast("Bloodline was updated." + (updated.failed ? " Open your game again." : ""));
if (ui) {
  ui.playWith(menuSound);
  // If the menu breaks mid-game, fall back to the plain pause dialog.
  ui.start({ run: name => menuActions[name] && menuActions[name](), lost: () => {
    if (message) say(message);
    if (session && session.paused && !$("menu").open) $("menu").showModal();
  } }).then(ok => { if (ok) sync(); });
}
})();
