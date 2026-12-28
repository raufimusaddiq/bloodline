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
let pollTimer = 0, stepTimer = 0, recoverTimer = 0, stepping = false, busyAction = false, lobbyBusy = false;
let epoch = 0, restoring = false;
let ledgerOpen = false;
let raiseVal = 0;
const SOUND_FRAMES = 48000;
const SEAT_KEY = "pokerSeat";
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
    <span id="pk-jev-pill" class="pk-badge hide-sm">Jev · Bandar</span>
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
      <h3>Chip Ledger</h3>
      <p id="pk-jev-stats" hidden></p>
      <ul id="pk-ledger-list"></ul>
    </aside>
    <div id="pk-lobby">
      <div class="pk-panel" id="pk-lobby-setup">
        <h2>Bloody Poker</h2>
        <p class="pk-sub">AI-directed Texas Hold’em. Wager virtual play chips. Jev plays the bots and picks the board from shuffled cards. The dealer sees public bets and candidate cards. Your hand stays private.</p>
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
          <label class="pk-field">Starting chips
            <select id="pk-stack">
              <option value="500">500 chips</option>
              <option value="1000" selected>1000 chips</option>
              <option value="2500">2500 chips</option>
              <option value="5000">5000 chips</option>
            </select>
          </label>
          <label class="pk-field">Chip blinds
            <select id="pk-blinds">
              <option value="5/10">5 / 10 chips</option>
              <option value="10/20" selected>10 / 20 chips</option>
              <option value="25/50">25 / 50 chips</option>
              <option value="50/100">50 / 100 chips</option>
            </select>
          </label>
        </div>
        <div class="pk-actions-row">
          <button type="button" id="pk-create-btn" class="pk-btn primary">Deal Hand</button>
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
      <input type="range" id="pk-raise-slider" min="20" max="1000" step="10" value="40" aria-label="Play chip wager total">
      <button type="button" class="pk-preset" data-preset="min">MIN</button>
      <button type="button" class="pk-preset" data-preset="half">1/2 POT</button>
      <button type="button" class="pk-preset" data-preset="pot">POT</button>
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
      <button type="button" id="pk-rebuy" class="pk-btn" hidden>Top Up Chips</button>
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
    ledger: q("pk-ledger"), jevStats: q("pk-jev-stats"), ledgerList: q("pk-ledger-list"),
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
  el.retry.addEventListener("click", () => { hideAlert(); stepJevNow(true); });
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
  el.createBtn.textContent = mode === "cpu" ? "Deal Hand" : "Create Room";
}

function showAlert(msg, canRetry = false) {
  el.retry.hidden = !canRetry;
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

function readSeat() {
  try {
    const v = JSON.parse(sessionStorage.getItem(SEAT_KEY));
    if (v && typeof v.roomCode === "string" && v.roomCode && typeof v.seatToken === "string" && v.seatToken)
      return { roomCode: v.roomCode, seatToken: v.seatToken };
  } catch (e) {}
  return null;
}

function saveSeat() {
  try {
    sessionStorage.setItem(SEAT_KEY, JSON.stringify({ roomCode, seatToken }));
  } catch (e) {}
}

function forgetSeat() {
  try { sessionStorage.removeItem(SEAT_KEY); } catch (e) {}
}

function resetForNewTable() {
  epoch++;
  stopTimers();
  stepping = false; busyAction = false; lobbyBusy = false; restoring = false;
}

function isExpired(r) {
  return !!r && (r.status === 401 || r.status === 404);
}

function expireTable() {
  const hadSeat = !!(roomCode || seatToken);
  resetForNewTable();
  roomCode = ""; seatToken = ""; state = null;
  if (hadSeat) forgetSeat();
  pushStateToWasm(null);
  renderUi();
  if (hadSeat) showAlert("This table session expired. Create or join a room to play again.");
}

function adoptTable(code, token, nextState) {
  resetForNewTable();
  roomCode = code;
  seatToken = token;
  state = null;
  saveSeat();
  applyState(nextState);
}

async function apiPost(path, payload, token = seatToken) {
  const headers = { "Content-Type": "application/json" };
  if (token) headers["X-Seat-Token"] = token;
  const res = await fetch(path, {
    method: "POST",
    headers,
    body: JSON.stringify(payload),
    signal: AbortSignal.timeout?.(path.endsWith("/step") ? 35000 : 10000),
  });
  const data = await res.json().catch(() => ({ error: "Unexpected server response" }));
  return { ok: res.ok, status: res.status, data };
}

async function enterRoom(path, payload) {
  if (!active || roomCode || lobbyBusy) return;
  const e = epoch;
  lobbyBusy = true;
  hideAlert();
  try {
    const { ok, data } = await apiPost("/api/poker/rooms" + path, payload, "");
    if (e !== epoch || !active) {
      // The player exited while the server was assigning a seat.
      if (ok && data?.seatToken) releaseSeat(data.roomCode, data.seatToken);
      return;
    }
    if (!ok || !data?.state || !data.roomCode || !data.seatToken)
      return showAlert(data?.error || "Could not open the room.");
    adoptTable(data.roomCode, data.seatToken, data.state);
  } catch {
    if (e === epoch && active) showAlert("Could not reach the poker server.");
  } finally {
    if (e === epoch) lobbyBusy = false;
  }
}

function createRoom() {
  const online = lobbyMode === "online";
  return enterRoom("", {
    mode: lobbyMode,
    name: el.name.value.trim() || "Player",
    startingStack: Number(el.stack.value) || 1000,
    ...parseBlinds(),
    cpuCount: online ? Number(el.onlineCpus.value) : Number(el.cpus.value),
    maxSeats: Number(el.maxSeats.value),
  });
}

function joinRoom() {
  const code = el.joinCode.value.trim().toUpperCase();
  if (!code) return showAlert("Enter a room code first.");
  return enterRoom("/join", { roomCode: code, name: el.name.value.trim() || "Challenger" });
}

async function tableCommand(path, payload) {
  if (!active || !state || busyAction) return;
  const e = epoch;
  busyAction = true;
  hideAlert();
  try {
    const r = await apiPost("/api/poker/rooms/" + path, { roomCode, ...payload });
    if (e !== epoch || !active) return;
    if (isExpired(r)) return expireTable();
    if (!r.ok || !r.data?.state) return showAlert(r.data?.error || "The table did not accept that move.");
    applyState(r.data.state);
  } catch {
    // The server may have applied the action before the connection dropped.
    if (active && e === epoch) {
      showAlert("Checking the table after a connection error.");
      pollState();
    }
  } finally {
    if (e === epoch) busyAction = false;
  }
}

function startRoom(fillCpus) { return tableCommand("start", { fillCpus }); }
function sendAction(action, amount) { return tableCommand("action", { action, amount }); }
function nextHand(rebuy) { return tableCommand("next", { rebuy }); }

function releaseSeat(code, token) {
  return apiPost("/api/poker/rooms/leave", { roomCode: code }, token).catch(() => {});
}


async function copyInvite() {
  if (!roomCode) return;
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
  const code = roomCode, token = seatToken;
  resetForNewTable();
  hideAlert();
  roomCode = ""; seatToken = ""; state = null;
  forgetSeat();
  pushStateToWasm(null);
  renderUi();
  if (code && token) await releaseSeat(code, token);
}

async function leaveAndExit() {
  if (!active) return;
  active = false;
  cancelAnimationFrame(raf); raf = 0;
  await leaveTable();
  host.onExit();
}

function stopTimers() {
  clearTimeout(pollTimer); pollTimer = 0;
  clearTimeout(stepTimer); stepTimer = 0;
  clearTimeout(recoverTimer); recoverTimer = 0;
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
  if (shouldDriveJev() && !stepping && (el.alert.hidden || el.retry.hidden) && !state.jevStats?.inFlight && !state.jevStats?.retryRequired) {
    stepTimer = setTimeout(stepJevNow, 380);
  }
  if (state.mode === "online" || state.jevStats?.inFlight) {
    pollTimer = setTimeout(pollState, 850);
  }
}

async function stepJevNow(retry = false) {
  if (!active || !roomCode || !seatToken || !state || state.awaitingJev === "none" || stepping) return;
  const e = epoch, code = roomCode, token = seatToken;
  stepping = true;
  const expectedRev = state.rev;
  try {
    const r = await apiPost("/api/poker/rooms/step", { roomCode: code, expectedRev, retry }, token);
    if (e !== epoch || !active || state.rev !== expectedRev) return;
    if (!r.ok || !r.data?.state) {
      if (isExpired(r)) return expireTable();
      if (r.data?.state) applyState(r.data.state, true, e);
      showAlert("Jev could not finish this decision.", true);
      return;
    }
    hideAlert();
    applyState(r.data.state);
  } catch (err) {
    if (e === epoch && active && state.rev === expectedRev) showAlert("Could not reach Jev.", true);
  } finally {
    if (e === epoch) {
      stepping = false;
      scheduleLoops();
    }
  }
}

async function pollState() {
  if (!active || !roomCode || !seatToken) return;
  const e = epoch, code = roomCode, token = seatToken;
  try {
    const rev = state && !state.jevStats?.inFlight ? state.rev : 0;
    const res = await fetch(`/api/poker/rooms/state?code=${encodeURIComponent(code)}&rev=${rev}`, {
      signal: AbortSignal.timeout?.(10000), headers: { "X-Seat-Token": token },
    });
    if (e !== epoch || !active || roomCode !== code) return;
    if (isExpired(res)) return expireTable();
    if (res.ok) {
      const data = await res.json();
      if (e !== epoch || !active || roomCode !== code) return;
      if (!data.unchanged && data.state && applyState(data.state, false, e)) return;
    }
  } catch (err) {}
  if (e === epoch && active) scheduleLoops();
}

function applyState(nextState, suppressLoops, expectEpoch) {
  if (!nextState || !active) return false;
  if (expectEpoch !== undefined && expectEpoch !== epoch) return false;
  if (roomCode && nextState.code && nextState.code !== roomCode) return false;
  if (state && nextState.rev < state.rev) return false;
  restoring = false;
  if (state && nextState.rev > state.rev) hideAlert();
  state = nextState;
  if (state.jevStats?.retryRequired && shouldDriveJev()) showAlert("Jev could not finish this decision.", true);
  pushStateToWasm(state);
  renderUi();
  if (!suppressLoops) scheduleLoops();
  return true;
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
  el.raise.textContent = `${verb} ${raiseVal} chips (R)`;
}

function renderUi() {
  if (!state) {
    el.lobby.hidden = restoring;
    ledgerOpen = false;
    el.ledger.hidden = true;
    el.ledgerList.replaceChildren();
    el.jevStats.hidden = true;
    el.setupPanel.hidden = false;
    el.waitPanel.hidden = true;
    el.roomPill.hidden = true;
    el.controls.hidden = true;
    el.raiseBar.hidden = true;
    el.nextBar.hidden = true;
    el.status.classList.remove("hot");
    el.status.textContent = restoring ? "Reconnecting to your table..." : "Choose Vs Jev CPUs or an Online Room.";
    el.handInfo.textContent = "";
    return;
  }

  el.roomPill.hidden = false;
  el.roomPill.textContent = "ROOM " + state.code;
  el.jevPill.classList.toggle("live", state.awaitingJev !== "none");
  if (state.lastJev && state.lastJev.model) {
    el.jevPill.textContent = `${state.lastJev.model} · ${state.lastJev.confidence}%`;
  } else {
    el.jevPill.textContent = "Jev · Bandar";
  }

  const stats = state.jevStats;
  el.jevStats.hidden = !stats || !stats.requests;
  el.jevStats.textContent = el.jevStats.hidden ? "" :
    `Jev: ${stats.requests} ${stats.requests === 1 ? "request" : "requests"} · ${stats.totalMs} ms total · ${stats.lastMs} ms last${stats.failures ? ` · ${stats.failures} failed` : ""}`;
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
    el.handInfo.textContent = `${state.smallBlind}/${state.bigBlind} chips`;
    return;
  }

  el.lobby.hidden = true;
  el.handInfo.textContent = `Hand #${state.handNo} · ${state.street.toUpperCase()} · ${state.smallBlind}/${state.bigBlind} chips`;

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
  el.call.textContent = !isMyTurn ? "Call (C)" : lg.canCheck ? "Check (C)" : `Call ${lg.toCall || 0} chips (C)`;
  el.raise.disabled = !isMyTurn || !lg.canRaise;
  el.allin.disabled = !isMyTurn || (!lg.canRaise && lg.toCall < state.seats[state.viewerSeat].stack);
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
  if (state.jevStats?.retryRequired) {
    el.status.textContent = "Waiting for a retry.";
  } else if (state.awaitingJev === "bandar") {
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

async function recoverSeat(e) {
  const code = roomCode, token = seatToken;
  if (!code || !token) return;
  try {
    const res = await fetch(`/api/poker/rooms/state?code=${encodeURIComponent(code)}`, {
      signal: AbortSignal.timeout?.(10000), headers: { "X-Seat-Token": token },
    });
    if (e !== epoch || !active || roomCode !== code) return;
    let data = null;
    try { data = await res.json(); } catch (err) { data = null; }
    if (e !== epoch || !active || roomCode !== code) return;
    if (isExpired(res)) return expireTable();
    if (!res.ok || !data || !data.state) throw new Error("recovery failed");
    applyState(data.state, false, e);
  } catch (err) {
    if (e !== epoch || !active || roomCode !== code) return;
    clearTimeout(recoverTimer);
    recoverTimer = setTimeout(() => {
      if (e === epoch && active && roomCode === code) recoverSeat(e);
    }, 1500);
  }
}

function open(joinCode) {
  if (active) return;
  active = true;
  resetForNewTable();
  cvSize = "";
  updateMuteLabel();
  const saved = readSeat();
  const wanted = joinCode ? String(joinCode).trim().toUpperCase() : "";
  if (wanted) {
    const url = new URL(location.href);
    url.searchParams.delete("poker");
    history.replaceState(history.state, "", url);
  }
  if (saved) {
    roomCode = saved.roomCode;
    seatToken = saved.seatToken;
    state = null;
    restoring = true;
    renderUi();
    recoverSeat(epoch);
    if (wanted && wanted !== roomCode) showAlert("Finish or leave your current table before joining another room.");
  } else {
    roomCode = ""; seatToken = ""; state = null;
    if (joinCode) {
      setLobbyMode("online");
      el.joinCode.value = joinCode;
    }
    renderUi();
  }
  resizeCanvas();
  lastTs = 0;
  if (!raf) raf = requestAnimationFrame(loop);
}

window.BloodyPoker = { init, open };
})();
