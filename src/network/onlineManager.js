/**
 * Low-latency WebSocket Multiplayer Client.
 * - Uses same-origin ws(s)://.../ws (works seamlessly over Wi-Fi & Cellular 4G/5G behind Coolify HTTPS).
 * - Sends lightweight heartbeat pings every 5s to keep mobile CGNAT & reverse proxies alive.
 * - Auto-reconnects and rejoins active rooms if a phone switches between Wi-Fi and Mobile Data.
 */
import { game } from '../state/gameState.js';
import { camState } from '../scene/cameraController.js';
import { showScreen, showToast } from '../ui/dom.js';
import { renderLoadoutUI } from '../ui/loadoutUi.js';

const HEARTBEAT_MS = 5_000;
const RECONNECT_DELAYS = [600, 1200, 2000, 3000, 4500];
const QUICK_MATCH_TIMEOUT_SEC = 10;

let ws = null;
let heartbeatTimer = null;
let reconnectTimer = null;
let reconnectAttempt = 0;
let manualDisconnect = false;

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
  roomCode: null,
  role: null, // 'host' | 'guest'
  token: null,
  pingMs: null
};

export function registerOnlineHandlers(handlers) {
  matchHandlers = { ...matchHandlers, ...handlers };
}

function getWsUrl() {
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

  const lobbyBadge = document.getElementById('online-ping-badge');
  if (lobbyBadge) {
    lobbyBadge.textContent = text;
    lobbyBadge.className = `px-2 py-0.5 rounded-full text-[11px] font-extrabold border whitespace-nowrap ${colorClass}`;
  }

  const hudBadge = document.getElementById('hud-ping-badge');
  if (hudBadge) {
    hudBadge.textContent = text;
    hudBadge.classList.toggle('hidden', game.mode !== 'online');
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
}

function startHeartbeat() {
  stopHeartbeat();
  sendPacket('ping', { t: performance.now() });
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
}

function scheduleReconnect() {
  if (manualDisconnect || reconnectTimer) return;
  const delay = RECONNECT_DELAYS[Math.min(reconnectAttempt, RECONNECT_DELAYS.length - 1)];
  reconnectAttempt += 1;

  setConnectionStatusUI('🔄 Menghubungkan ulang ke server...', 'Menjaga koneksi Wi-Fi / Seluler...');
  reconnectTimer = setTimeout(() => {
    reconnectTimer = null;
    connectWebSocket();
  }, delay);
}

function connectWebSocket() {
  if (!window.location.host || window.location.protocol === 'file:') {
    setConnectionStatusUI('⚠️ Jalankan lewat server Bun ("bun run start") untuk Mode Online.');
    return;
  }

  if (ws && (ws.readyState === WebSocket.OPEN || ws.readyState === WebSocket.CONNECTING)) {
    return;
  }

  try {
    ws = new WebSocket(getWsUrl());
  } catch {
    setConnectionStatusUI('⚠️ Server multiplayer tidak terjangkau. Gunakan Mode VS Bot AI.');
    return;
  }

  ws.addEventListener('open', () => {
    onlineState.connected = true;
    reconnectAttempt = 0;
    const isSecure = window.location.protocol === 'https:';
    setConnectionStatusUI(
      '✅ Terhubung ke Server Duel Real-Time',
      isSecure ? 'WSS Terenkripsi (Aman untuk Wi-Fi & Data Seluler)' : 'WebSocket Lokal (Real-Time)'
    );
    startHeartbeat();

    if (quickMatchActive) {
      sendPacket('join_quick_match');
    }

    // Auto-rejoin active room after brief mobile network handoff
    if (onlineState.active && onlineState.roomCode && onlineState.token) {
      sendPacket('rejoin_room', {
        roomCode: onlineState.roomCode,
        token: onlineState.token
      });
    }
  });

  ws.addEventListener('message', (event) => {
    let msg;
    try {
      msg = JSON.parse(event.data);
    } catch {
      return;
    }
    handleServerMessage(msg);
  });

  ws.addEventListener('close', () => {
    onlineState.connected = false;
    stopHeartbeat();
    updatePingUI(null);

    if (manualDisconnect) return;
    if (onlineState.active) {
      showToast('Koneksi terputus, mencoba hubung ulang...');
    }
    scheduleReconnect();
  });

  ws.addEventListener('error', () => {
    // Error is followed by close; keep UI clean if server isn't running
    if (!onlineState.connected && reconnectAttempt === 0) {
      setConnectionStatusUI('⚠️ Server WebSocket belum aktif. Pastikan server Bun berjalan.');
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

function enterWaitingRoomUI(roomCode, role, token, isQuickMatch = false) {
  onlineState.active = true;
  onlineState.roomCode = roomCode;
  onlineState.role = role;
  onlineState.token = token;
  game.mode = 'online';

  if (!isQuickMatch) {
    document.getElementById('online-entry-panel').classList.add('hidden');
    document.getElementById('online-quickmatch-panel').classList.add('hidden');
    document.getElementById('online-waiting-panel').classList.remove('hidden');
    document.getElementById('display-room-code').textContent = roomCode;
  }
}

function enterLoadoutScreenForRoom(roomCode) {
  game.phase = 'loadout';
  game.selectedLoadout = [];
  camState.mode = 'loadout';
  camState.orbitAngle = Math.PI - 0.45;
  camState.orbitPitch = 0.22;
  showScreen('screen-loadout');
  const hintEl = document.getElementById('loadout-online-hint');
  hintEl.classList.remove('hidden');
  hintEl.textContent = `Room ${roomCode}: Pilih 2 item lalu tekan SIAP DUEL!`;
  renderLoadoutUI(true);
}

function handleServerMessage(msg) {
  switch (msg.type) {
    case 'pong': {
      if (typeof msg.t === 'number') {
        updatePingUI(Math.max(1, Math.round(performance.now() - msg.t)));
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
      matchHandlers.onStartMatch?.(msg.myLoadout, msg.oppLoadout);
      matchHandlers.onBeginRound?.(msg.roundDelayMs || 900);
      break;
    }

    case 'round_start': {
      game.round = msg.round;
      matchHandlers.onBeginRound?.(msg.roundDelayMs || 900);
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
      showToast('Terhubung kembali ke room!');
      if (msg.status === 'loadout' && !msg.myReady) {
        enterLoadoutScreenForRoom(msg.roomCode);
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
  connectWebSocket();

  window.addEventListener('online', () => {
    if (!onlineState.connected) {
      reconnectAttempt = 0;
      connectWebSocket();
    }
  });

  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') {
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

  const hudBadge = document.getElementById('hud-ping-badge');
  if (hudBadge) hudBadge.classList.add('hidden');
}

export function startQuickMatch(onFallbackToBot) {
  stopQuickMatchTimer();
  cleanupOnlineListener(true);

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
  if (!onlineState.connected) {
    connectWebSocket();
    showToast('Menghubungkan ke server... Coba klik lagi sebentar.');
    return;
  }
  sendPacket('create_room');
}

export function joinOnlineRoom(codeInput) {
  const code = (codeInput || '').trim().toUpperCase();
  if (code.length !== 4) {
    showToast('Masukkan 4 huruf kode room!');
    return;
  }
  if (!onlineState.connected) {
    connectWebSocket();
    showToast('Menghubungkan ke server... Coba klik lagi sebentar.');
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
