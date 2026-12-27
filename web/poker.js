// Cold-downloaded thin web skin for Bloody Poker.
// Drives poker.wasm (Blood renderer/audio) and talks to server /api/poker/* endpoints.
(() => {
"use strict";

let host = null;
let x = null, h = 0n;
let smallPtr = 0, pxPtr = 0, pxRoom = 0, auPtr = 0;
let raf = 0, lastTs = 0, cvSize = "";
let active = false;
let lobbyMode = "cpu";
let roomCode = "", seatToken = "", state = null;
let pollTimer = 0, stepTimer = 0, stepping = false, busyAction = false;
let ledgerOpen = false;
let raiseVal = 0;
const SOUND_FRAMES = 48000;
const enc = new TextEncoder();

let el = {};

const memBytes = (p, n) => new Uint8Array(x.memory.buffer, p, n);

function buildDom(mount) {
  mount.innerHTML = `
<div id="pk-shell">
  <header id="pk-top">
    <button type="button" id="pk-exit" class="pk-btn compact">← Board</button>
    <span class="pk-title">Bloody Poker</span>
    <span id="pk-room-pill" class="pk-badge" hidden></span>
    <span id="pk-jev-pill" class="pk-badge hide-sm">JEV /v1/systemone</span>
    <span class="pk-grow"></span>
    <button type="button" id="pk-ledger-btn" class="pk-btn compact">Log</button>
    <button type="button" id="pk-mute" class="pk-btn compact">Sound</button>
  </header>
  <div id="pk-alert" role="alert" hidden>
    <span id="pk-alert-text"></span>
    <button type="button" id="pk-retry" class="pk-btn compact primary">Retry Jev</button>
  </div>
  <div id="pk-stage">
    <canvas id="pk-canvas" role="img" aria-label="Bloody Poker table"></canvas>
    <aside id="pk-ledger" hidden>
      <h3>Blood Ledger</h3>
      <ul id="pk-ledger-list"></ul>
    </aside>
    <div id="pk-lobby">
      <div class="pk-panel" id="pk-lobby-setup">
        <h2>Bloody Poker</h2>
        <p class="pk-sub">No-Limit Texas Hold'em in Blood. Wager blood (mL), not chips. Every CPU and the blind Bandar decide through /v1/systemone Jev — hidden cards stay sealed.</p>
        <div class="pk-modes" role="tablist">
          <button type="button" class="pk-mode on" id="pk-mode-cpu" role="tab" aria-selected="true">Vs Jev CPUs</button>
          <button type="button" class="pk-mode" id="pk-mode-online" role="tab" aria-selected="false">Online Room</button>
        </div>
        <div class="pk-grid">
          <label class="pk-field full">Your name
            <input id="pk-name" type="text" maxlength="20" value="Bloodline" placeholder="Your table name">
          </label>
          <label class="pk-field" id="pk-cpu-wrap">Jev CPU opponents
            <select id="pk-cpus">
              <option value="1">1 CPU (Heads-Up)</option>
              <option value="2">2 CPUs</option>
              <option value="3" selected>3 CPUs (4-max)</option>
              <option value="4">4 CPUs (5-max)</option>
              <option value="5">5 CPUs (6-max)</option>
            </select>
          </label>
          <label class="pk-field" id="pk-max-wrap" hidden>Max seats
            <select id="pk-max">
              <option value="2">2 Seats</option>
              <option value="3">3 Seats</option>
              <option value="4">4 Seats</option>
              <option value="5">5 Seats</option>
              <option value="6" selected>6 Seats</option>
            </select>
          </label>
          <label class="pk-field" id="pk-online-cpus-wrap" hidden>Bot seats to fill
            <select id="pk-online-cpus">
              <option value="0" selected>0 Bots (Humans)</option>
              <option value="1">1 Jev CPU</option>
              <option value="2">2 Jev CPUs</option>
              <option value="3">3 Jev CPUs</option>
              <option value="4">4 Jev CPUs</option>
            </select>
          </label>
          <label class="pk-field">Starting blood
            <select id="pk-stack">
              <option value="500">500 mL</option>
              <option value="1000" selected>1000 mL</option>
              <option value="2500">2500 mL</option>
              <option value="5000">5000 mL</option>
            </select>
          </label>
          <label class="pk-field">Blood blinds
            <select id="pk-blinds">
              <option value="5/10">5 / 10 mL</option>
              <option value="10/20" selected>10 / 20 mL</option>
              <option value="25/50">25 / 50 mL</option>
              <option value="50/100">50 / 100 mL</option>
            </select>
          </label>
        </div>
        <div class="pk-actions-row">
          <button type="button" id="pk-create-btn" class="pk-btn primary">Deal Blood</button>
        </div>
        <div id="pk-join-box" hidden>
          <hr class="pk-divider">
          <div class="pk-grid">
            <label class="pk-field full">Join existing room code
              <input id="pk-join-code" type="text" maxlength="8" placeholder="ABC123">
            </label>
          </div>
          <div class="pk-actions-row">
            <button type="button" id="pk-join-btn" class="pk-btn">Join Room</button>
          </div>
        </div>
      </div>

      <div class="pk-panel" id="pk-lobby-wait" hidden>
        <h2>Waiting Room</h2>
        <div class="pk-room-hero">
          <span class="pk-room-code" id="pk-wait-code">------</span>
          <button type="button" id="pk-copy-link" class="pk-btn compact">Copy Invite</button>
        </div>
        <p class="pk-sub" id="pk-wait-note">Share the room code or invite link so players can take seats.</p>
        <div class="pk-seat-list" id="pk-wait-seats"></div>
        <div class="pk-actions-row">
          <button type="button" id="pk-start-btn" class="pk-btn primary">Start Hand</button>
          <button type="button" id="pk-start-fill-btn" class="pk-btn">Fill w/ Jev CPUs</button>
          <button type="button" id="pk-leave-wait-btn" class="pk-btn danger">Leave</button>
        </div>
      </div>
    </div>
  </div>
  <footer id="pk-dock">
    <div class="pk-status-line">
      <span id="pk-status">Ready to deal.</span>
      <span id="pk-hand-info"></span>
    </div>
    <div class="pk-raise-bar" id="pk-raise-bar" hidden>
      <input type="range" id="pk-raise-slider" min="20" max="1000" step="10" value="40" aria-label="Blood wager total in mL">
      <button type="button" class="pk-preset" data-preset="min">MIN</button>
      <button type="button" class="pk-preset" data-preset="half">1/2 POOL</button>
      <button type="button" class="pk-preset" data-preset="pot">POOL</button>
      <button type="button" class="pk-preset" data-preset="all">ALL-IN</button>
    </div>
    <div class="pk-controls" id="pk-controls">
      <button type="button" id="pk-fold" class="pk-btn danger" disabled>Fold (F)</button>
      <button type="button" id="pk-call" class="pk-btn" disabled>Check (C)</button>
      <button type="button" id="pk-raise" class="pk-btn primary" disabled>Raise (R)</button>
      <button type="button" id="pk-allin" class="pk-btn" disabled>All-In (A)</button>
    </div>
    <div class="pk-controls" id="pk-next-bar" hidden>
      <button type="button" id="pk-next" class="pk-btn primary">Next Hand (Enter)</button>
      <button type="button" id="pk-rebuy" class="pk-btn" hidden>Refill Blood</button>
      <button type="button" id="pk-new-table" class="pk-btn danger">Leave Table</button>
    </div>
  </footer>
</div>`;

  const q = id => mount.querySelector("#" + id);
  el = {
    exit: q("pk-exit"), roomPill: q("pk-room-pill"), jevPill: q("pk-jev-pill"),
    ledgerBtn: q("pk-ledger-btn"), mute: q("pk-mute"),
    alert: q("pk-alert"), alertText: q("pk-alert-text"), retry: q("pk-retry"),
    stage: q("pk-stage"), cv: q("pk-canvas"),
    ledger: q("pk-ledger"), ledgerList: q("pk-ledger-list"),
    lobby: q("pk-lobby"), setupPanel: q("pk-lobby-setup"), waitPanel: q("pk-lobby-wait"),
    modeCpu: q("pk-mode-cpu"), modeOnline: q("pk-mode-online"),
    name: q("pk-name"), cpus: q("pk-cpus"), cpuWrap: q("pk-cpu-wrap"),
    maxSeats: q("pk-max"), maxWrap: q("pk-max-wrap"),
    onlineCpus: q("pk-online-cpus"), onlineCpusWrap: q("pk-online-cpus-wrap"),
    stack: q("pk-stack"), blinds: q("pk-blinds"),
    createBtn: q("pk-create-btn"), joinBox: q("pk-join-box"),
    joinCode: q("pk-join-code"), joinBtn: q("pk-join-btn"),
    waitCode: q("pk-wait-code"), copyLink: q("pk-copy-link"),
    waitNote: q("pk-wait-note"), waitSeats: q("pk-wait-seats"),
    startBtn: q("pk-start-btn"), startFillBtn: q("pk-start-fill-btn"), leaveWaitBtn: q("pk-leave-wait-btn"),
    status: q("pk-status"), handInfo: q("pk-hand-info"),
    raiseBar: q("pk-raise-bar"), slider: q("pk-raise-slider"),
    controls: q("pk-controls"), fold: q("pk-fold"), call: q("pk-call"), raise: q("pk-raise"), allin: q("pk-allin"),
    nextBar: q("pk-next-bar"), next: q("pk-next"), rebuy: q("pk-rebuy"), newTable: q("pk-new-table"),
  };

  el.exit.addEventListener("click", leaveAndExit);
  el.mute.addEventListener("click", () => {
    host.onMuteToggle();
    updateMuteLabel();
  });
  el.ledgerBtn.addEventListener("click", () => {
    ledgerOpen = !ledgerOpen;
    el.ledger.hidden = !ledgerOpen;
  });
  el.modeCpu.addEventListener("click", () => setLobbyMode("cpu"));
  el.modeOnline.addEventListener("click", () => setLobbyMode("online"));
  el.createBtn.addEventListener("click", createRoom);
  el.joinBtn.addEventListener("click", joinRoom);
  el.startBtn.addEventListener("click", () => startRoom(false));
  el.startFillBtn.addEventListener("click", () => startRoom(true));
  el.leaveWaitBtn.addEventListener("click", leaveTable);
  el.newTable.addEventListener("click", leaveTable);
  el.copyLink.addEventListener("click", copyInvite);
  el.retry.addEventListener("click", () => { hideAlert(); stepJevNow(); });
  el.fold.addEventListener("click", () => sendAction("fold", 0));
  el.call.addEventListener("click", () => {
    if (!state || !state.legal) return;
    sendAction(state.legal.canCheck ? "check" : "call", 0);
  });
  el.raise.addEventListener("click", () => sendAction(state && state.currentBet === 0 ? "bet" : "raise", raiseVal));
  el.allin.addEventListener("click", () => sendAction("allin", 0));
  el.next.addEventListener("click", () => nextHand(false));
  el.rebuy.addEventListener("click", () => nextHand(true));
  el.slider.addEventListener("input", () => {
    raiseVal = Number(el.slider.value) || 0;
    updateRaiseButton();
  });
  for (const b of mount.querySelectorAll(".pk-preset")) {
    b.addEventListener("click", () => applyPreset(b.dataset.preset));
  }
  window.addEventListener("keydown", onKeyDown);
  window.addEventListener("resize", () => { if (active) resizeCanvas(); });
}

function setLobbyMode(mode) {
  lobbyMode = mode;
  el.modeCpu.classList.toggle("on", mode === "cpu");
  el.modeCpu.setAttribute("aria-selected", String(mode === "cpu"));
  el.modeOnline.classList.toggle("on", mode === "online");
  el.modeOnline.setAttribute("aria-selected", String(mode === "online"));
  el.cpuWrap.hidden = mode !== "cpu";
  el.maxWrap.hidden = mode !== "online";
  el.onlineCpusWrap.hidden = mode !== "online";
  el.joinBox.hidden = mode !== "online";
  el.createBtn.textContent = mode === "cpu" ? "Deal Blood" : "Open Blood Room";
}

function showAlert(msg) {
  el.alertText.textContent = msg;
  el.alert.hidden = false;
}

function hideAlert() {
  el.alert.hidden = true;
  el.alertText.textContent = "";
}

function updateMuteLabel() {
  if (!el.mute) return;
  el.mute.textContent = host.isMuted() ? "Muted" : "Sound";
  if (x) x.poker_flags(h, host.isMuted() ? 0 : 1);
}

function parseBlinds() {
  const [sb, bb] = (el.blinds.value || "10/20").split("/").map(Number);
  return { smallBlind: sb || 10, bigBlind: bb || 20 };
}

async function apiPost(path, payload) {
  const headers = { "Content-Type": "application/json" };
  if (seatToken) headers["X-Seat-Token"] = seatToken;
  const res = await fetch(path, {
    method: "POST",
    headers,
    body: JSON.stringify(payload || {}),
  });
  let data = null;
  try { data = await res.json(); } catch (e) { data = { error: "Unexpected server response" }; }
  return { ok: res.ok, status: res.status, data };
}

async function createRoom() {
  hideAlert();
  const { smallBlind, bigBlind } = parseBlinds();
  const payload = {
    mode: lobbyMode,
    name: el.name.value.trim() || "Player",
    startingStack: Number(el.stack.value) || 1000,
    smallBlind,
    bigBlind,
  };
  if (lobbyMode === "cpu") {
    payload.cpuCount = Number(el.cpus.value) || 3;
  } else {
    payload.maxSeats = Number(el.maxSeats.value) || 6;
    payload.cpuCount = Number(el.onlineCpus.value) || 0;
  }
  const r = await apiPost("/api/poker/rooms", payload);
  if (!r.ok) return showAlert(r.data.error || "Failed to create room");
  roomCode = r.data.roomCode;
  seatToken = r.data.seatToken;
  applyState(r.data.state);
}

async function joinRoom() {
  hideAlert();
  const code = el.joinCode.value.trim().toUpperCase();
  if (!code) return showAlert("Enter a room code first.");
  const r = await apiPost("/api/poker/rooms/join", {
    roomCode: code,
    name: el.name.value.trim() || "Challenger",
  });
  if (!r.ok) return showAlert(r.data.error || "Failed to join room");
  roomCode = r.data.roomCode;
  seatToken = r.data.seatToken;
  applyState(r.data.state);
}

async function startRoom(fillCpus) {
  hideAlert();
  const r = await apiPost("/api/poker/rooms/start", { roomCode, fillCpus });
  if (!r.ok) return showAlert(r.data.error || "Failed to start room");
  applyState(r.data.state);
}

async function sendAction(action, amount) {
  if (!state || busyAction) return;
  busyAction = true;
  hideAlert();
  try {
    const r = await apiPost("/api/poker/rooms/action", { roomCode, action, amount });
    if (!r.ok) return showAlert(r.data.error || "Action refused");
    applyState(r.data.state);
  } finally {
    busyAction = false;
  }
}

async function nextHand(rebuy) {
  if (!state || busyAction) return;
  busyAction = true;
  hideAlert();
  try {
    const r = await apiPost("/api/poker/rooms/next", { roomCode, rebuy });
    if (!r.ok) return showAlert(r.data.error || "Could not deal next hand");
    applyState(r.data.state);
  } finally {
    busyAction = false;
  }
}

async function copyInvite() {
  const url = `${window.location.origin}/?poker=${encodeURIComponent(roomCode)}`;
  try {
    await navigator.clipboard.writeText(url);
    el.copyLink.textContent = "Copied!";
    setTimeout(() => { el.copyLink.textContent = "Copy Invite"; }, 1800);
  } catch (e) {
    showAlert("Invite URL: " + url);
  }
}

async function leaveTable() {
  stopTimers();
  hideAlert();
  if (roomCode && seatToken) {
    try { await apiPost("/api/poker/rooms/leave", { roomCode }); } catch (e) {}
  }
  roomCode = ""; seatToken = ""; state = null;
  pushStateToWasm(null);
  renderUi();
}

async function leaveAndExit() {
  await leaveTable();
  active = false;
  cancelAnimationFrame(raf); raf = 0;
  host.onExit();
}

function stopTimers() {
  clearTimeout(pollTimer); pollTimer = 0;
  clearTimeout(stepTimer); stepTimer = 0;
}

function shouldDriveJev() {
  if (!state || !active || state.awaitingJev === "none") return false;
  if (state.mode === "cpu") return true;
  if (state.viewerSeat === state.hostSeat) return true;
  const hostSeat = state.seats[state.hostSeat];
  return !(hostSeat && hostSeat.occupied && !hostSeat.isCpu);
}

function scheduleLoops() {
  clearTimeout(stepTimer); stepTimer = 0;
  clearTimeout(pollTimer); pollTimer = 0;
  if (!active || !roomCode || !state) return;
  if (shouldDriveJev() && !stepping && el.alert.hidden) {
    stepTimer = setTimeout(stepJevNow, 380);
  }
  if (state.mode === "online") {
    pollTimer = setTimeout(pollState, 850);
  }
}

async function stepJevNow() {
  if (!active || !roomCode || !state || state.awaitingJev === "none" || stepping) return;
  stepping = true;
  const expectedRev = state.rev;
  try {
    const r = await apiPost("/api/poker/rooms/step", { roomCode, expectedRev });
    if (!r.ok) {
      if (r.data && r.data.state) applyState(r.data.state, true);
      showAlert(r.data.error || "Jev (/v1/systemone) is unavailable.");
      return;
    }
    hideAlert();
    applyState(r.data.state);
  } catch (e) {
    showAlert("Network error while contacting Jev (/v1/systemone).");
  } finally {
    stepping = false;
    scheduleLoops();
  }
}

async function pollState() {
  if (!active || !roomCode || !seatToken) return;
  try {
    const rev = state ? state.rev : 0;
    const res = await fetch(`/api/poker/rooms/state?code=${encodeURIComponent(roomCode)}&rev=${rev}`, {
      headers: { "X-Seat-Token": seatToken },
    });
    if (res.ok) {
      const data = await res.json();
      if (!data.unchanged && data.state) {
        applyState(data.state);
        return;
      }
    }
  } catch (e) {}
  scheduleLoops();
}

function applyState(nextState, suppressLoops) {
  state = nextState;
  pushStateToWasm(state);
  renderUi();
  if (!suppressLoops) scheduleLoops();
}

function pushStateToWasm(st) {
  if (!x || !st) return;
  const data = enc.encode(JSON.stringify(st));
  const p = x.blood_alloc(data.length, 16) >>> 0;
  if (!p) return;
  memBytes(p, data.length).set(data);
  x.poker_set_state(h, p, data.length);
  x.blood_free(p, data.length);
  playWasmSound();
}

function applyPreset(kind) {
  if (!state || !state.legal || !state.legal.canRaise) return;
  const { minRaiseTo, maxBetTo, toCall } = state.legal;
  let target = minRaiseTo;
  if (kind === "half") target = state.currentBet + Math.round((state.pot + toCall) * 0.5);
  else if (kind === "pot") target = state.currentBet + state.pot + toCall;
  else if (kind === "all") target = maxBetTo;
  raiseVal = Math.max(minRaiseTo, Math.min(maxBetTo, target));
  el.slider.value = String(raiseVal);
  updateRaiseButton();
}

function updateRaiseButton() {
  if (!state) return;
  const verb = state.currentBet === 0 ? "Bet" : "Raise";
  el.raise.textContent = `${verb} ${raiseVal} mL (R)`;
}

function renderUi() {
  if (!state) {
    el.lobby.hidden = false;
    el.setupPanel.hidden = false;
    el.waitPanel.hidden = true;
    el.roomPill.hidden = true;
    el.controls.hidden = true;
    el.raiseBar.hidden = true;
    el.nextBar.hidden = true;
    el.status.classList.remove("hot");
    el.status.textContent = "Choose Vs Jev CPUs or an Online Room.";
    el.handInfo.textContent = "";
    return;
  }

  el.roomPill.hidden = false;
  el.roomPill.textContent = "ROOM " + state.code;
  el.jevPill.classList.toggle("live", state.awaitingJev !== "none");
  if (state.lastJev && state.lastJev.model) {
    el.jevPill.textContent = `${state.lastJev.model} · ${state.lastJev.confidence}%`;
  } else {
    el.jevPill.textContent = "JEV /v1/systemone";
  }

  // Ledger log.
  el.ledgerList.innerHTML = "";
  for (const line of (state.log || []).slice().reverse()) {
    const li = document.createElement("li");
    li.textContent = line;
    el.ledgerList.append(li);
  }

  if (state.street === "lobby") {
    el.lobby.hidden = false;
    el.setupPanel.hidden = true;
    el.waitPanel.hidden = false;
    el.waitCode.textContent = state.code;
    el.waitSeats.innerHTML = "";
    for (const s of state.seats) {
      if (!s.occupied) continue;
      const row = document.createElement("div");
      row.className = "pk-seat-row";
      const left = document.createElement("span");
      left.textContent = `Seat ${s.idx + 1} · ${s.name}${s.idx === state.hostSeat ? " (Host)" : ""}`;
      const right = document.createElement("span");
      right.textContent = s.isCpu ? "JEV CPU" : "HUMAN";
      row.append(left, right);
      el.waitSeats.append(row);
    }
    const isHost = state.viewerSeat === state.hostSeat;
    el.startBtn.hidden = !isHost;
    el.startFillBtn.hidden = !isHost;
    el.waitNote.textContent = isHost ? "Start when ready, or fill remaining open seats with Jev CPUs." : "Waiting for the room host to start the hand.";
    el.controls.hidden = true;
    el.raiseBar.hidden = true;
    el.nextBar.hidden = true;
    el.status.classList.remove("hot");
    el.status.textContent = "Online waiting room.";
    el.handInfo.textContent = `${state.smallBlind}/${state.bigBlind} mL`;
    return;
  }

  el.lobby.hidden = true;
  el.handInfo.textContent = `Hand #${state.handNo} · ${state.street.toUpperCase()} · ${state.smallBlind}/${state.bigBlind} mL`;

  if (state.street === "showdown") {
    el.controls.hidden = true;
    el.raiseBar.hidden = true;
    el.nextBar.hidden = false;
    el.next.hidden = !state.canNext;
    el.rebuy.hidden = !state.canRebuy;
    el.status.classList.remove("hot");
    el.status.textContent = state.winnerHand ? `Showdown: ${state.winnerHand}` : "Hand complete.";
    return;
  }

  el.nextBar.hidden = true;
  el.controls.hidden = false;
  const isMyTurn = state.turn === state.viewerSeat && state.awaitingJev === "none";
  const lg = state.legal || {};
  el.fold.disabled = !isMyTurn || !lg.canFold;
  el.call.disabled = !isMyTurn || (!lg.canCheck && lg.toCall <= 0);
  el.call.textContent = lg.canCheck ? "Check (C)" : `Call ${lg.toCall || 0} mL (C)`;
  el.raise.disabled = !isMyTurn || !lg.canRaise;
  el.allin.disabled = !isMyTurn || (lg.maxBetTo || 0) <= 0;
  el.raiseBar.hidden = !isMyTurn || !lg.canRaise;
  if (isMyTurn && lg.canRaise) {
    el.slider.min = String(lg.minRaiseTo);
    el.slider.max = String(lg.maxBetTo);
    el.slider.step = String(Math.max(1, state.smallBlind));
    if (raiseVal < lg.minRaiseTo || raiseVal > lg.maxBetTo) raiseVal = lg.minRaiseTo;
    el.slider.value = String(raiseVal);
    updateRaiseButton();
  } else {
    el.raise.textContent = state.currentBet === 0 ? "Bet (R)" : "Raise (R)";
  }

  el.status.classList.toggle("hot", isMyTurn || state.awaitingJev !== "none");
  if (state.awaitingJev === "bandar") {
    el.status.textContent = "Bandar (Jev) is drawing blindly...";
  } else if (state.awaitingJev === "cpu") {
    el.status.textContent = `${state.awaitingActor} (Jev) is deciding...`;
  } else if (isMyTurn) {
    el.status.textContent = "Your turn.";
  } else {
    const turnSeat = state.seats[state.turn];
    el.status.textContent = turnSeat ? `Waiting for ${turnSeat.name}...` : "Waiting...";
  }
}

function onKeyDown(e) {
  if (!active || !state || document.activeElement.tagName === "INPUT" || document.activeElement.tagName === "SELECT") return;
  if (state.street === "showdown" && e.code === "Enter" && state.canNext) {
    e.preventDefault();
    nextHand(false);
    return;
  }
  if (state.turn !== state.viewerSeat || state.awaitingJev !== "none") return;
  const k = e.key.toLowerCase();
  if (k === "f" && !el.fold.disabled) { e.preventDefault(); el.fold.click(); }
  else if (k === "c" && !el.call.disabled) { e.preventDefault(); el.call.click(); }
  else if (k === "r" && !el.raise.disabled) { e.preventDefault(); el.raise.click(); }
  else if (k === "a" && !el.allin.disabled) { e.preventDefault(); el.allin.click(); }
}

function resizeCanvas() {
  if (!x || !el.stage) return;
  const rect = el.stage.getBoundingClientRect();
  const w = Math.max(1, Math.floor(rect.width));
  const hgt = Math.max(1, Math.floor(rect.height));
  const dpr = window.devicePixelRatio || 1;
  const next = `${w}x${hgt}@${dpr}`;
  if (next === cvSize) return;
  cvSize = next;
  x.poker_resize(h, w, hgt, dpr);
  drawWasm();
}

function drawWasm() {
  const w = x.poker_width(h) >>> 0, hgt = x.poker_height(h) >>> 0;
  if (!w || !hgt || w * hgt > 8e6) return;
  if (w * hgt > pxRoom) {
    if (pxPtr) x.blood_free(pxPtr, pxRoom * 4);
    pxRoom = w * hgt;
    pxPtr = x.blood_alloc(pxRoom * 4, 16) >>> 0;
    if (!pxPtr) { pxRoom = 0; return; }
  }
  if ((x.poker_read_pixels(h, pxPtr, pxRoom) >>> 0) !== w * hgt) return;
  if (el.cv.width !== w || el.cv.height !== hgt) { el.cv.width = w; el.cv.height = hgt; }
  const scale = x.poker_css_scale(h);
  el.cv.style.width = w * scale + "px";
  el.cv.style.height = hgt * scale + "px";
  el.cv.getContext("2d").putImageData(new ImageData(new Uint8ClampedArray(x.memory.buffer, pxPtr, w * hgt * 4), w, hgt), 0, 0);
}

function playWasmSound() {
  if (!x || !host) return;
  const n = Math.min(SOUND_FRAMES, x.poker_read_sound(h, auPtr, SOUND_FRAMES * 2) >>> 0);
  if (n) host.playSound(new Float32Array(x.memory.buffer, auPtr, n * 2).slice(), n);
}

function loop(now) {
  if (!active) return;
  raf = requestAnimationFrame(loop);
  const dt = lastTs ? Math.min(100, now - lastTs) : 16;
  lastTs = now;
  resizeCanvas();
  x.poker_tick(h, dt);
  drawWasm();
}

async function init(cfg) {
  host = cfg;
  buildDom(cfg.mount);
  const [wasmRes, fontRes] = await Promise.all([
    fetch(new URL("poker.wasm", cfg.base)),
    fetch(new URL("text.sdf", cfg.base)),
  ]);
  if (!wasmRes.ok) throw new Error("poker.wasm HTTP " + wasmRes.status);
  const { instance } = await WebAssembly.instantiate(await wasmRes.arrayBuffer(), {});
  x = instance.exports;
  if (x.__wasm_call_ctors) x.__wasm_call_ctors();
  h = x.poker_create();
  smallPtr = x.blood_alloc(512, 16) >>> 0;
  auPtr = x.blood_alloc(SOUND_FRAMES * 8, 16) >>> 0;
  if (!smallPtr || !auPtr) throw new Error("poker.wasm alloc failed");
  if (fontRes.ok) {
    const fbytes = new Uint8Array(await fontRes.arrayBuffer());
    const fp = x.blood_alloc(fbytes.length, 16) >>> 0;
    if (fp) {
      memBytes(fp, fbytes.length).set(fbytes);
      x.poker_font(h, fp, fbytes.length);
      x.blood_free(fp, fbytes.length);
    }
  }
  updateMuteLabel();
}

function open(joinCode) {
  active = true;
  cvSize = "";
  updateMuteLabel();
  if (joinCode) {
    setLobbyMode("online");
    el.joinCode.value = joinCode;
  }
  renderUi();
  resizeCanvas();
  lastTs = 0;
  if (!raf) raf = requestAnimationFrame(loop);
}

window.BloodyPoker = { init, open };
})();
