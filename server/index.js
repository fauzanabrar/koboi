/**
 * Bun HTTP + WebSocket Server for DUEL CEPAT 1v1.
 * Serves the static frontend AND handles low-latency WebSocket multiplayer on the same port,
 * ideal for Oracle Cloud + Coolify (Traefik/Caddy reverse proxy over HTTPS/WSS).
 */
import path from 'node:path';
import { RoomManager } from './roomManager.js';
import { parseClientMessage, sendJson } from './protocol.js';

const PORT = Number(process.env.PORT || 3001);
const HOST = process.env.HOST || '0.0.0.0';
const PROJECT_ROOT = path.resolve(import.meta.dir, '..');

const ALLOWED_STATIC_PREFIXES = ['/styles/', '/src/'];
const ALLOWED_EXACT_FILES = new Set(['/', '/index.html', '/guide.html']);

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon'
};

const roomManager = new RoomManager();
const activeSockets = new Set();

function resolveSafeStaticFile(pathname) {
  const cleanPath = pathname === '/' ? '/index.html' : pathname;

  const isAllowed =
    ALLOWED_EXACT_FILES.has(pathname) ||
    ALLOWED_STATIC_PREFIXES.some((prefix) => cleanPath.startsWith(prefix));

  if (!isAllowed) return null;

  const resolved = path.resolve(PROJECT_ROOT, '.' + cleanPath);
  if (!resolved.startsWith(PROJECT_ROOT + path.sep)) return null;
  return resolved;
}

const server = Bun.serve({
  hostname: HOST,
  port: PORT,

  async fetch(req, bunServer) {
    const url = new URL(req.url);

    // 1. Coolify / Load-balancer health check
    if (url.pathname === '/health') {
      return Response.json({
        ok: true,
        runtime: 'bun',
        rooms: roomManager.getRoomCount(),
        clients: activeSockets.size,
        uptimeSec: Math.round(process.uptime())
      });
    }

    // 2. WebSocket upgrade endpoint (same-origin /ws works over both Wi-Fi & Cellular WSS)
    if (url.pathname === '/ws') {
      const upgraded = bunServer.upgrade(req, {
        data: {
          roomCode: null,
          role: null,
          token: null,
          lastPongAt: Date.now()
        }
      });
      if (upgraded) return undefined;
      return new Response('WebSocket upgrade failed', { status: 400 });
    }

    // 3. Safe static file serving
    const filePath = resolveSafeStaticFile(url.pathname);
    if (!filePath) {
      return new Response('Not Found', { status: 404 });
    }

    const file = Bun.file(filePath);
    if (!(await file.exists())) {
      return new Response('Not Found', { status: 404 });
    }

    const ext = path.extname(filePath).toLowerCase();
    return new Response(file, {
      headers: {
        'Content-Type': MIME_TYPES[ext] || 'application/octet-stream',
        'Cache-Control': ext === '.html' ? 'no-cache' : 'public, max-age=300'
      }
    });
  },

  websocket: {
    perMessageDeflate: false, // Zero compression delay for tiny quick-draw packets
    maxPayloadLength: 4096,
    idleTimeout: 60,
    sendPings: true,

    open(ws) {
      activeSockets.add(ws);
      ws.data.lastPongAt = Date.now();
      sendJson(ws, 'welcome', { serverTime: Date.now() });
    },

    message(ws, raw) {
      ws.data.lastPongAt = Date.now();
      const msg = parseClientMessage(typeof raw === 'string' ? raw : new TextDecoder().decode(raw));
      if (!msg) return;

      switch (msg.type) {
        case 'ping':
          sendJson(ws, 'pong', { t: msg.t, serverTime: Date.now() });
          break;
        case 'create_room':
          roomManager.createRoom(ws);
          break;
        case 'join_room':
          roomManager.joinRoom(ws, msg.roomCode);
          break;
        case 'rejoin_room':
          roomManager.rejoinRoom(ws, msg.roomCode, msg.token);
          break;
        case 'leave_room':
          roomManager.cancelQuickMatch(ws);
          roomManager.leaveRoom(ws, true);
          break;
        case 'join_quick_match':
          roomManager.joinQuickMatch(ws);
          break;
        case 'cancel_quick_match':
          roomManager.cancelQuickMatch(ws);
          break;
        case 'submit_loadout':
          roomManager.submitLoadout(ws, msg.loadout);
          break;
        case 'submit_shot':
          roomManager.submitShot(ws, msg.shot);
          break;
        case 'next_round_ready':
          roomManager.signalNextRound(ws, msg.round);
          break;
        case 'rematch_ready':
          roomManager.requestRematch(ws);
          break;
        default:
          break;
      }
    },

    pong(ws) {
      ws.data.lastPongAt = Date.now();
    },

    close(ws) {
      activeSockets.delete(ws);
      roomManager.cancelQuickMatch(ws);
      roomManager.leaveRoom(ws, false);
    }
  }
});

// Keep cellular & proxy connections alive and clean stale rooms
const heartbeatInterval = setInterval(() => {
  const now = Date.now();
  for (const ws of activeSockets) {
    if (now - ws.data.lastPongAt > 45_000) {
      try {
        ws.close(4000, 'Heartbeat timeout');
      } catch {
        // Ignore already closed
      }
      continue;
    }
    try {
      ws.ping();
    } catch {
      // Ignore closed socket
    }
  }
  roomManager.cleanupStaleRooms();
}, 15_000);

function shutdown() {
  clearInterval(heartbeatInterval);
  server.stop(true);
  process.exit(0);
}

process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);

console.log(`🤠 DUEL CEPAT 1v1 server running at http://${HOST}:${server.port}`);
