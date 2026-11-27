/**
 * Connects all menu, lobby, loadout, HUD, and game-over UI buttons to game actions.
 */
import { MAX_LOADOUT_ITEMS } from '../config/constants.js';
import { game, clearRoundTimers, createCombatantState } from '../state/gameState.js';
import { sfx } from '../audio/soundEngine.js';
import { world } from '../scene/worldContext.js';
import { applyCharacterVisualLoadout, setCowboyAnimState } from '../scene/cowboyModel.js';
import { camState } from '../scene/cameraController.js';
import { clearTransientVfx } from '../scene/vfx.js';
import { pickBotLoadout } from '../game/botAi.js';
import { startMatch } from '../game/roundManager.js';
import { hideCrosshair } from '../input/aimController.js';
import {
  cancelQuickMatch,
  cleanupOnlineListener,
  createOnlineRoom,
  joinOnlineRoom,
  requestOnlineRematch,
  startQuickMatch,
  uploadOnlineLoadout
} from '../network/onlineManager.js';
import { showScreen, showToast } from './dom.js';
import { setSlowMoBadge } from './hud.js';
import { renderLoadoutUI } from './loadoutUi.js';

export function returnToMainMenu() {
  clearRoundTimers();
  cleanupOnlineListener();
  clearTransientVfx();
  game.slowMo = null;
  game.hitstopTimer = 0;

  setSlowMoBadge(false);
  document.body.classList.remove('slowmo-active');
  document.getElementById('dizzy-overlay').classList.remove('active');
  hideCrosshair();

  if (world.playerChar) {
    applyCharacterVisualLoadout(world.playerChar, createCombatantState([]));
    setCowboyAnimState(world.playerChar, 'READY_HOLSTER');
  }
  if (world.enemyChar) {
    applyCharacterVisualLoadout(world.enemyChar, createCombatantState([]));
    setCowboyAnimState(world.enemyChar, 'READY_HOLSTER');
  }

  game.phase = 'menu';
  camState.mode = 'orbit';
  showScreen('screen-menu');
}

function copyRoomCodeToClipboard() {
  const code = document.getElementById('display-room-code').textContent.trim();
  if (navigator.clipboard?.writeText) {
    navigator.clipboard.writeText(code).then(
      () => showToast(`Kode Room "${code}" disalin!`),
      () => showToast(`Kode Room: ${code}`)
    );
    return;
  }

  const ta = document.createElement('textarea');
  ta.value = code;
  document.body.appendChild(ta);
  ta.select();
  try {
    document.execCommand('copy');
    showToast(`Kode Room "${code}" disalin!`);
  } catch {
    showToast(`Kode Room: ${code}`);
  }
  document.body.removeChild(ta);
}

export function bindUIEvents() {
  // Mute toggles (menu + HUD)
  document.querySelectorAll('.btn-mute-toggle').forEach((btn) => {
    btn.addEventListener('click', () => {
      sfx.unlock();
      sfx.toggleMute();
    });
  });

  // Bot difficulty selector
  document.querySelectorAll('.diff-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      sfx.unlock();
      sfx.playTick(500);
      game.difficulty = btn.dataset.diff;
      document.querySelectorAll('.diff-btn').forEach((b) => {
        const active = b.dataset.diff === game.difficulty;
        b.className = `diff-btn py-2.5 px-2 rounded-xl text-xs sm:text-sm font-bold border-2 transition ${
          active ? 'border-amber-400 bg-amber-500/25 text-amber-200' : 'border-amber-500/40 bg-stone-900/80 text-amber-100'
        }`;
      });
    });
  });

  function enterBotLoadout() {
    cleanupOnlineListener();
    game.mode = 'bot';
    game.phase = 'loadout';
    game.selectedLoadout = [];
    camState.mode = 'loadout';
    camState.orbitAngle = 0.5;
    document.getElementById('loadout-online-hint').textContent =
      'Tips: Lawan bisa melihat armormu saat hitungan 3-2-1!';
    renderLoadoutUI();
    showScreen('screen-loadout');
  }

  // Solo mode entry -> loadout screen
  document.getElementById('btn-play-bot').addEventListener('click', () => {
    sfx.unlock();
    sfx.playTick(620);
    enterBotLoadout();
  });

  // Quick Match (Menu & Online Lobby): pairs online players or falls back to Bot after 10s
  const triggerQuickMatch = () => {
    sfx.unlock();
    sfx.playTick(620);
    startQuickMatch(enterBotLoadout);
  };
  document.getElementById('btn-quick-match').addEventListener('click', triggerQuickMatch);
  document.getElementById('btn-quick-match-lobby').addEventListener('click', triggerQuickMatch);
  document.getElementById('btn-cancel-quickmatch').addEventListener('click', () => {
    sfx.playTick(320);
    cancelQuickMatch();
    document.getElementById('online-quickmatch-panel').classList.add('hidden');
    document.getElementById('online-entry-panel').classList.remove('hidden');
  });

  document.getElementById('btn-back-menu').addEventListener('click', () => {
    sfx.playTick(320);
    returnToMainMenu();
  });

  document.getElementById('btn-confirm-loadout').addEventListener('click', () => {
    if (game.selectedLoadout.length !== MAX_LOADOUT_ITEMS) return;
    sfx.unlock();
    sfx.playDrawBell();
    if (game.mode === 'bot') {
      startMatch(game.selectedLoadout, pickBotLoadout());
    } else {
      uploadOnlineLoadout();
    }
  });

  // Guide modal
  document.getElementById('btn-open-guide').addEventListener('click', () => {
    sfx.unlock();
    showScreen('screen-guide');
  });
  const closeGuide = () => showScreen('screen-menu');
  document.getElementById('btn-close-guide').addEventListener('click', closeGuide);
  document.getElementById('btn-guide-ok').addEventListener('click', closeGuide);

  // Online lobby modal
  document.getElementById('btn-open-online').addEventListener('click', () => {
    sfx.unlock();
    document.getElementById('online-entry-panel').classList.remove('hidden');
    document.getElementById('online-waiting-panel').classList.add('hidden');
    document.getElementById('online-quickmatch-panel').classList.add('hidden');
    showScreen('screen-online');
  });
  document.getElementById('btn-close-online').addEventListener('click', () => {
    cleanupOnlineListener();
    showScreen('screen-menu');
  });
  document.getElementById('btn-create-room').addEventListener('click', () => {
    sfx.unlock();
    createOnlineRoom();
  });
  document.getElementById('btn-join-room').addEventListener('click', () => {
    sfx.unlock();
    joinOnlineRoom(document.getElementById('input-room-code').value);
  });
  document.getElementById('btn-leave-room').addEventListener('click', () => {
    cleanupOnlineListener();
    document.getElementById('online-entry-panel').classList.remove('hidden');
    document.getElementById('online-waiting-panel').classList.add('hidden');
  });
  document.getElementById('btn-copy-code').addEventListener('click', copyRoomCodeToClipboard);

  // In-game & Game-over controls
  document.getElementById('btn-quit-match').addEventListener('click', returnToMainMenu);
  document.getElementById('btn-gameover-menu').addEventListener('click', returnToMainMenu);

  document.getElementById('btn-rematch').addEventListener('click', async () => {
    sfx.unlock();
    sfx.playTick(580);
    if (game.mode === 'bot') {
      game.phase = 'loadout';
      game.selectedLoadout = [];
      camState.mode = 'loadout';
      renderLoadoutUI();
      showScreen('screen-loadout');
    } else {
      await requestOnlineRematch();
    }
  });
}
