/**
 * WebSocket message helpers, payload validation, sanitization, and shared router.
 * Used identically by both the Bun online server and the Android LAN host.
 */

export const ALLOWED_LOADOUT_IDS = new Set([
  'helmet',
  'vest',
  'gauntlet',
  'kneepads',
  'heavyslug'
]);

export const ALLOWED_ZONES = new Set(['head', 'torso', 'arm', 'legs', 'miss']);

/** Safely serializes and sends a JSON message over any WebSocket-compatible socket. */
export function sendJson(ws, type, payload = {}) {
  if (!ws || ws.readyState !== 1) return false;
  try {
    ws.send(JSON.stringify({ type, ...payload }));
    return true;
  } catch {
    return false;
  }
}

/** Parses incoming WebSocket text safely; returns null on invalid JSON. */
export function parseClientMessage(raw) {
  if (typeof raw !== 'string') return null;
  if (raw.length > 4096) return null;
  try {
    const data = JSON.parse(raw);
    if (!data || typeof data.type !== 'string') return null;
    return data;
  } catch {
    return null;
  }
}

/** Validates a 2-item loadout array against the known item catalog. */
export function sanitizeLoadout(loadout) {
  if (!Array.isArray(loadout) || loadout.length !== 2) return null;
  const unique = [];
  for (const id of loadout) {
    if (typeof id !== 'string' || !ALLOWED_LOADOUT_IDS.has(id) || unique.includes(id)) {
      return null;
    }
    unique.push(id);
  }
  return unique;
}

/** Validates and clamps a player's shot payload for a round. */
export function sanitizeShotAction(rawShot, expectedRound) {
  if (!rawShot || typeof rawShot !== 'object') return null;
  const round = Number(rawShot.round);
  if (!Number.isInteger(round) || round !== expectedRound) return null;

  const falseStart = Boolean(rawShot.falseStart);
  let reactionMs = Number(rawShot.reactionMs);
  if (!Number.isFinite(reactionMs)) reactionMs = 2600;
  reactionMs = falseStart ? 9999 : Math.max(40, Math.min(3000, Math.round(reactionMs)));

  const preferredZone = ALLOWED_ZONES.has(rawShot.preferredZone) ? rawShot.preferredZone : 'miss';

  const coords = Array.isArray(rawShot.aimLocalTarget) && rawShot.aimLocalTarget.length === 3
    ? rawShot.aimLocalTarget.map((v) => {
        const n = Number(v);
        if (!Number.isFinite(n)) return 0;
        return Number(Math.max(-15, Math.min(15, n)).toFixed(3));
      })
    : [0, 1.2, 0];

  return {
    round,
    reactionMs,
    preferredZone,
    aimLocalTarget: coords,
    falseStart
  };
}

/** Routes a parsed client message to the matching RoomManager handler. */
export function dispatchRoomMessage(roomManager, ws, msg) {
  if (!msg) return;
  switch (msg.type) {
    case 'ping':
      sendJson(ws, 'pong', { t: msg.t, serverTime: Date.now() });
      break;
    case 'create_room':
      roomManager.createRoom(ws, msg.roomCode);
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
}
