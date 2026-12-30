// Cold-downloaded thin web skin for Bloody Poker.
// Drives poker.wasm (Blood renderer/audio) and talks to server /api/poker/* endpoints.
(() => {
"use strict";

let host = null;
let x = null, h = 0n;
let pxPtr = 0, pxRoom = 0, auPtr = 0;
let raf = 0, lastTs = 0, cvSize = "";
let active = false;
let lobbyMode = "cpu";
let roomCode = "", seatToken = "", state = null;
let pollTimer = 0, stepTimer = 0, stepping = false, busyAction = false, lobbyBusy = false;
let epoch = 0, restoring = false;
let ledgerOpen = false;
let raiseVal = 0;
const reduce = matchMedia("(prefers-reduced-motion: reduce)");
let finishBeat = null, paint = true, snapshotValid = false;
const SOUND_FRAMES = 48000;
const SEAT_KEY = "pokerSeat";
const enc = new TextEncoder();

let el = {};

const memBytes = (p, n) => new Uint8Array(x.memory.buffer, p, n);

function bindControls(mount) {
  const q = id => mount.querySelector("#" + id);
  el = {
    exit: q("pk-exit"), roomPill: q("pk-room-pill"), jevPill: q("pk-jev-pill"),
    ledgerBtn: q("pk-ledger-btn"), mute: q("pk-mute"),
    alert: q("pk-alert"), alertText: q("pk-alert-text"), retry: q("pk-retry"),
    stage: q("pk-stage"), cv: q("pk-canvas"),
    ledger: q("pk-ledger"), jevStats: q("pk-jev-stats"), ledgerList: q("pk-ledger-list"),
    lobby: q("pk-lobby"), setupPanel: q("pk-lobby-setup"), waitPanel: q("pk-lobby-wait"),
    pendingPanel: q("pk-lobby-pending"), pendingCode: q("pk-pending-code"), pendingCancel: q("pk-pending-cancel"),
    modeCpu: q("pk-mode-cpu"), modeOnline: q("pk-mode-online"), modeJoin: q("pk-mode-join"),
    name: q("pk-name"), cpus: q("pk-cpus"), cpuWrap: q("pk-cpu-wrap"),
    maxSeats: q("pk-max"), maxWrap: q("pk-max-wrap"),
    onlineCpus: q("pk-online-cpus"), onlineCpusWrap: q("pk-online-cpus-wrap"),
    humansOnly: q("pk-humans-only"), humansOnlyWrap: q("pk-humans-only-wrap"),
    requireApproval: q("pk-require-approval"), requireApprovalWrap: q("pk-require-approval-wrap"),
    onlinePassword: q("pk-online-password"), onlinePasswordWrap: q("pk-online-password-wrap"),
    joinPassword: q("pk-join-password"),
    waitFlags: q("pk-wait-flags"), requestsWrap: q("pk-requests-wrap"), requestsTitle: q("pk-requests-title"), requestsList: q("pk-requests-list"),
    readyBtn: q("pk-ready-btn"), lockBtn: q("pk-lock-btn"),
    stack: q("pk-stack"), blinds: q("pk-blinds"),
    createBox: q("pk-create-box"), createBtn: q("pk-create-btn"), joinBox: q("pk-join-box"),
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
  el.modeJoin.addEventListener("click", () => setLobbyMode("join"));
  el.createBtn.addEventListener("click", createRoom);
  el.joinBtn.addEventListener("click", joinRoom);
  el.startBtn.addEventListener("click", () => startRoom(false));
  el.startFillBtn.addEventListener("click", () => startRoom(true));
  el.leaveWaitBtn.addEventListener("click", leaveTable);
  el.pendingCancel.addEventListener("click", leaveTable);
  el.humansOnly.addEventListener("change", updateOnlineOptions);
  el.maxSeats.addEventListener("change", updateOnlineOptions);
  el.readyBtn.addEventListener("click", () => lobbyAction("ready", { ready: !state.seats[state.viewerSeat].ready }));
  el.lockBtn.addEventListener("click", () => lobbyAction(state.locked ? "unlock" : "lock"));
  el.waitPanel.addEventListener("click", event => {
    const action = event.target.closest("button[data-action]")?.dataset.action;
    if (!action) return;
    const id = Number(event.target.closest("[data-key]").dataset.key);
    lobbyAction(action, action === "kick" ? { seat: id } : { requestId: id });
  });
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
  window.addEventListener("resize", () => { paint = true; });
  new ResizeObserver(() => { paint = true; }).observe(el.stage);
}

function setLobbyMode(mode) {
  lobbyMode = mode;
  for (const [name, button] of [["cpu", el.modeCpu], ["online", el.modeOnline], ["join", el.modeJoin]]) {
    button.classList.toggle("on", mode === name);
    button.setAttribute("aria-selected", String(mode === name));
  }
  hideAlert();
  el.onlinePassword.value = el.joinPassword.value = "";
  el.createBox.hidden = mode === "join";
  el.joinBox.hidden = mode !== "join";
  el.cpuWrap.hidden = mode !== "cpu";
  el.maxWrap.hidden = mode !== "online";
  el.humansOnlyWrap.hidden = mode !== "online";
  el.requireApprovalWrap.hidden = mode !== "online";
  el.onlinePasswordWrap.hidden = mode !== "online";
  updateOnlineOptions();
  el.createBtn.textContent = mode === "cpu" ? "Deal Hand" : "Create Room";
}

function updateOnlineOptions() {
  el.onlineCpusWrap.hidden = lobbyMode !== "online" || el.humansOnly.checked;
  const maxBots = Number(el.maxSeats.value) - 1;
  for (const option of el.onlineCpus.options) option.disabled = Number(option.value) > maxBots;
  if (Number(el.onlineCpus.value) > maxBots) el.onlineCpus.value = String(maxBots);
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

function flags() {
  return (host.isMuted() ? 0 : 1) | (reduce.matches ? 2 : 0);
}

// A trap retires this instance. Keep the seat token for a same-tab reload.
function rendererFailed(error) {
  if (!(error instanceof WebAssembly.RuntimeError)) throw error;
  console.warn("poker.wasm:", error);
  x = null;
  snapshotValid = false;
  cancelAnimationFrame(raf);
  raf = 0;
  resetForNewTable();
  el.cv.style.visibility = "hidden";
  el.stage.inert = el.controls.inert = el.nextBar.inert = el.raiseBar.inert = true;
  showAlert("The table display stopped. Reload this tab to reconnect.");
}

function syncFlags() {
  if (!x) return;
  try { x.poker_flags(h, flags()); } catch (error) { rendererFailed(error); }
}

function updateMuteLabel() {
  if (!el.mute) return;
  el.mute.setAttribute("aria-pressed", String(host.isMuted()));
  el.mute.textContent = host.isMuted() ? "Muted" : "Sound";
  syncFlags();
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
  const waiting = state?.pending;
  resetForNewTable();
  roomCode = ""; seatToken = ""; state = null;
  if (hadSeat) forgetSeat();
  renderUi();
  if (hadSeat) showAlert(waiting ? "Your request was declined or the room closed." : "Your seat is no longer available. Create or join a room to play again.");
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

// Reads and immediately clears a password field; whitespace is kept when nonblank.
function takePassword(input) {
  const raw = input.value;
  input.value = "";
  if (!raw) return { ok: true };
  if (!raw.trim()) return { ok: false, error: "Password cannot be blank." };
  if (enc.encode(raw).length > 128) return { ok: false, error: "Password must be at most 128 bytes." };
  return { ok: true, value: raw };
}

function createRoom() {
  const online = lobbyMode === "online";
  const payload = {
    mode: lobbyMode,
    name: el.name.value.trim() || "Player",
    startingStack: Number(el.stack.value) || 1000,
    ...parseBlinds(),
    maxSeats: Number(el.maxSeats.value),
  };
  if (online) {
    const humansOnly = el.humansOnly.checked;
    const pw = takePassword(el.onlinePassword);
    if (!pw.ok) return showAlert(pw.error);
    payload.cpuCount = humansOnly ? 0 : Number(el.onlineCpus.value);
    payload.requireApproval = el.requireApproval.checked;
    payload.humansOnly = humansOnly;
    if (pw.value !== undefined) payload.password = pw.value;
  } else {
    payload.cpuCount = Number(el.cpus.value);
  }
  return enterRoom("", payload);
}

function joinRoom() {
  const code = el.joinCode.value.trim().toUpperCase();
  if (!code) return showAlert("Enter a room code first.");
  const pw = takePassword(el.joinPassword);
  if (!pw.ok) return showAlert(pw.error);
  const payload = { roomCode: code, name: el.name.value.trim() || "Challenger" };
  if (pw.value !== undefined) payload.password = pw.value;
  return enterRoom("/join", payload);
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
    if (!r.ok || !r.data?.state) {
      showAlert(r.data?.error || "The table did not accept that move.");
      if (r.status === 409 || r.status === 403) pollState();
      return;
    }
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
function sendAction(action, amount) { return tableCommand("action", { action, amount, expectedRev: state.rev }); }
function nextHand(rebuy) { return tableCommand("next", { rebuy, expectedRev: state.rev }); }

function lobbyAction(action, extra) {
  if (state?.street === "lobby" && !state.pending)
    return tableCommand("lobby", { action, expectedRev: state.rev, ...extra });
}

// Keep focused buttons in place when a poll changes other players.
function syncRows(container, items, templateId, update) {
  const old = new Map(Array.from(container.children, row => [row.dataset.key, row]));
  const template = document.getElementById(templateId);
  const focused = container.contains(document.activeElement);
  items.forEach((item, i) => {
    const key = String(item.id ?? item.idx);
    const row = old.get(key) || template.content.firstElementChild.cloneNode(true);
    old.delete(key);
    row.dataset.key = key;
    update(row, item);
    if (row !== container.children[i]) container.insertBefore(row, container.children[i] || null);
  });
  for (const row of old.values()) row.remove();
  if (focused && !container.contains(document.activeElement)) container.focus({ preventScroll: true });
}

function updateSeatRow(row, s) {
  const host = s.idx === state.hostSeat;
  const you = s.idx === state.viewerSeat;
  row.querySelector(".pk-seat-who").textContent = `Seat ${s.idx + 1} · ${s.name}${host ? " (Host)" : ""}${you ? " (You)" : ""}`;
  const tag = row.querySelector(".pk-tag");
  tag.textContent = `${s.isCpu ? "JEV CPU" : "HUMAN"} · ${s.ready ? "READY" : "NOT READY"}`;
  tag.className = "pk-tag " + (s.ready ? "ok" : "wait");
  const kick = row.querySelector(".pk-kick");
  kick.hidden = state.viewerSeat !== state.hostSeat || s.isCpu || host;
  kick.setAttribute("aria-label", `Kick ${s.name} from seat ${s.idx + 1}`);
}

function updateRequestRow(row, r) {
  row.querySelector(".pk-request-name").textContent = r.name;
  for (const button of row.querySelectorAll("button"))
    button.setAttribute("aria-label", `${button.textContent} ${r.name}`);
}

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
  el.onlinePassword.value = el.joinPassword.value = "";
  roomCode = ""; seatToken = ""; state = null;
  forgetSeat();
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
  finishBeat?.();
  clearTimeout(pollTimer); pollTimer = 0;
  clearTimeout(stepTimer); stepTimer = 0;
}

function shouldDriveJev() {
  if (!state || !active || state.pending || state.street === "lobby") return false;
  if (!state.awaitingJev || state.awaitingJev === "none" || state.viewerSeat === 255) return false;
  if (state.mode === "cpu") return true;
  if (!Array.isArray(state.seats)) return false;
  if (state.viewerSeat === state.hostSeat) return true;
  const hostSeat = state.seats[state.hostSeat];
  return !(hostSeat && hostSeat.occupied && !hostSeat.isCpu);
}

function scheduleLoops() {
  clearTimeout(stepTimer); stepTimer = 0;
  clearTimeout(pollTimer); pollTimer = 0;
  if (!x || !active || !roomCode || !state) return;
  if (shouldDriveJev() && !stepping && (el.alert.hidden || el.retry.hidden) && !state.jevStats?.inFlight && !state.jevStats?.retryRequired) {
    stepTimer = setTimeout(stepJevNow, reduce.matches ? 0 : 80);
  }
  if (state.mode === "online" || state.pending || state.jevStats?.inFlight) {
    pollTimer = setTimeout(pollState, 850);
  }
}

// Count the request itself toward the thinking beat. A slow dealer never waits twice.
function thinkingBeat(until) {
  const left = until - performance.now();
  if (reduce.matches || left <= 0) return;
  return new Promise(resolve => {
    const timer = setTimeout(end, left);
    function end() { clearTimeout(timer); finishBeat = null; resolve(); }
    finishBeat = end;
  });
}

// A transport failure has no server snapshot to turn off the thinking cue.
function setRetryCue(paused) {
  pushStateToWasm({ ...state, jevStats: { ...state.jevStats, retryRequired: paused } });
  el.jevPill.classList.toggle("live", !paused);
  el.status.textContent = paused ? "Waiting for a retry." : "Jev is trying again…";
}

async function stepJevNow(retry = false) {
  if (!active || !roomCode || !seatToken || !state || state.pending || state.street === "lobby" || !state.awaitingJev || state.awaitingJev === "none" || stepping) return;
  const e = epoch, code = roomCode, token = seatToken;
  stepping = true;
  const expectedRev = state.rev;
  if (retry) setRetryCue(false);
  const until = performance.now() + (state.awaitingJev === "bandar" ? 500 : 580);
  try {
    const r = await apiPost("/api/poker/rooms/step", { roomCode: code, expectedRev, retry }, token);
    if (e !== epoch || !active || state.rev !== expectedRev) return;
    if (!r.ok || !r.data?.state) {
      if (isExpired(r)) return expireTable();
      if (r.data?.state) applyState(r.data.state, true, e);
      else setRetryCue(true);
      showAlert("Jev could not finish this decision.", true);
      return;
    }
    const next = r.data.state;
    if (next.rev > expectedRev && !next.jevStats?.retryRequired && !next.jevStats?.inFlight) {
      await thinkingBeat(until);
    }
    if (e !== epoch || !active || state.rev !== expectedRev) return;
    hideAlert();
    applyState(r.data.state);
  } catch (err) {
    if (e === epoch && active && state.rev === expectedRev) {
      setRetryCue(true);
      showAlert("Could not reach Jev.", true);
    }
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
  if (e !== epoch || !active) return;
  if (restoring) pollTimer = setTimeout(pollState, 1500);
  else scheduleLoops();
}

function applyState(nextState, suppressLoops, expectEpoch) {
  if (!nextState || !active) return false;
  if (expectEpoch !== undefined && expectEpoch !== epoch) return false;
  if (roomCode && nextState.code && nextState.code !== roomCode) return false;
  if (state && nextState.rev < state.rev) return false;
  const reconnect = restoring;
  restoring = false;
  if (state && nextState.rev > state.rev) {
    finishBeat?.();
    hideAlert();
  }
  state = nextState;
  if (state.jevStats?.retryRequired && shouldDriveJev()) showAlert("Jev could not finish this decision.", true);
  pushStateToWasm(state, reconnect);
  renderUi();
  if (!suppressLoops) scheduleLoops();
  return true;
}

function pushStateToWasm(st, reconnect = false) {
  if (!x || st?.pending) return;
  try { writeSnapshot(st, reconnect); } catch (error) { rendererFailed(error); }
}

function writeSnapshot(st, reconnect) {
  // The ledger lives in the DOM and can outgrow the renderer's snapshot limit.
  const data = enc.encode(JSON.stringify(st ? { ...st, log: undefined } : { seats: [] }));
  const p = x.blood_alloc(data.length, 16) >>> 0;
  snapshotValid = false;
  if (!p) { el.cv.style.visibility = "hidden"; return; }
  memBytes(p, data.length).set(data);
  if (reconnect) x.poker_flags(h, flags() | 4);
  const accepted = x.poker_set_state(h, p, data.length);
  if (reconnect) x.poker_flags(h, flags());
  paint = true;
  x.blood_free(p, data.length);
  if (!accepted) { el.cv.style.visibility = "hidden"; return; }
  snapshotValid = true;
  playWasmSound();
}

function applyPreset(kind) {
  if (!state || !state.legal || !state.legal.canRaise) return;
  raiseVal = state.legal[kind];
  el.slider.value = String(raiseVal);
  updateRaiseButton();
}

function updateRaiseButton() {
  if (!state) return;
  const verb = state.currentBet === 0 ? "Bet" : "Raise";
  el.raise.textContent = `${verb} ${raiseVal} chips (R)`;
}

function renderPending() {
  el.lobby.hidden = false;
  el.setupPanel.hidden = true;
  el.waitPanel.hidden = true;
  el.pendingPanel.hidden = false;
  el.pendingCode.textContent = state.code || "";
  el.controls.hidden = true;
  el.raiseBar.hidden = true;
  el.nextBar.hidden = true;
  el.status.classList.remove("hot");
  el.status.textContent = "Waiting for host approval.";
  el.handInfo.textContent = "";
}

function renderFlags() {
  const flags = [];
  if (state.locked) flags.push(["LOCKED", "lock"]);
  if (state.passwordProtected) flags.push(["PASSWORD", "hot"]);
  if (state.requireApproval) flags.push(["APPROVAL", ""]);
  flags.push([state.humansOnly ? "HUMANS ONLY" : "BOTS ALLOWED", ""]);
  el.waitFlags.replaceChildren(...flags.map(([text, cls]) => {
    const span = document.createElement("span");
    span.className = "pk-flag" + (cls ? " " + cls : "");
    span.textContent = text;
    return span;
  }));
  el.waitFlags.hidden = false;
}

function renderLobby() {
  el.lobby.hidden = false;
  el.setupPanel.hidden = true;
  el.pendingPanel.hidden = true;
  el.waitPanel.hidden = false;
  el.waitCode.textContent = state.code;
  const isHost = state.viewerSeat === state.hostSeat;
  const requests = state.requests;
  const focusInRequests = el.requestsWrap.contains(document.activeElement);
  renderFlags();
  el.requestsWrap.hidden = !requests.length;
  el.requestsTitle.textContent = `Join Requests (${requests.length})`;
  syncRows(el.requestsList, requests, "pk-request-template", updateRequestRow);
  syncRows(el.waitSeats, state.seats.filter(s => s.occupied), "pk-seat-template", updateSeatRow);
  if (focusInRequests && (el.requestsWrap.hidden || !el.requestsList.contains(document.activeElement)))
    el.waitSeats.focus({ preventScroll: true });

  el.startBtn.hidden = !isHost;
  el.lockBtn.hidden = !isHost;
  el.readyBtn.hidden = isHost;
  el.startFillBtn.hidden = state.canFillCpus === undefined;
  if (isHost) {
    el.startBtn.disabled = !state.canStart;
    el.startFillBtn.disabled = !state.canFillCpus;
    el.lockBtn.textContent = state.locked ? "Unlock Room" : "Lock Room";
    el.lockBtn.setAttribute("aria-pressed", String(!!state.locked));
    if (requests.length) el.waitNote.textContent = `${requests.length} join ${requests.length === 1 ? "request awaits" : "requests await"} your approval. Resolve before starting.`;
    else if (state.canFillCpus) el.waitNote.textContent = "Share the room code, or fill open seats with Jev CPUs when you are ready.";
    else el.waitNote.textContent = state.locked ? "The room is locked. Unlock it to accept new players, or start when everyone is ready." : "Share the room code. Start when at least two players are ready.";
  } else {
    const isReady = state.seats[state.viewerSeat].ready;
    el.readyBtn.textContent = isReady ? "Cancel Ready" : "Ready";
    el.readyBtn.classList.toggle("primary", !isReady);
    el.readyBtn.setAttribute("aria-pressed", String(isReady));
    el.waitNote.textContent = state.locked ? "The host has locked the room. Toggle Ready when you are set." : "Waiting for the host to start. Toggle Ready when you are set.";
  }
  el.controls.hidden = true;
  el.raiseBar.hidden = true;
  el.nextBar.hidden = true;
  el.status.classList.remove("hot");
  el.status.textContent = "Online waiting room.";
  el.handInfo.textContent = `${state.smallBlind}/${state.bigBlind} chips`;
}

function renderUi() {
  el.cv.removeAttribute("aria-description");
  if (!state || state.pending) pushStateToWasm(null);
  if (!state) {
    el.lobby.hidden = restoring;
    ledgerOpen = false;
    el.ledger.hidden = true;
    el.ledgerList.replaceChildren();
    el.cv.setAttribute("aria-label", "Bloody Poker table");
    el.jevStats.hidden = true;
    el.setupPanel.hidden = false;
    el.waitPanel.hidden = true;
    el.pendingPanel.hidden = true;
    el.waitSeats.replaceChildren();
    el.requestsList.replaceChildren();
    el.waitFlags.replaceChildren();
    el.requestsWrap.hidden = true;
    el.roomPill.hidden = true;
    el.controls.hidden = true;
    el.raiseBar.hidden = true;
    el.nextBar.hidden = true;
    el.status.classList.remove("hot");
    el.status.textContent = restoring ? "Reconnecting to your table..." : "Play solo, host a room or join one.";
    el.handInfo.textContent = "";
    return;
  }

  el.roomPill.hidden = false;
  el.roomPill.textContent = "ROOM " + state.code;
  el.jevPill.classList.toggle("live", !state.jevStats?.retryRequired && !!state.awaitingJev && state.awaitingJev !== "none");
  if (state.lastJev && state.lastJev.model) {
    el.jevPill.textContent = `${state.lastJev.model} · ${state.lastJev.confidence}%`;
  } else {
    el.jevPill.textContent = "Jev · Bandar";
  }

  const stats = state.jevStats;
  el.jevStats.hidden = !stats || !stats.requests;
  el.jevStats.textContent = el.jevStats.hidden ? "" :
    `Jev: ${stats.requests} ${stats.requests === 1 ? "request" : "requests"} · ${stats.totalMs} ms total · ${stats.lastMs} ms last${stats.failures ? ` · ${stats.failures} failed` : ""}`;
  const logLines = (state.log || []).slice().reverse().map(line => {
    const li = document.createElement("li");
    li.textContent = line;
    return li;
  });
  el.ledgerList.replaceChildren(...logLines);

  if (state.pending || state.viewerSeat === 255) return renderPending();
  if (state.street === "lobby") return renderLobby();

  el.pendingPanel.hidden = true;
  el.lobby.hidden = true;
  el.cv.setAttribute("aria-label", `Bloody Poker table. Pot: ${state.pot} ${state.pot === 1 ? "chip" : "chips"}.`);
  const hero = state.seats[state.viewerSeat];
  el.cv.setAttribute("aria-description", hero?.handName && !hero.folded ? "Your hand: " + hero.handName : "");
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
  el.allin.disabled = !lg.canAllIn;
  el.raiseBar.hidden = !isMyTurn || !lg.canRaise;
  if (isMyTurn && lg.canRaise) {
    el.slider.min = String(lg.minRaiseTo);
    el.slider.max = String(lg.maxBetTo);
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
    el.status.textContent = "Bandar (Jev) is drawing blindly…";
  } else if (state.awaitingJev === "cpu") {
    el.status.textContent = `${state.awaitingActor} · Jev is thinking…`;
  } else if (isMyTurn) {
    el.status.textContent = "Your turn.";
  } else {
    const turnSeat = state.seats[state.turn];
    el.status.textContent = turnSeat ? `Waiting for ${turnSeat.name}...` : "Waiting...";
  }
}

function onKeyDown(e) {
  if (!x) return;
  if (!active || !state || state.street === "lobby" || document.activeElement.tagName === "INPUT" || document.activeElement.tagName === "SELECT") return;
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
  paint = true;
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
  el.cv.getContext("2d").putImageData(new ImageData(new Uint8ClampedArray(x.memory.buffer, pxPtr, w * hgt * 4), w, hgt), 0, 0);
  if (el.cv.style.visibility) el.cv.style.visibility = "";
}

function playWasmSound() {
  if (!x || !host) return;
  const n = Math.min(SOUND_FRAMES, x.poker_read_sound(h, auPtr, SOUND_FRAMES * 2) >>> 0);
  if (n) host.playSound(new Float32Array(x.memory.buffer, auPtr, n * 2).slice(), n);
}

function loop(now) {
  if (!active || !x) return;
  raf = requestAnimationFrame(loop);
  const dt = lastTs ? Math.min(100, now - lastTs) : 16;
  lastTs = now;
  if (!snapshotValid) return;
  if (!paint && (reduce.matches || !state || state.pending || state.street === "lobby")) return;
  try {
    resizeCanvas();
    paint = false;
    x.poker_tick(h, dt);
    drawWasm();
  } catch (error) { rendererFailed(error); }
}

async function init(cfg) {
  host = cfg;
  const [wasmRes, fontRes, panel] = await Promise.all([
    fetch(new URL("poker.wasm", cfg.base)),
    fetch(new URL("text.sdf", cfg.base)),
    fetch(new URL("poker.html", cfg.base)),
  ]);
  if (!panel.ok) throw new Error("poker.html HTTP " + panel.status);
  if (!wasmRes.ok) throw new Error("poker.wasm HTTP " + wasmRes.status);
  const { instance } = await WebAssembly.instantiate(await wasmRes.arrayBuffer(), {});
  x = instance.exports;
  if (x.__wasm_call_ctors) x.__wasm_call_ctors();
  h = x.poker_create();
  auPtr = x.blood_alloc(SOUND_FRAMES * 8, 16) >>> 0;
  if (!auPtr) throw new Error("poker.wasm alloc failed");
  if (fontRes.ok) {
    const fbytes = new Uint8Array(await fontRes.arrayBuffer());
    const fp = x.blood_alloc(fbytes.length, 16) >>> 0;
    if (fp) {
      memBytes(fp, fbytes.length).set(fbytes);
      x.poker_font(h, fp, fbytes.length);
      x.blood_free(fp, fbytes.length);
    }
  }
  // Only the immutable same-origin template is markup. Player names use textContent.
  cfg.mount.innerHTML = await panel.text();
  bindControls(cfg.mount);
  reduce.addEventListener("change", () => {
    syncFlags();
    paint = true;
    if (reduce.matches) finishBeat?.();
  });
  updateMuteLabel();
}

function open(joinCode) {
  if (active) return;
  if (!x) return location.reload();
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
    pollState();
    if (wanted && wanted !== roomCode) showAlert("Finish or leave your current table before joining another room.");
  } else {
    roomCode = ""; seatToken = ""; state = null;
    if (wanted) {
      setLobbyMode("join");
      el.joinCode.value = wanted;
    }
    renderUi();
  }
  lastTs = 0;
  if (!raf) raf = requestAnimationFrame(loop);
}

window.BloodyPoker = { init, open };
})();
