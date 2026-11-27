/**
 * WebSocket message helpers, payload validation, and sanitization.
 * Keeps network message parsing clean and safe from malformed client input.
 */

export const ALLOWED_LOADOUT_IDS = new Set([
  'helmet',
  'vest',
  'gauntlet',
  'kneepads',
  'heavyslug'
]);

export const ALLOWED_ZONES = new Set(['head', 'torso', 'arm', 'legs', 'miss']);

/** Safely serializes and sends a JSON message over a Bun WebSocket. */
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
