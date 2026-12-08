/**
 * Low-latency WebSocket Multiplayer Client (supports both Online Internet & Local LAN).
 * - NTP-style clock offset calibration keeps round countdowns & TEMBAK! synced.
 * - On Capacitor Android, supports native LAN Host / Auto-Discovery and configurable Online Coolify URL.
 * - On Web, connects same-origin by default and supports QR auto-join via ?room=XXXX.
 */
import { DEFAULT_ONLINE_SERVER_URL, LAN_SERVER_PORT } from '../config/constants.js';
import { game } from '../state/gameState.js';
import { camState } from '../scene/cameraController.js';
import { showScreen, showToast } from '../ui/dom.js';
import { renderLoadoutUI } from '../ui/loadoutUi.js';
import { renderQrCode } from '../ui/qrCode.js';
import {
  fetchWebLanInfo,
  isLanHostingActive,
  isNativeCapacitor,
  startNativeLanHost,
  stopLanScan,
  stopNativeLanHost
} from './lanBridge.js';

const HEARTBEAT_MS = 5_000;
const RECONNECT_DELAYS = [250, 600, 1200, 2200, 3500];
const QUICK_MATCH_TIMEOUT_SEC = 10;
const ONLINE_URL_STORAGE_KEY = 'koboi_online_server_url';

let ws = null;
let activeWsUrl = '';
let heartbeatTimer = null;
let calibrationTimers = [];
let reconnectTimer = null;
let reconnectAttempt = 0;
let everConnected = false;
let manualDisconnect = false;
let pendingLobbyAction = null;
let activeLanHostInfo = null;

const clockSync = {
  offsetMs: 0,
  bestRtt: Infinity,
  calibrated: false
};

let quickMatchActive = false;
let quickMatchInterval = null;
let quickMatchSecondsLeft = QUICK_MATCH_TIMEOUT_SEC;
let quickMatchFallbackCb = null;

let matchHandlers = {
  onStartMatch: null,
  onBeginRound: null,
  onResolveRound: null,
  onOpponentLeft: null
};

export const onlineState = {
  connected: false,
  active: false,
  transportMode: 'online', // 'online' | 'lan'
  roomCode: null,
  role: null, // 'host' | 'guest'
  token: null,
  pingMs: null
};

export function registerOnlineHandlers(handlers) {
  matchHandlers = { ...matchHandlers, ...handlers };
}

/** Returns current server time estimated via NTP-style RTT clock sync. */
export function getServerNowMs() {
  if (clockSync.calibrated || clockSync.offsetMs !== 0) {
    return performance.now() + clockSync.offsetMs;
  }
  return Date.now();
}

function seedClockOffset(serverTime) {
  if (typeof serverTime !== 'number' || clockSync.calibrated) return;
  clockSync.offsetMs = serverTime - performance.now();
}

function updateClockSync(clientPerfSent, serverTime) {
  const nowPerf = performance.now();
  const rtt = Math.max(1, nowPerf - clientPerfSent);
  updatePingUI(Math.round(rtt));

  if (typeof serverTime !== 'number') return;
  if (game.phase === 'wait_signal' || game.phase === 'draw_active') return;

  const sampleOffset = serverTime + rtt * 0.5 - nowPerf;
  clockSync.bestRtt = Math.min(clockSync.bestRtt * 1.05, rtt);
  if (!clockSync.calibrated || rtt <= clockSync.bestRtt * 1.35 + 15) {
    clockSync.offsetMs = clockSync.calibrated
      ? clockSync.offsetMs * 0.4 + sampleOffset * 0.6
      : sampleOffset;
    clockSync.calibrated = true;
  }
}

export function normalizeServerToWsUrl(rawInput) {
  const raw = String(rawInput || '').trim();
  if (!raw) return '';

  let urlStr = raw;
  if (!/^[a-z]+:\/\//i.test(urlStr)) {
    const isPrivate = /^(localhost|127\.|192\.168\.|10\.|172\.(1[6-9]|2\d|3[01])\.)/i.test(urlStr);
    urlStr = `${isPrivate ? 'ws' : 'wss'}://${urlStr}`;
  }

  try {
    const parsed = new URL(urlStr);
    if (parsed.protocol === 'https:') parsed.protocol = 'wss:';
    else if (parsed.protocol === 'http:') parsed.protocol = 'ws:';
    else if (parsed.protocol !== 'wss:' && parsed.protocol !== 'ws:') return '';

    if (!parsed.pathname || parsed.pathname === '/') {
      parsed.pathname = '/ws';
    }
    parsed.search = '';
    parsed.hash = '';
    return parsed.toString();
  } catch {
    return '';
  }
}

export function getSavedOnlineServerUrl() {
  try {
    return localStorage.getItem(ONLINE_URL_STORAGE_KEY) || DEFAULT_ONLINE_SERVER_URL;
  } catch {
    return DEFAULT_ONLINE_SERVER_URL;
  }
}

export function saveOnlineServerUrl(rawUrl) {
  const clean = String(rawUrl || '').trim();
  const wsUrl = clean ? normalizeServerToWsUrl(clean) : '';
  if (clean && !wsUrl) {
    showToast('Alamat server tidak valid (contoh: https://koboi.domainkamu.com)');
    return false;
  }
  try {
    if (clean) localStorage.setItem(ONLINE_URL_STORAGE_KEY, clean);
    else localStorage.removeItem(ONLINE_URL_STORAGE_KEY);
  } catch {
    // Ignore storage error
  }
  if (onlineState.transportMode === 'online') {
    switchConnectionTarget(getDefaultOnlineWsUrl(), 'online');
  }
  return true;
}

export function getDefaultOnlineWsUrl() {
  if (isNativeCapacitor()) {
    return normalizeServerToWsUrl(getSavedOnlineServerUrl());
  }
  if (!window.location.host || window.location.protocol === 'file:') return '';
  const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
  return `${proto}//${window.location.host}/ws`;
}

function sendPacket(type, payload = {}) {
  if (!ws || ws.readyState !== WebSocket.OPEN) return false;
  ws.send(JSON.stringify({ type, ...payload }));
  return true;
}

function updatePingUI(ms) {
  onlineState.pingMs = ms;
  const text = typeof ms === 'number' ? `📶 ${ms} ms` : '📶 -- ms';
  let colorClass = 'border-amber-500/40 bg-stone-900/80 text-amber-200';
  if (typeof ms === 'number') {
    if (ms < 70) colorClass = 'border-emerald-400/60 bg-emerald-950/70 text-emerald-300';
    else if (ms < 150) colorClass = 'border-amber-400/60 bg-amber-950/70 text-amber-300';
    else colorClass = 'border-red-400/60 bg-red-950/70 text-red-300';
  }

  ['online-ping-badge', 'lan-ping-badge'].forEach((id) => {
    const el = document.getElementById(id);
    if (el) {
      el.textContent = text;
      el.className = `px-2 py-0.5 rounded-full text-[11px] font-extrabold border whitespace-nowrap ${colorClass}`;
    }
  });

  const hudBadge = document.getElementById('hud-ping-badge');
  if (hudBadge) {
    hudBadge.textContent = text;
    hudBadge.className = `${game.mode === 'online' ? '' : 'hidden '}px-2 py-0.5 rounded-lg text-[10px] font-extrabold border whitespace-nowrap ${colorClass}`;
  }
}

function setConnectionStatusUI(text, detail = '') {
  const statusEl = document.getElementById('online-auth-status');
  const uidRow = document.getElementById('online-uid-row');
  const uidText = document.getElementById('online-uid-text');
  if (statusEl) statusEl.textContent = text;
  if (uidRow && uidText) {
    if (detail) {
      uidRow.classList.remove('hidden');
      uidText.textContent = detail;
    } else {
      uidRow.classList.add('hidden');
    }
  }

  const lanStatusEl = document.getElementById('lan-status-text');
  if (lanStatusEl && onlineState.transportMode === 'lan') {
    lanStatusEl.textContent = text;
  }
}

function startHeartbeat() {
  stopHeartbeat();
  sendPacket('ping', { t: performance.now() });
  calibrationTimers.push(
    setTimeout(() => {
      if (ws && ws.readyState === WebSocket.OPEN) sendPacket('ping', { t: performance.now() });
    }, 200),
    setTimeout(() => {
      if (ws && ws.readyState === WebSocket.OPEN) sendPacket('ping', { t: performance.now() });
    }, 550)
  );
  heartbeatTimer = setInterval(() => {
    if (ws && ws.readyState === WebSocket.OPEN) {
      sendPacket('ping', { t: performance.now() });
    }
  }, HEARTBEAT_MS);
}

function stopHeartbeat() {
  if (heartbeatTimer) {
    clearInterval(heartbeatTimer);
    heartbeatTimer = null;
  }
  calibrationTimers.forEach((id) => clearTimeout(id));
  calibrationTimers = [];
}

function scheduleReconnect() {
  if (manualDisconnect || reconnectTimer || !activeWsUrl) return;
  const delay = RECONNECT_DELAYS[Math.min(reconnectAttempt, RECONNECT_DELAYS.length - 1)];
  reconnectAttempt += 1;

  if (!everConnected && reconnectAttempt >= 3) {
    setConnectionStatusUI(
      onlineState.transportMode === 'lan'
        ? '⚠️ Server LAN tidak merespons.'
        : '⚠️ Server Online belum merespons.',
      onlineState.transportMode === 'lan'
        ? 'Pastikan kedua HP berada di Wi-Fi / Hotspot yang sama.'
        : 'Cek koneksi internet atau alamat server.'
    );
  } else {
    setConnectionStatusUI('🔄 Menghubungkan ulang...', 'Menjaga koneksi multiplayer...');
  }
  reconnectTimer = setTimeout(() => {
    reconnectTimer = null;
    connectWebSocket();
  }, delay);
}

function closeCurrentSocket() {
  stopHeartbeat();
  if (reconnectTimer) {
    clearTimeout(reconnectTimer);
    reconnectTimer = null;
  }
  if (ws) {
    const oldWs = ws;
    ws = null;
    try {
      oldWs.close();
    } catch {
      // Ignore
    }
  }
  onlineState.connected = false;
  updatePingUI(null);
}

export function switchConnectionTarget(wsUrl, transportMode = 'online') {
  const normalized = wsUrl || '';
  if (normalized === activeWsUrl && transportMode === onlineState.transportMode) {
    if (!ws && normalized) connectWebSocket();
    return;
  }

  closeCurrentSocket();
  activeWsUrl = normalized;
  onlineState.transportMode = transportMode;
  everConnected = false;
  reconnectAttempt = 0;
  clockSync.offsetMs = 0;
  clockSync.bestRtt = Infinity;
  clockSync.calibrated = false;

  if (!activeWsUrl) {
    if (isNativeCapacitor() && transportMode === 'online') {
      setConnectionStatusUI(
        '🌐 Isi URL Server Online (Coolify) di bawah',
        'Atau pilih Mode LAN untuk mabar tanpa internet.'
      );
    }
    return;
  }

  manualDisconnect = false;
  connectWebSocket();
}

function connectWebSocket() {
  if (!activeWsUrl) {
    if (isNativeCapacitor() && onlineState.transportMode === 'online') {
      setConnectionStatusUI(
        '🌐 Isi URL Server Online (Coolify) di bawah',
        'Atau pilih Mode LAN untuk mabar tanpa internet.'
      );
    } else if (!isNativeCapacitor() && (!window.location.host || window.location.protocol === 'file:')) {
      setConnectionStatusUI('⚠️ Jalankan lewat server Bun ("bun run start") untuk Mode Online.');
    }
    return;
  }

  if (ws && (ws.readyState === WebSocket.OPEN || ws.readyState === WebSocket.CONNECTING)) {
    return;
  }

  let socket;
  try {
    socket = new WebSocket(activeWsUrl);
  } catch {
    setConnectionStatusUI('⚠️ Server multiplayer tidak terjangkau. Gunakan Mode VS Bot AI.');
    return;
  }
  ws = socket;

  socket.addEventListener('open', () => {
    if (ws !== socket) return;
    onlineState.connected = true;
    everConnected = true;
    reconnectAttempt = 0;
    const isSecure = activeWsUrl.startsWith('wss:');
    setConnectionStatusUI(
      onlineState.transportMode === 'lan'
        ? '✅ Terhubung ke Room LAN (Wi-Fi / Hotspot)'
        : '✅ Terhubung ke Server Duel Real-Time',
      onlineState.transportMode === 'lan'
        ? 'Koneksi LAN Langsung (Minim Delay)'
        : isSecure
          ? 'WSS Terenkripsi (Aman untuk Wi-Fi & Data Seluler)'
          : 'WebSocket Lokal (Real-Time)'
    );
    startHeartbeat();

    if (quickMatchActive) {
      sendPacket('join_quick_match');
    } else if (pendingLobbyAction) {
      const action = pendingLobbyAction;
      pendingLobbyAction = null;
      sendPacket(action.type, action.payload || {});
    }

    // Auto-rejoin active room after brief mobile network handoff
    if (onlineState.active && onlineState.roomCode && onlineState.token) {
      sendPacket('rejoin_room', {
        roomCode: onlineState.roomCode,
        token: onlineState.token
      });
    }
  });

  socket.addEventListener('message', (event) => {
    if (ws !== socket) return;
    let msg;
    try {
      msg = JSON.parse(event.data);
    } catch {
      return;
    }
    handleServerMessage(msg);
  });

  socket.addEventListener('close', () => {
    if (ws !== socket) return;
    ws = null;
    onlineState.connected = false;
    stopHeartbeat();
    updatePingUI(null);

    if (manualDisconnect) return;
    if (onlineState.active) {
      showToast('Koneksi terputus, mencoba hubung ulang...');
    }
    scheduleReconnect();
  });

  socket.addEventListener('error', () => {
    if (ws !== socket) return;
    if (!onlineState.connected && reconnectAttempt === 0) {
      setConnectionStatusUI(
        onlineState.transportMode === 'lan'
          ? '⚠️ Menghubungkan ke Host LAN...'
          : '⚠️ Menghubungkan ke Server WebSocket...'
      );
    }
  });
}

function stopQuickMatchTimer() {
  quickMatchActive = false;
  quickMatchFallbackCb = null;
  if (quickMatchInterval) {
    clearInterval(quickMatchInterval);
    quickMatchInterval = null;
  }
}

async function renderLanHostWaitingBox(roomCode) {
  document.getElementById('lan-entry-panel').classList.add('hidden');
  document.getElementById('lan-waiting-panel').classList.remove('hidden');
  document.getElementById('lan-display-room-code').textContent = roomCode;

  let ip = activeLanHostInfo?.primaryIp || '';
  let port = activeLanHostInfo?.port || LAN_SERVER_PORT;

  if (!ip && !isNativeCapacitor()) {
    const webInfo = await fetchWebLanInfo();
    if (webInfo) {
      ip = webInfo.primaryIp || '';
      port = webInfo.port || port;
    }
  }

  const ipEl = document.getElementById('lan-host-ip-text');
  const qrBox = document.getElementById('lan-qr-box');
  if (ip) {
    const joinUrl = `http://${ip}:${port}/?room=${roomCode}`;
    if (ipEl) ipEl.textContent = `${ip}:${port}`;
    renderQrCode(qrBox, joinUrl);
  } else {
    if (ipEl) ipEl.textContent = 'Wi-Fi / Hotspot belum terdeteksi';
    if (qrBox) qrBox.innerHTML = '<span class="text-xs text-stone-700 font-bold">Aktifkan Wi-Fi / Hotspot untuk QR</span>';
  }
}

function enterWaitingRoomUI(roomCode, role, token, isQuickMatch = false) {
  onlineState.active = true;
  onlineState.roomCode = roomCode;
  onlineState.role = role;
  onlineState.token = token;
  game.mode = 'online';

  if (isQuickMatch) return;

  if (onlineState.transportMode === 'lan') {
    showScreen('screen-lan');
    renderLanHostWaitingBox(roomCode);
    return;
  }

  document.getElementById('online-entry-panel').classList.add('hidden');
  document.getElementById('online-quickmatch-panel').classList.add('hidden');
  document.getElementById('online-waiting-panel').classList.remove('hidden');
  document.getElementById('display-room-code').textContent = roomCode;
}

function enterLoadoutScreenForRoom(roomCode) {
  stopLanScan();
  game.phase = 'loadout';
  game.selectedLoadout = [];
  camState.mode = 'loadout';
  camState.orbitAngle = Math.PI - 0.45;
  camState.orbitPitch = 0.22;
  showScreen('screen-loadout');
  const hintEl = document.getElementById('loadout-online-hint');
  hintEl.classList.remove('hidden');
  const modePrefix = onlineState.transportMode === 'lan' ? 'LAN Room' : 'Room';
  hintEl.textContent = `${modePrefix} ${roomCode}: Pilih 2 item lalu tekan SIAP DUEL!`;
  renderLoadoutUI(true);
}

function handleServerMessage(msg) {
  switch (msg.type) {
    case 'welcome': {
      seedClockOffset(msg.serverTime);
      break;
    }

    case 'pong': {
      if (typeof msg.t === 'number') {
        updateClockSync(msg.t, msg.serverTime);
      }
      break;
    }

    case 'error': {
      showToast(msg.message || 'Terjadi kesalahan room.');
      break;
    }

    case 'room_created': {
      if (msg.quickMatch) stopQuickMatchTimer();
      enterWaitingRoomUI(msg.roomCode, 'host', msg.token, Boolean(msg.quickMatch));
      break;
    }

    case 'room_joined': {
      if (msg.quickMatch) stopQuickMatchTimer();
      enterWaitingRoomUI(msg.roomCode, 'guest', msg.token, Boolean(msg.quickMatch));
      break;
    }

    case 'enter_loadout': {
      stopQuickMatchTimer();
      enterLoadoutScreenForRoom(msg.roomCode);
      break;
    }

    case 'match_start': {
      seedClockOffset(msg.serverTime);
      matchHandlers.onStartMatch?.(msg.myLoadout, msg.oppLoadout);
      matchHandlers.onBeginRound?.({
        roundDelayMs: msg.roundDelayMs || 900,
        countdownStartAt: msg.countdownStartAt,
        drawAt: msg.drawAt
      });
      break;
    }

    case 'round_start': {
      seedClockOffset(msg.serverTime);
      game.round = msg.round;
      matchHandlers.onBeginRound?.({
        roundDelayMs: msg.roundDelayMs || 900,
        countdownStartAt: msg.countdownStartAt,
        drawAt: msg.drawAt
      });
      break;
    }

    case 'round_actions': {
      matchHandlers.onResolveRound?.(msg.myAction, msg.oppAction);
      break;
    }

    case 'opponent_wants_rematch': {
      showToast('Lawan mengajak Rematch! Tekan Tanding Ulang.');
      break;
    }

    case 'opponent_reconnecting': {
      showToast(`Sinyal lawan terganggu, menunggu ${msg.graceSeconds || 20}d...`);
      break;
    }

    case 'opponent_reconnected': {
      showToast('Lawan terhubung kembali!');
      break;
    }

    case 'rejoin_ok': {
      seedClockOffset(msg.serverTime);
      showToast('Terhubung kembali ke room!');
      if (msg.status === 'loadout' && !msg.myReady) {
        enterLoadoutScreenForRoom(msg.roomCode);
      } else if (msg.status === 'playing') {
        if (msg.lastRoundActions && msg.lastRoundActions.round === game.round && game.phase === 'resolving') {
          matchHandlers.onResolveRound?.(msg.lastRoundActions.myAction, msg.lastRoundActions.oppAction);
        } else if (game.phase === 'round_end' && !msg.myNextReady) {
          signalOnlineNextRound();
        }
      }
      break;
    }

    case 'rejoin_failed':
    case 'opponent_left': {
      showToast(msg.reason || 'Lawan keluar dari room.');
      cleanupOnlineListener(false);
      matchHandlers.onOpponentLeft?.();
      break;
    }

    default:
      break;
  }
}

export function initOnlineConnection() {
  manualDisconnect = false;

  if (!isNativeCapacitor() && window.location.search) {
    const params = new URLSearchParams(window.location.search);
    const qrRoom = (params.get('room') || '').trim().toUpperCase();
    if (/^[A-Z]{4}$/.test(qrRoom)) {
      pendingLobbyAction = { type: 'join_room', payload: { roomCode: qrRoom } };
      showToast(`Gabung otomatis ke Room ${qrRoom}...`);
      try {
        window.history.replaceState({}, '', window.location.pathname);
      } catch {
        // Ignore
      }
    }
  }

  switchConnectionTarget(getDefaultOnlineWsUrl(), 'online');

  window.addEventListener('online', () => {
    if (!onlineState.connected && activeWsUrl) {
      reconnectAttempt = 0;
      connectWebSocket();
    }
  });

  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible' && activeWsUrl) {
      if (!onlineState.connected) {
        reconnectAttempt = 0;
        connectWebSocket();
      } else {
        sendPacket('ping', { t: performance.now() });
      }
    }
  });
}

export function cleanupOnlineListener(notifyServer = true) {
  stopQuickMatchTimer();
  pendingLobbyAction = null;
  if (notifyServer) {
    sendPacket('cancel_quick_match');
  }
  if (notifyServer && onlineState.active) {
    sendPacket('leave_room');
  }
  onlineState.active = false;
  onlineState.roomCode = null;
  onlineState.role = null;
  onlineState.token = null;

  if (isLanHostingActive()) {
    activeLanHostInfo = null;
    stopNativeLanHost();
  }

  const hudBadge = document.getElementById('hud-ping-badge');
  if (hudBadge) hudBadge.classList.add('hidden');
}

export function prepareOnlineLobbyConnection() {
  activeLanHostInfo = null;
  switchConnectionTarget(getDefaultOnlineWsUrl(), 'online');
}

export async function createLanRoomFlow() {
  cleanupOnlineListener(true);
  await stopLanScan();

  if (isNativeCapacitor()) {
    try {
      setConnectionStatusUI('🔄 Menyalakan server LAN di HP...', '');
      const info = await startNativeLanHost();
      activeLanHostInfo = info;
      pendingLobbyAction = { type: 'create_room', payload: { roomCode: info.roomCode } };
      switchConnectionTarget(`ws://127.0.0.1:${info.port}/ws`, 'lan');
    } catch (err) {
      showToast(err?.message || 'Gagal membuka room LAN di HP.');
    }
    return;
  }

  // Web mode (e.g. Bun running on a laptop on the same Wi-Fi)
  const webWs = getDefaultOnlineWsUrl();
  if (!webWs) {
    showToast('Mode LAN Web butuh server Bun aktif.');
    return;
  }
  pendingLobbyAction = { type: 'create_room' };
  switchConnectionTarget(webWs, 'lan');
}

export function joinLanRoomTarget(rawHost, rawCode, defaultPort = LAN_SERVER_PORT) {
  const code = String(rawCode || '').trim().toUpperCase();
  if (!/^[A-Z]{4}$/.test(code)) {
    showToast('Kode room harus 4 huruf!');
    return;
  }

  let hostPart = String(rawHost || '').trim();
  hostPart = hostPart.replace(/^(https?|wss?):\/\//i, '').replace(/\/.*$/, '');
  if (!hostPart) {
    showToast('Masukkan IP Host LAN (mis. 192.168.43.1)!');
    return;
  }
  if (!hostPart.includes(':')) {
    hostPart = `${hostPart}:${defaultPort}`;
  }

  cleanupOnlineListener(true);
  stopLanScan();
  pendingLobbyAction = { type: 'join_room', payload: { roomCode: code } };
  switchConnectionTarget(`ws://${hostPart}/ws`, 'lan');
  showToast(`Menghubungkan ke ${hostPart} (${code})...`);
}

export function startQuickMatch(onFallbackToBot) {
  stopQuickMatchTimer();
  cleanupOnlineListener(true);
  prepareOnlineLobbyConnection();

  if (!activeWsUrl) {
    document.getElementById('online-entry-panel').classList.remove('hidden');
    document.getElementById('online-waiting-panel').classList.add('hidden');
    document.getElementById('online-quickmatch-panel').classList.add('hidden');
    showScreen('screen-online');
    showToast('Isi URL Server Online dulu, atau gunakan Main LAN / VS Bot!');
    return;
  }

  quickMatchActive = true;
  quickMatchFallbackCb = onFallbackToBot;
  quickMatchSecondsLeft = QUICK_MATCH_TIMEOUT_SEC;

  document.getElementById('online-entry-panel').classList.add('hidden');
  document.getElementById('online-waiting-panel').classList.add('hidden');
  document.getElementById('online-quickmatch-panel').classList.remove('hidden');
  document.getElementById('quickmatch-countdown').textContent = `${quickMatchSecondsLeft}d`;
  showScreen('screen-online');

  if (onlineState.connected) {
    sendPacket('join_quick_match');
  } else {
    connectWebSocket();
  }

  quickMatchInterval = setInterval(() => {
    quickMatchSecondsLeft -= 1;
    const countEl = document.getElementById('quickmatch-countdown');
    if (countEl) countEl.textContent = `${Math.max(0, quickMatchSecondsLeft)}d`;

    if (quickMatchSecondsLeft <= 0) {
      const fallback = quickMatchFallbackCb;
      stopQuickMatchTimer();
      sendPacket('cancel_quick_match');
      showToast('Belum ada lawan Quick Match — beralih ke Bot AI!');
      fallback?.();
    }
  }, 1000);
}

export function cancelQuickMatch() {
  stopQuickMatchTimer();
  sendPacket('cancel_quick_match');
}

export function createOnlineRoom() {
  prepareOnlineLobbyConnection();
  if (!activeWsUrl) {
    showToast('Masukkan URL Server Online (Coolify) dulu!');
    return;
  }
  if (!onlineState.connected) {
    pendingLobbyAction = { type: 'create_room' };
    connectWebSocket();
    showToast('Menghubungkan & langsung membuat room...');
    return;
  }
  sendPacket('create_room');
}

export function joinOnlineRoom(codeInput) {
  prepareOnlineLobbyConnection();
  if (!activeWsUrl) {
    showToast('Masukkan URL Server Online (Coolify) dulu!');
    return;
  }
  const code = (codeInput || '').trim().toUpperCase();
  if (code.length !== 4) {
    showToast('Masukkan 4 huruf kode room!');
    return;
  }
  if (!onlineState.connected) {
    pendingLobbyAction = { type: 'join_room', payload: { roomCode: code } };
    connectWebSocket();
    showToast(`Menghubungkan & gabung room ${code}...`);
    return;
  }
  sendPacket('join_room', { roomCode: code });
}

export function uploadOnlineLoadout() {
  if (!onlineState.roomCode) return;
  const hintEl = document.getElementById('loadout-online-hint');
  hintEl.classList.remove('hidden');
  hintEl.textContent = '⏳ Menunggu lawan selesai memilih item...';
  document.getElementById('btn-confirm-loadout').disabled = true;
  sendPacket('submit_loadout', { loadout: game.selectedLoadout });
}

export function uploadOnlineAction(shotObj) {
  if (!onlineState.roomCode) return;
  sendPacket('submit_shot', { shot: shotObj });
}

export function signalOnlineNextRound() {
  if (!onlineState.roomCode) return;
  sendPacket('next_round_ready', { round: game.round });
}

export function requestOnlineRematch() {
  if (!onlineState.roomCode) return false;
  showToast('Menunggu lawan menyetujui Rematch...');
  sendPacket('rematch_ready');
  return true;
}
