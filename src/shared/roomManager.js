/**
 * In-memory 1v1 Room Manager.
 * Handles room creation/joining, reconnect grace period (for Wi-Fi <-> Cellular handoffs),
 * synchronized round starts, shot collection, rematch flow, and stale-room cleanup.
 */
import { sendJson, sanitizeLoadout, sanitizeShotAction } from './protocol.js';

const ROOM_CODE_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ';
const MAX_ROOMS = 500;
const RECONNECT_GRACE_MS = 20_000;
const STALE_ROOM_MS = 5 * 60_000;
const COUNTDOWN_DURATION_MS = 2800;
const COUNTDOWN_LEAD_MS = 240;
const ROUND_SHOT_GRACE_MS = 4500;
const SIMULTANEOUS_WINDOW_MS = 190;
const SIMULTANEOUS_NET_ALLOWANCE_MS = 230;
const GAUNTLET_BONUS_MS = 25;
const MAX_TREMBLE_PENALTY_MS = 120;
const DRAW_TIMEOUT_MS = 2600;

export class RoomManager {
  constructor() {
    this.rooms = new Map();
    this.quickMatchQueue = [];
  }

  getRoomCount() {
    return this.rooms.size;
  }

  _generateRoomCode() {
    for (let attempt = 0; attempt < 30; attempt++) {
      let code = '';
      for (let i = 0; i < 4; i++) {
        code += ROOM_CODE_CHARS[Math.floor(Math.random() * ROOM_CODE_CHARS.length)];
      }
      if (!this.rooms.has(code)) return code;
    }
    return null;
  }

  _generateToken() {
    if (typeof globalThis.crypto?.randomUUID === 'function') {
      return globalThis.crypto.randomUUID().replace(/-/g, '');
    }
    return `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 12)}`;
  }

  _randomRoundDelayMs() {
    return 420 + Math.floor(Math.random() * 1380);
  }

  _buildRoundTiming(roundDelayMs) {
    const serverTime = Date.now();
    const countdownStartAt = serverTime + COUNTDOWN_LEAD_MS;
    const drawAt = countdownStartAt + COUNTDOWN_DURATION_MS + roundDelayMs;
    return { serverTime, countdownStartAt, drawAt };
  }

  _getSeat(room, role) {
    return role === 'host' ? room.host : room.guest;
  }

  _getOpponentSeat(room, role) {
    return role === 'host' ? room.guest : room.host;
  }

  _touch(room) {
    room.updatedAt = Date.now();
  }

  _broadcast(room, type, payload = {}) {
    sendJson(room.host?.ws, type, payload);
    sendJson(room.guest?.ws, type, payload);
  }

  _clearRoundTimers(room) {
    if (room.roundSafetyTimer) {
      clearTimeout(room.roundSafetyTimer);
      room.roundSafetyTimer = null;
    }
    if (room.simultaneousTimer) {
      clearTimeout(room.simultaneousTimer);
      room.simultaneousTimer = null;
    }
  }

  _destroyRoom(roomCode) {
    const room = this.rooms.get(roomCode);
    if (!room) return;
    this._clearRoundTimers(room);
    if (room.host?.reconnectTimer) clearTimeout(room.host.reconnectTimer);
    if (room.guest?.reconnectTimer) clearTimeout(room.guest.reconnectTimer);
    this.rooms.delete(roomCode);
  }

  /** Creates a new waiting room and binds `ws` as the Host. */
  createRoom(ws, preferredCode = null) {
    if (this.rooms.size >= MAX_ROOMS) {
      this.cleanupStaleRooms();
      if (this.rooms.size >= MAX_ROOMS) {
        sendJson(ws, 'error', { message: 'Server penuh sementara. Coba lagi sebentar.' });
        return;
      }
    }

    // Leave any existing room attached to this socket
    this.leaveRoom(ws, true);

    const normalizedPref =
      typeof preferredCode === 'string' ? preferredCode.trim().toUpperCase().replace(/[^A-Z]/g, '') : '';
    const code =
      normalizedPref.length === 4 && !this.rooms.has(normalizedPref)
        ? normalizedPref
        : this._generateRoomCode();
    if (!code) {
      sendJson(ws, 'error', { message: 'Gagal membuat kode room. Coba lagi.' });
      return;
    }

    const token = this._generateToken();
    const room = {
      code,
      status: 'waiting', // 'waiting' | 'loadout' | 'playing'
      round: 1,
      roundDelayMs: 900,
      countdownStartAt: 0,
      drawAt: 0,
      roundResolved: false,
      lastRoundActions: null,
      updatedAt: Date.now(),
      roundSafetyTimer: null,
      simultaneousTimer: null,
      host: {
        ws,
        token,
        connected: true,
        reconnectTimer: null,
        loadout: [],
        ready: false,
        action: null,
        nextReady: false,
        rematchReady: false
      },
      guest: null
    };

    this.rooms.set(code, room);
    ws.data.roomCode = code;
    ws.data.role = 'host';
    ws.data.token = token;

    sendJson(ws, 'room_created', {
      roomCode: code,
      role: 'host',
      token,
      status: room.status
    });
  }

  /** Joins an existing waiting room as Guest. */
  joinRoom(ws, rawCode) {
    const code = typeof rawCode === 'string' ? rawCode.trim().toUpperCase() : '';
    if (code.length !== 4) {
      sendJson(ws, 'error', { message: 'Masukkan 4 huruf kode room!' });
      return;
    }

    const room = this.rooms.get(code);
    if (!room) {
      sendJson(ws, 'error', { message: `Room "${code}" tidak ditemukan!` });
      return;
    }

    if (room.guest) {
      sendJson(ws, 'error', { message: 'Room sudah penuh!' });
      return;
    }

    this.leaveRoom(ws, true);

    const token = this._generateToken();
    room.guest = {
      ws,
      token,
      connected: true,
      reconnectTimer: null,
      loadout: [],
      ready: false,
      action: null,
      nextReady: false,
      rematchReady: false
    };
    room.status = 'loadout';
    this._touch(room);

    ws.data.roomCode = code;
    ws.data.role = 'guest';
    ws.data.token = token;

    sendJson(ws, 'room_joined', {
      roomCode: code,
      role: 'guest',
      token,
      status: room.status
    });

    this._broadcast(room, 'enter_loadout', {
      roomCode: code,
      round: room.round
    });
  }

  /** Removes a socket from the Quick Match queue if present. */
  cancelQuickMatch(ws) {
    if (!ws) return;
    this.quickMatchQueue = this.quickMatchQueue.filter((queued) => queued !== ws && queued.readyState === 1);
  }

  /**
   * Matches two Quick Match players immediately into a 1v1 room,
   * or queues the player until another Quick Match player arrives.
   */
  joinQuickMatch(ws) {
    this.cancelQuickMatch(ws);
    this.leaveRoom(ws, true);

    const oppWs = this.quickMatchQueue.find((queued) => queued !== ws && queued.readyState === 1);
    if (!oppWs) {
      this.quickMatchQueue.push(ws);
      sendJson(ws, 'quick_match_queued', {});
      return;
    }

    this.quickMatchQueue = this.quickMatchQueue.filter((queued) => queued !== oppWs && queued.readyState === 1);

    const code = this._generateRoomCode();
    if (!code) {
      sendJson(ws, 'error', { message: 'Gagal membuat room Quick Match. Coba lagi.' });
      return;
    }

    const hostToken = this._generateToken();
    const guestToken = this._generateToken();
    const room = {
      code,
      status: 'loadout',
      round: 1,
      roundDelayMs: 900,
      countdownStartAt: 0,
      drawAt: 0,
      roundResolved: false,
      lastRoundActions: null,
      updatedAt: Date.now(),
      roundSafetyTimer: null,
      simultaneousTimer: null,
      host: {
        ws: oppWs,
        token: hostToken,
        connected: true,
        reconnectTimer: null,
        loadout: [],
        ready: false,
        action: null,
        nextReady: false,
        rematchReady: false
      },
      guest: {
        ws,
        token: guestToken,
        connected: true,
        reconnectTimer: null,
        loadout: [],
        ready: false,
        action: null,
        nextReady: false,
        rematchReady: false
      }
    };

    this.rooms.set(code, room);

    oppWs.data.roomCode = code;
    oppWs.data.role = 'host';
    oppWs.data.token = hostToken;

    ws.data.roomCode = code;
    ws.data.role = 'guest';
    ws.data.token = guestToken;

    sendJson(oppWs, 'room_created', {
      roomCode: code,
      role: 'host',
      token: hostToken,
      status: room.status,
      quickMatch: true
    });
    sendJson(ws, 'room_joined', {
      roomCode: code,
      role: 'guest',
      token: guestToken,
      status: room.status,
      quickMatch: true
    });

    this._broadcast(room, 'enter_loadout', {
      roomCode: code,
      round: room.round
    });
  }

  /**
   * Re-attaches a client after a brief Wi-Fi/Cellular drop using their session token.
   */
  rejoinRoom(ws, rawCode, token) {
    const code = typeof rawCode === 'string' ? rawCode.trim().toUpperCase() : '';
    const room = this.rooms.get(code);
    if (!room || !token) {
      sendJson(ws, 'rejoin_failed', { reason: 'Room sudah tidak aktif.' });
      return;
    }

    let role = null;
    if (room.host?.token === token) role = 'host';
    else if (room.guest?.token === token) role = 'guest';

    if (!role) {
      sendJson(ws, 'rejoin_failed', { reason: 'Sesi room tidak valid.' });
      return;
    }

    const seat = this._getSeat(room, role);
    if (seat.reconnectTimer) {
      clearTimeout(seat.reconnectTimer);
      seat.reconnectTimer = null;
    }

    seat.ws = ws;
    seat.connected = true;
    ws.data.roomCode = code;
    ws.data.role = role;
    ws.data.token = token;
    this._touch(room);

    const opp = this._getOpponentSeat(room, role);
    const lastRoundActions =
      room.lastRoundActions && room.lastRoundActions.round === room.round
        ? {
            round: room.round,
            myAction: role === 'host' ? room.lastRoundActions.hostAction : room.lastRoundActions.guestAction,
            oppAction: role === 'host' ? room.lastRoundActions.guestAction : room.lastRoundActions.hostAction
          }
        : null;

    sendJson(ws, 'rejoin_ok', {
      roomCode: code,
      role,
      status: room.status,
      round: room.round,
      roundDelayMs: room.roundDelayMs,
      serverTime: Date.now(),
      countdownStartAt: room.countdownStartAt,
      drawAt: room.drawAt,
      myLoadout: seat.loadout,
      oppLoadout: opp?.loadout || [],
      myReady: seat.ready,
      oppReady: opp?.ready || false,
      myNextReady: seat.nextReady,
      lastRoundActions
    });

    if (opp?.ws) {
      sendJson(opp.ws, 'opponent_reconnected', { roomCode: code });
    }
  }

  /** Receives a player's 2-item loadout selection; starts match once both are ready. */
  submitLoadout(ws, rawLoadout) {
    const room = this.rooms.get(ws.data.roomCode);
    if (!room || room.status !== 'loadout') return;

    const loadout = sanitizeLoadout(rawLoadout);
    if (!loadout) {
      sendJson(ws, 'error', { message: 'Loadout harus berisi 2 item yang valid.' });
      return;
    }

    const seat = this._getSeat(room, ws.data.role);
    if (!seat) return;

    seat.loadout = loadout;
    seat.ready = true;
    this._touch(room);

    if (room.host?.ready && room.guest?.ready) {
      room.status = 'playing';
      room.round = 1;
      room.roundDelayMs = this._randomRoundDelayMs();
      const timing = this._buildRoundTiming(room.roundDelayMs);
      room.countdownStartAt = timing.countdownStartAt;
      room.drawAt = timing.drawAt;
      room.roundResolved = false;
      room.lastRoundActions = null;
      room.host.action = null;
      room.guest.action = null;
      room.host.nextReady = false;
      room.guest.nextReady = false;
      room.host.rematchReady = false;
      room.guest.rematchReady = false;

      sendJson(room.host.ws, 'match_start', {
        round: room.round,
        roundDelayMs: room.roundDelayMs,
        ...timing,
        myLoadout: room.host.loadout,
        oppLoadout: room.guest.loadout
      });
      sendJson(room.guest.ws, 'match_start', {
        round: room.round,
        roundDelayMs: room.roundDelayMs,
        ...timing,
        myLoadout: room.guest.loadout,
        oppLoadout: room.host.loadout
      });

      this._armRoundSafetyTimer(room, room.round, timing.drawAt);
    }
  }

  /** Receives a shot for the current round; resolves immediately when both arrive or once the simultaneous window expires. */
  submitShot(ws, rawShot) {
    const room = this.rooms.get(ws.data.roomCode);
    if (!room || room.status !== 'playing' || room.roundResolved) return;

    const seat = this._getSeat(room, ws.data.role);
    if (!seat || seat.action) return;

    const cleanShot = sanitizeShotAction(rawShot, room.round);
    if (!cleanShot) return;

    seat.action = cleanShot;
    this._touch(room);

    if (room.host?.action && room.guest?.action) {
      this._emitRoundActions(room);
      return;
    }

    // If this was a valid shot, the opponent can only fire if they act within the simultaneous window.
    if (!cleanShot.falseStart) {
      this._armSimultaneousWindowTimer(room, ws.data.role, cleanShot);
    }
  }

  /** Marks player ready for next round; starts next round once both are ready. */
  signalNextRound(ws, rawRound) {
    const room = this.rooms.get(ws.data.roomCode);
    if (!room || room.status !== 'playing') return;
    if (Number(rawRound) !== room.round) return;

    const seat = this._getSeat(room, ws.data.role);
    if (!seat) return;

    seat.nextReady = true;
    this._touch(room);

    if (room.host?.nextReady && room.guest?.nextReady) {
      room.round += 1;
      room.roundDelayMs = this._randomRoundDelayMs();
      const timing = this._buildRoundTiming(room.roundDelayMs);
      room.countdownStartAt = timing.countdownStartAt;
      room.drawAt = timing.drawAt;
      room.roundResolved = false;
      room.lastRoundActions = null;
      room.host.action = null;
      room.guest.action = null;
      room.host.nextReady = false;
      room.guest.nextReady = false;

      this._broadcast(room, 'round_start', {
        round: room.round,
        roundDelayMs: room.roundDelayMs,
        ...timing
      });

      this._armRoundSafetyTimer(room, room.round, timing.drawAt);
    }
  }

  /** Requests a rematch after Game Over; returns both to loadout when both agree. */
  requestRematch(ws) {
    const room = this.rooms.get(ws.data.roomCode);
    if (!room) return;

    const seat = this._getSeat(room, ws.data.role);
    if (!seat) return;

    seat.rematchReady = true;
    this._touch(room);

    const opp = this._getOpponentSeat(room, ws.data.role);
    if (opp?.ws && !opp.rematchReady) {
      sendJson(opp.ws, 'opponent_wants_rematch', {});
    }

    if (room.host?.rematchReady && room.guest?.rematchReady) {
      this._clearRoundTimers(room);
      room.status = 'loadout';
      room.round = 1;
      room.countdownStartAt = 0;
      room.drawAt = 0;
      room.roundResolved = false;
      room.lastRoundActions = null;
      [room.host, room.guest].forEach((p) => {
        p.loadout = [];
        p.ready = false;
        p.action = null;
        p.nextReady = false;
        p.rematchReady = false;
      });
      this._broadcast(room, 'enter_loadout', { roomCode: room.code, round: 1 });
    }
  }

  /** Emits both players' actions simultaneously in the same server tick. */
  _emitRoundActions(room) {
    if (room.roundResolved) return;
    room.roundResolved = true;
    this._clearRoundTimers(room);
    const hostAction = room.host.action;
    const guestAction = room.guest.action;
    room.lastRoundActions = {
      round: room.round,
      hostAction,
      guestAction
    };

    sendJson(room.host.ws, 'round_actions', {
      round: room.round,
      myAction: hostAction,
      oppAction: guestAction
    });
    sendJson(room.guest.ws, 'round_actions', {
      round: room.round,
      myAction: guestAction,
      oppAction: hostAction
    });
  }

  /**
   * Resolves the round as soon as the opponent misses the simultaneous draw window,
   * so the faster shooter never has to wait 2.6s for a slow opponent.
   */
  _armSimultaneousWindowTimer(room, shooterRole, firstShot) {
    if (room.simultaneousTimer || room.roundResolved) return;

    const expectedRound = room.round;
    const shooterSeat = this._getSeat(room, shooterRole);
    const oppSeat = this._getOpponentSeat(room, shooterRole);
    if (!shooterSeat || !oppSeat) return;

    const shooterHasGauntlet = shooterSeat.loadout.includes('gauntlet');
    const oppHasGauntlet = oppSeat.loadout.includes('gauntlet');
    const canShooterHaveTremble = expectedRound > 1 && !shooterHasGauntlet;

    const shooterMaxEffMs = Math.max(
      40,
      firstShot.reactionMs - (shooterHasGauntlet ? GAUNTLET_BONUS_MS : 0) + (canShooterHaveTremble ? MAX_TREMBLE_PENALTY_MS : 0)
    );
    const oppCutoffReactionMs = Math.min(
      2950,
      shooterMaxEffMs + SIMULTANEOUS_WINDOW_MS + (oppHasGauntlet ? GAUNTLET_BONUS_MS : 0) + 20
    );

    const deadlineAt = Math.min(
      room.drawAt + DRAW_TIMEOUT_MS + SIMULTANEOUS_NET_ALLOWANCE_MS,
      room.drawAt + oppCutoffReactionMs + SIMULTANEOUS_NET_ALLOWANCE_MS
    );
    const waitMs = Math.max(0, deadlineAt - Date.now());

    room.simultaneousTimer = setTimeout(() => {
      room.simultaneousTimer = null;
      if (room.status !== 'playing' || room.roundResolved || room.round !== expectedRound) return;
      if (!oppSeat || oppSeat.action) return;

      oppSeat.action = {
        round: expectedRound,
        reactionMs: oppCutoffReactionMs,
        preferredZone: 'miss',
        aimLocalTarget: [1.8, 1.2, 0],
        falseStart: false,
        tooSlowCutoff: true
      };
      this._emitRoundActions(room);
    }, waitMs);
  }

  /**
   * Safety net if one player drops or stalls after `draw_active` without sending a shot.
   */
  _armRoundSafetyTimer(room, expectedRound, drawAt) {
    this._clearRoundTimers(room);
    const totalWait = Math.max(500, drawAt - Date.now()) + ROUND_SHOT_GRACE_MS;
    room.roundSafetyTimer = setTimeout(() => {
      if (room.status !== 'playing' || room.roundResolved || room.round !== expectedRound) return;
      if (!room.host || !room.guest) return;

      const defaultMiss = {
        round: expectedRound,
        reactionMs: DRAW_TIMEOUT_MS,
        preferredZone: 'miss',
        aimLocalTarget: [1.8, 1.2, 0],
        falseStart: false,
        tooSlowCutoff: true
      };

      if (!room.host.action) room.host.action = { ...defaultMiss };
      if (!room.guest.action) room.guest.action = { ...defaultMiss };
      this._emitRoundActions(room);
    }, totalWait);
  }

  /** Handles explicit room exit or socket disconnect. */
  leaveRoom(ws, explicit = false) {
    const code = ws?.data?.roomCode;
    const role = ws?.data?.role;
    if (!code || !role) return;

    const room = this.rooms.get(code);
    ws.data.roomCode = null;
    ws.data.role = null;
    ws.data.token = null;

    if (!room) return;
    const seat = this._getSeat(room, role);
    const opp = this._getOpponentSeat(room, role);

    if (explicit || room.status === 'waiting') {
      if (opp?.ws) {
        sendJson(opp.ws, 'opponent_left', { reason: 'Lawan keluar dari room.' });
      }
      this._destroyRoom(code);
      return;
    }

    // Unexpected drop (e.g., Wi-Fi <-> 4G switch): hold slot during grace window
    if (seat) {
      seat.connected = false;
      seat.ws = null;
      if (opp?.ws) {
        sendJson(opp.ws, 'opponent_reconnecting', { graceSeconds: Math.round(RECONNECT_GRACE_MS / 1000) });
      }
      seat.reconnectTimer = setTimeout(() => {
        if (!seat.connected && this.rooms.has(code)) {
          if (opp?.ws) {
            sendJson(opp.ws, 'opponent_left', { reason: 'Koneksi lawan terputus.' });
          }
          this._destroyRoom(code);
        }
      }, RECONNECT_GRACE_MS);
    }
  }

  /** Periodically removes abandoned rooms to keep RAM tiny on Oracle Free Tier. */
  cleanupStaleRooms() {
    const now = Date.now();
    for (const [code, room] of this.rooms.entries()) {
      if (now - room.updatedAt > STALE_ROOM_MS) {
        this._destroyRoom(code);
      }
    }
  }
}
