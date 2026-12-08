/**
 * Central mutable game state, combatant factory, and round timer helpers.
 */
import { ENEMY_Z } from '../config/constants.js';

export const game = {
  mode: 'bot',        // 'bot' | 'online'
  difficulty: 'koboi',
  phase: 'menu',      // 'menu' | 'loadout' | 'countdown' | 'wait_signal' | 'draw_active' | 'resolving' | 'slowmo' | 'round_end' | 'gameover'
  round: 1,
  selectedLoadout: [],
  player: null,
  enemy: null,
  stats: { bestMs: Infinity, clashes: 0 },

  timers: [],
  roundTimeline: null,
  drawSignalTime: 0,
  hasFiredThisRound: false,
  holdingHolster: false,
  activePointerId: null,
  isTouchPointer: false,
  aimScreenX: 0,
  aimScreenY: 0,
  currentHoverPart: 'miss',
  currentAimPoint: new THREE.Vector3(0, 1.4, ENEMY_Z),

  slowMo: null,
  hitstopTimer: 0
};

/** Creates a fresh combatant state object at 100 HP with armor charges from loadout. */
export function createCombatantState(loadout) {
  return {
    hp: 100,
    loadout: [...loadout],
    armor: {
      helmet: loadout.includes('helmet') ? 1 : 0,
      vest: loadout.includes('vest') ? 2 : 0
    },
    debuffs: {
      dizzy: false,
      tremble: false,
      limp: false
    }
  };
}

/** Cancels all pending round timeouts (used on quit, round end, or restart). */
export function clearRoundTimers() {
  game.timers.forEach((id) => clearTimeout(id));
  game.timers = [];
  game.roundTimeline = null;
}

/** Registers a timeout tracked in `game.timers` so it can be cancelled cleanly. */
export function schedule(fn, ms) {
  const id = setTimeout(fn, ms);
  game.timers.push(id);
  return id;
}
