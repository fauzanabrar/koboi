/**
 * Loadout selection UI and live 3D cowboy armor preview.
 * Displays all 5 full item names cleanly without truncation on mobile & desktop,
 * updates the 0/2 counter, and previews equipped gear directly on the 3D cowboy.
 */
import { ITEMS_CATALOG, MAX_LOADOUT_ITEMS } from '../config/constants.js';
import { game, createCombatantState } from '../state/gameState.js';
import { sfx } from '../audio/soundEngine.js';
import { world } from '../scene/worldContext.js';
import { applyCharacterVisualLoadout, setCowboyAnimState } from '../scene/cowboyModel.js';
import { camState } from '../scene/cameraController.js';

let lastInspectedItemId = null;

function focusCameraOnArmorPart(itemId) {
  if (camState.dragging) return;
  if (itemId === 'gauntlet') {
    // Angle toward the cowboy's front-right shooting arm so the gauntlet is prominent
    camState.orbitAngle = Math.PI - 0.65;
  } else if (itemId === 'helmet' || itemId === 'vest' || itemId === 'kneepads') {
    camState.orbitAngle = Math.PI - 0.35;
  }
}

export function toggleLoadoutItem(id) {
  lastInspectedItemId = id;
  const idx = game.selectedLoadout.indexOf(id);
  if (idx >= 0) {
    game.selectedLoadout.splice(idx, 1);
  } else {
    if (game.selectedLoadout.length >= MAX_LOADOUT_ITEMS) {
      game.selectedLoadout.shift();
    }
    game.selectedLoadout.push(id);
    focusCameraOnArmorPart(id);
  }
  renderLoadoutUI();
}

function renderActiveItemBanner() {
  const infoEl = document.getElementById('loadout-active-info');
  if (!infoEl) return;

  const targetId =
    lastInspectedItemId || game.selectedLoadout[game.selectedLoadout.length - 1] || null;
  const item = ITEMS_CATALOG.find((it) => it.id === targetId);

  if (!item) {
    infoEl.innerHTML = 'Ketuk <b>2 item</b> di atas untuk pasang ke koboi 3D.';
    return;
  }

  infoEl.innerHTML = `
    <div class="font-extrabold text-amber-300 mb-0.5">${item.icon} ${item.name}</div>
    <p class="text-[11px] text-amber-100/85 leading-snug">${item.desc}</p>
  `;
}

export function renderLoadoutUI(resetInspect = false) {
  if (resetInspect) {
    lastInspectedItemId = null;
  }

  const grid = document.getElementById('loadout-grid');
  grid.innerHTML = '';

  ITEMS_CATALOG.forEach((item, index) => {
    const selected = game.selectedLoadout.includes(item.id);
    const btn = document.createElement('button');
    btn.type = 'button';

    // Span the 5th item cleanly across both columns
    const spanClass = index === ITEMS_CATALOG.length - 1 ? 'col-span-2' : '';

    btn.className = `${spanClass} px-2.5 py-2 sm:px-3 sm:py-2.5 rounded-2xl border-2 transition flex items-center gap-2 text-left ${
      selected
        ? 'bg-amber-500/25 border-amber-300 shadow-[0_0_16px_rgba(245,158,11,0.35)]'
        : 'bg-stone-900/80 border-amber-500/25 hover:border-amber-400/60'
    }`;

    btn.innerHTML = `
      <span class="text-xl sm:text-2xl leading-none shrink-0">${item.icon}</span>
      <span class="font-extrabold text-[11px] sm:text-xs text-amber-100 leading-tight">${item.name}</span>
    `;

    btn.addEventListener('click', () => {
      sfx.unlock();
      sfx.playTick(selected ? 340 : 580);
      toggleLoadoutItem(item.id);
    });
    grid.appendChild(btn);
  });

  renderActiveItemBanner();

  const count = game.selectedLoadout.length;
  document.getElementById('loadout-counter').textContent = `${count} / ${MAX_LOADOUT_ITEMS}`;
  document.getElementById('btn-confirm-loadout').disabled = count !== MAX_LOADOUT_ITEMS;

  // Live 3D armor preview on the player cowboy (show heavy ammo preview only in loadout)
  const previewState = createCombatantState(game.selectedLoadout);
  applyCharacterVisualLoadout(world.playerChar, previewState, true);
  setCowboyAnimState(world.playerChar, 'READY_HOLSTER');
}
