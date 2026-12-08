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
  createLanRoomFlow,
  createOnlineRoom,
  getSavedOnlineServerUrl,
  joinLanRoomTarget,
  joinOnlineRoom,
  prepareOnlineLobbyConnection,
  requestOnlineRematch,
  saveOnlineServerUrl,
  startQuickMatch,
  uploadOnlineLoadout
} from '../network/onlineManager.js';
import { isNativeCapacitor, startLanScan, stopLanScan } from '../network/lanBridge.js';
import { showScreen, showToast } from './dom.js';
import { setSlowMoBadge } from './hud.js';
import { renderLoadoutUI } from './loadoutUi.js';

export function returnToMainMenu() {
  clearRoundTimers();
  stopLanScan();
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
    camState.orbitAngle = Math.PI - 0.45;
    camState.orbitPitch = 0.22;
    const hintEl = document.getElementById('loadout-online-hint');
    hintEl.classList.add('hidden');
    hintEl.textContent = '';
    renderLoadoutUI(true);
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

  // Online lobby modal
  const onlineConfigRow = document.getElementById('online-server-config-row');
  const onlineUrlInput = document.getElementById('input-online-server-url');
  if (onlineConfigRow && isNativeCapacitor()) {
    onlineConfigRow.classList.remove('hidden');
    if (onlineUrlInput) onlineUrlInput.value = getSavedOnlineServerUrl();
  }

  document.getElementById('btn-save-online-url')?.addEventListener('click', () => {
    sfx.unlock();
    if (saveOnlineServerUrl(onlineUrlInput?.value || '')) {
      showToast('URL Server Online disimpan!');
    }
  });

  document.getElementById('btn-open-online').addEventListener('click', () => {
    sfx.unlock();
    prepareOnlineLobbyConnection();
    document.getElementById('online-entry-panel').classList.remove('hidden');
    document.getElementById('online-waiting-panel').classList.add('hidden');
    document.getElementById('online-quickmatch-panel').classList.add('hidden');
    showScreen('screen-online');
  });
  document.getElementById('btn-close-online').addEventListener('click', () => {
    cleanupOnlineListener();
    showScreen('screen-menu');
  });

  // LAN lobby modal (Wi-Fi / Hotspot)
  function renderDiscoveredLanRooms(rooms) {
    const listEl = document.getElementById('lan-discovered-list');
    if (!listEl) return;
    if (!rooms.length) {
      listEl.innerHTML = '<p class="text-xs text-amber-100/70">Belum ada room LAN terdeteksi. Pastikan di Wi-Fi / Hotspot yang sama.</p>';
      return;
    }

    listEl.innerHTML = '';
    rooms.forEach((room) => {
      const row = document.createElement('div');
      row.className = 'flex items-center justify-between gap-2 p-2.5 rounded-xl bg-stone-900/90 border border-amber-500/35';

      const info = document.createElement('div');
      info.className = 'min-w-0 text-left';
      const title = document.createElement('div');
      title.className = 'text-xs font-extrabold text-amber-200 truncate';
      title.textContent = `🤠 Room ${room.roomCode} • ${room.hostName}`;
      const sub = document.createElement('div');
      sub.className = 'text-[10px] text-amber-300/75 truncate';
      sub.textContent = `${room.ip}:${room.port}`;
      info.append(title, sub);

      const joinBtn = document.createElement('button');
      joinBtn.type = 'button';
      joinBtn.className = 'btn-western shrink-0 px-3.5 py-2 rounded-xl text-xs';
      joinBtn.textContent = 'GABUNG';
      joinBtn.addEventListener('click', () => {
        sfx.unlock();
        sfx.playTick(620);
        joinLanRoomTarget(room.ip, room.roomCode, room.port);
      });

      row.append(info, joinBtn);
      listEl.appendChild(row);
    });
  }

  document.getElementById('btn-open-lan').addEventListener('click', async () => {
    sfx.unlock();
    document.getElementById('lan-entry-panel').classList.remove('hidden');
    document.getElementById('lan-waiting-panel').classList.add('hidden');
    showScreen('screen-lan');

    const scanHint = document.getElementById('lan-scan-hint');
    if (isNativeCapacitor()) {
      if (scanHint) scanHint.textContent = 'Memindai otomatis...';
      await startLanScan(renderDiscoveredLanRooms);
    } else {
      if (scanHint) scanHint.textContent = 'Mode Browser';
      const listEl = document.getElementById('lan-discovered-list');
      if (listEl) {
        listEl.innerHTML = '<p class="text-xs text-amber-100/75">Di browser, tekan <b>Buat Room LAN</b> dari laptop/server untuk tampilkan QR, atau isi IP Host di bawah.</p>';
      }
    }
  });

  document.getElementById('btn-close-lan').addEventListener('click', async () => {
    await stopLanScan();
    cleanupOnlineListener();
    showScreen('screen-menu');
  });

  document.getElementById('btn-lan-create').addEventListener('click', () => {
    sfx.unlock();
    sfx.playTick(620);
    createLanRoomFlow();
  });

  document.getElementById('btn-lan-join-manual').addEventListener('click', () => {
    sfx.unlock();
    const ip = document.getElementById('input-lan-ip').value;
    const code = document.getElementById('input-lan-code').value;
    joinLanRoomTarget(ip, code);
  });

  document.getElementById('btn-lan-leave').addEventListener('click', async () => {
    cleanupOnlineListener();
    document.getElementById('lan-entry-panel').classList.remove('hidden');
    document.getElementById('lan-waiting-panel').classList.add('hidden');
    if (isNativeCapacitor()) {
      await startLanScan(renderDiscoveredLanRooms);
    }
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
      enterBotLoadout();
    } else {
      await requestOnlineRematch();
    }
  });
}
