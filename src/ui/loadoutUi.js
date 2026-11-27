/**
 * Loadout selection UI and live 3D cowboy armor preview.
 */
import { ITEMS_CATALOG, MAX_LOADOUT_ITEMS } from '../config/constants.js';
import { game, createCombatantState } from '../state/gameState.js';
import { sfx } from '../audio/soundEngine.js';
import { world } from '../scene/worldContext.js';
import { applyCharacterVisualLoadout, setCowboyAnimState } from '../scene/cowboyModel.js';

export function toggleLoadoutItem(id) {
  const idx = game.selectedLoadout.indexOf(id);
  if (idx >= 0) {
    game.selectedLoadout.splice(idx, 1);
  } else {
    if (game.selectedLoadout.length >= MAX_LOADOUT_ITEMS) {
      game.selectedLoadout.shift();
    }
    game.selectedLoadout.push(id);
  }
  renderLoadoutUI();
}

export function renderLoadoutUI() {
  const grid = document.getElementById('loadout-grid');
  grid.innerHTML = '';

  ITEMS_CATALOG.forEach((item) => {
    const selected = game.selectedLoadout.includes(item.id);
    const btn = document.createElement('button');
    btn.className = `text-left p-2.5 sm:p-3 rounded-2xl border-2 transition flex items-start gap-2.5 ${
      selected
        ? 'bg-amber-500/25 border-amber-300 shadow-[0_0_16px_rgba(245,158,11,0.35)]'
        : 'bg-stone-900/80 border-amber-500/25 hover:border-amber-400/60'
    }`;
    btn.innerHTML = `
      <div class="text-2xl sm:text-3xl leading-none mt-0.5">${item.icon}</div>
      <div class="flex-1 min-w-0">
        <div class="flex items-center justify-between gap-1">
          <span class="font-extrabold text-xs sm:text-sm text-amber-100 truncate">${item.name}</span>
          <span class="text-[10px] px-1.5 py-0.5 rounded-md font-bold ${
            item.visible ? 'bg-amber-500/20 text-amber-300' : 'bg-red-500/25 text-red-300'
          }">
            ${item.slot}
          </span>
        </div>
        <p class="text-[11px] text-amber-100/75 leading-snug mt-1">${item.desc}</p>
      </div>
    `;
    btn.addEventListener('click', () => {
      sfx.unlock();
      sfx.playTick(selected ? 340 : 580);
      toggleLoadoutItem(item.id);
    });
    grid.appendChild(btn);
  });

  const count = game.selectedLoadout.length;
  document.getElementById('loadout-counter').textContent = `${count} / ${MAX_LOADOUT_ITEMS}`;
  document.getElementById('btn-confirm-loadout').disabled = count !== MAX_LOADOUT_ITEMS;

  // Live 3D armor preview on the player cowboy
  const previewState = createCombatantState(game.selectedLoadout);
  applyCharacterVisualLoadout(world.playerChar, previewState);
  setCowboyAnimState(world.playerChar, 'READY_HOLSTER');
}
