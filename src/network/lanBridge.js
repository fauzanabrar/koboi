/**
 * Native Android LAN bridge & Web LAN info helper.
 * - On Capacitor Android, runs the shared JS RoomManager over LanDuel's local HTTP+WS server
 *   and exposes mDNS + UDP auto-discovery for nearby phones on the same Wi-Fi or Hotspot.
 * - On Web (e.g. Bun server on a laptop), fetches /api/lan-info so players can scan a QR code.
 */
import { LAN_SERVER_PORT } from '../config/constants.js';
import { RoomManager } from '../shared/roomManager.js';
import { dispatchRoomMessage, parseClientMessage, sendJson } from '../shared/protocol.js';

const ROOM_CODE_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ';
const DISCOVERY_STALE_MS = 5000;

let hostRoomManager = null;
let hostClients = new Map();
let hostClientListener = null;
let hostCleanupTimer = null;
let hostActive = false;

let discoveredRooms = new Map();
let scanFoundListener = null;
let scanLostListener = null;
let scanPruneTimer = null;
let scanCallback = null;

export function isNativeCapacitor() {
  return Boolean(window.Capacitor?.isNativePlatform?.());
}

export function getLanPlugin() {
  return window.Capacitor?.Plugins?.LanDuel || null;
}

export function isLanHostingActive() {
  return hostActive;
}

function generateFourLetterCode() {
  let code = '';
  for (let i = 0; i < 4; i++) {
    code += ROOM_CODE_CHARS[Math.floor(Math.random() * ROOM_CODE_CHARS.length)];
  }
  return code;
}

/** Starts local HTTP+WS server & mDNS/UDP advertising on Android and binds RoomManager. */
export async function startNativeLanHost() {
  const plugin = getLanPlugin();
  if (!plugin) {
    throw new Error('Plugin LAN native tidak tersedia di perangkat ini.');
  }

  await stopNativeLanHost();

  const roomCode = generateFourLetterCode();
  hostRoomManager = new RoomManager();
  hostClients = new Map();

  hostClientListener = await plugin.addListener('lanClientEvent', (ev) => {
    const clientId = ev?.clientId;
    if (!clientId || !hostRoomManager) return;

    if (ev.event === 'open') {
      const socketAdapter = {
        readyState: 1,
        data: { roomCode: null, role: null, token: null },
        send(jsonText) {
          plugin.sendToClient({ clientId, data: jsonText }).catch(() => {});
        }
      };
      hostClients.set(clientId, socketAdapter);
      sendJson(socketAdapter, 'welcome', { serverTime: Date.now() });
    } else if (ev.event === 'message') {
      const sock = hostClients.get(clientId);
      if (!sock) return;
      const msg = parseClientMessage(ev.data);
      dispatchRoomMessage(hostRoomManager, sock, msg);
    } else if (ev.event === 'close') {
      const sock = hostClients.get(clientId);
      if (!sock) return;
      sock.readyState = 3;
      hostClients.delete(clientId);
      hostRoomManager.cancelQuickMatch(sock);
      hostRoomManager.leaveRoom(sock, false);
    }
  });

  hostCleanupTimer = setInterval(() => {
    hostRoomManager?.cleanupStaleRooms();
  }, 15_000);

  try {
    const info = await plugin.startHost({
      port: LAN_SERVER_PORT,
      roomCode
    });
    hostActive = true;
    return {
      roomCode,
      port: info.port || LAN_SERVER_PORT,
      primaryIp: info.primaryIp || '',
      ips: Array.isArray(info.ips) ? info.ips : [],
      hostName: info.hostName || 'Android'
    };
  } catch (err) {
    await stopNativeLanHost();
    throw err;
  }
}

/** Stops the local LAN Host server and cleans up all active room state. */
export async function stopNativeLanHost() {
  hostActive = false;
  if (hostCleanupTimer) {
    clearInterval(hostCleanupTimer);
    hostCleanupTimer = null;
  }
  if (hostClientListener) {
    try {
      await hostClientListener.remove();
    } catch {
      // Ignore listener removal error
    }
    hostClientListener = null;
  }
  if (hostRoomManager) {
    for (const sock of hostClients.values()) {
      sock.readyState = 3;
      hostRoomManager.leaveRoom(sock, true);
    }
    hostRoomManager.rooms.clear();
    hostRoomManager = null;
  }
  hostClients.clear();

  const plugin = getLanPlugin();
  if (plugin) {
    try {
      await plugin.stopHost();
    } catch {
      // Ignore stop error
    }
  }
}

function emitDiscoveryList() {
  if (!scanCallback) return;
  const now = Date.now();
  for (const [key, item] of discoveredRooms.entries()) {
    if (now - item.lastSeenAt > DISCOVERY_STALE_MS) {
      discoveredRooms.delete(key);
    }
  }
  const rooms = Array.from(discoveredRooms.values()).sort((a, b) => b.lastSeenAt - a.lastSeenAt);
  scanCallback(rooms);
}

/** Starts mDNS + UDP auto-discovery for nearby LAN rooms. */
export async function startLanScan(onRoomsUpdated) {
  const plugin = getLanPlugin();
  if (!plugin) return { supported: false, primaryIp: '' };

  await stopLanScan();
  discoveredRooms = new Map();
  scanCallback = onRoomsUpdated;

  scanFoundListener = await plugin.addListener('lanRoomFound', (ev) => {
    if (!ev?.ip || !ev?.roomCode) return;
    const port = Number(ev.port) || LAN_SERVER_PORT;
    const roomCode = String(ev.roomCode).trim().toUpperCase();
    const key = `${ev.ip}:${port}:${roomCode}`;
    discoveredRooms.set(key, {
      ip: ev.ip,
      port,
      roomCode,
      hostName: ev.hostName || 'Host LAN',
      source: ev.source || 'lan',
      lastSeenAt: Date.now()
    });
    emitDiscoveryList();
  });

  scanLostListener = await plugin.addListener('lanRoomLost', (ev) => {
    const svcName = String(ev?.serviceName || '');
    if (!svcName) return;
    for (const [key, item] of discoveredRooms.entries()) {
      if (`Koboi-${item.roomCode}` === svcName) {
        discoveredRooms.delete(key);
      }
    }
    emitDiscoveryList();
  });

  scanPruneTimer = setInterval(emitDiscoveryList, 1500);
  const netInfo = await plugin.startDiscovery();
  emitDiscoveryList();
  return {
    supported: true,
    primaryIp: netInfo?.primaryIp || ''
  };
}

/** Stops mDNS + UDP scanning. */
export async function stopLanScan() {
  scanCallback = null;
  if (scanPruneTimer) {
    clearInterval(scanPruneTimer);
    scanPruneTimer = null;
  }
  if (scanFoundListener) {
    try {
      await scanFoundListener.remove();
    } catch {
      // Ignore
    }
    scanFoundListener = null;
  }
  if (scanLostListener) {
    try {
      await scanLostListener.remove();
    } catch {
      // Ignore
    }
    scanLostListener = null;
  }
  discoveredRooms.clear();

  const plugin = getLanPlugin();
  if (plugin) {
    try {
      await plugin.stopDiscovery();
    } catch {
      // Ignore
    }
  }
}

/** Fetches LAN IPv4 addresses when running from a local Bun server on Web. */
export async function fetchWebLanInfo() {
  if (isNativeCapacitor() || window.location.protocol === 'file:') return null;
  try {
    const res = await fetch('/api/lan-info', { cache: 'no-store' });
    if (!res.ok) return null;
    return await res.json();
  } catch {
    return null;
  }
}
