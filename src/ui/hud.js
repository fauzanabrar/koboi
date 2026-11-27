/**
 * Updates the in-game duel HUD: HP bars, round number, armor/debuff badges,
 * dizzy vignette overlay, and the top slow-motion sequence pill.
 */
import { game } from '../state/gameState.js';

function buildCombatantBadgesHtml(st, hideSecret) {
  let html = '';
  if (st.armor.helmet > 0) html += `<span class="px-1.5 py-0.5 rounded bg-slate-700/90 text-[10px] font-bold text-slate-100">🪖x${st.armor.helmet}</span>`;
  if (st.armor.vest > 0) html += `<span class="px-1.5 py-0.5 rounded bg-slate-700/90 text-[10px] font-bold text-slate-100">🦺x${st.armor.vest}</span>`;
  if (st.loadout.includes('gauntlet')) html += `<span class="px-1.5 py-0.5 rounded bg-amber-800/90 text-[10px] font-bold text-amber-200">🥊-25ms</span>`;
  if (st.loadout.includes('kneepads')) html += `<span class="px-1.5 py-0.5 rounded bg-amber-800/90 text-[10px] font-bold text-amber-200">🦿</span>`;
  if (!hideSecret && st.loadout.includes('heavyslug')) html += `<span class="px-1.5 py-0.5 rounded bg-red-900/90 text-[10px] font-bold text-red-200">💣Berat</span>`;
  if (st.debuffs.dizzy) html += `<span class="px-1.5 py-0.5 rounded bg-purple-700 text-[10px] font-bold text-white animate-pulse">😵Pusing</span>`;
  if (st.debuffs.tremble) html += `<span class="px-1.5 py-0.5 rounded bg-orange-700 text-[10px] font-bold text-white animate-pulse">🫨+120ms</span>`;
  if (st.debuffs.limp) html += `<span class="px-1.5 py-0.5 rounded bg-rose-700 text-[10px] font-bold text-white">🦵Pincang</span>`;
  return html;
}

export function updateHUD() {
  document.getElementById('hud-p-hp-text').textContent = `${game.player.hp} HP`;
  document.getElementById('hud-p-hp-bar').style.width = `${Math.max(0, game.player.hp)}%`;
  document.getElementById('hud-e-hp-text').textContent = `${game.enemy.hp} HP`;
  document.getElementById('hud-e-hp-bar').style.width = `${Math.max(0, game.enemy.hp)}%`;
  document.getElementById('hud-round-num').textContent = game.round;

  document.getElementById('hud-p-badges').innerHTML = buildCombatantBadgesHtml(game.player, false);
  document.getElementById('hud-e-badges').innerHTML = buildCombatantBadgesHtml(game.enemy, true);
  document.getElementById('dizzy-overlay').classList.toggle('active', !!game.player.debuffs.dizzy);
}

export function setSlowMoBadge(visible, text = '', accent = 'amber', showLastBreath = false) {
  const wrap = document.getElementById('slowmo-seq-badge');
  const pill = document.getElementById('slowmo-seq-pill');
  const dot = document.getElementById('slowmo-seq-dot');
  const txtEl = document.getElementById('slowmo-seq-text');
  const lastBreathEl = document.getElementById('slowmo-last-breath-tag');

  if (!visible) {
    wrap.classList.add('hidden');
    lastBreathEl.classList.add('hidden');
    return;
  }

  wrap.classList.remove('hidden', 'animate-pop');
  void wrap.offsetWidth;
  wrap.classList.add('animate-pop');

  txtEl.textContent = text;
  if (accent === 'red') {
    pill.className = 'px-3.5 py-1.5 rounded-full bg-stone-950/90 border-2 border-red-400 text-[11px] sm:text-xs font-extrabold tracking-wide text-red-200 shadow-2xl flex items-center gap-2';
    dot.className = 'w-2.5 h-2.5 rounded-full bg-red-400 animate-ping';
  } else {
    pill.className = 'px-3.5 py-1.5 rounded-full bg-stone-950/90 border-2 border-amber-400 text-[11px] sm:text-xs font-extrabold tracking-wide text-amber-200 shadow-2xl flex items-center gap-2';
    dot.className = 'w-2.5 h-2.5 rounded-full bg-amber-400 animate-ping';
  }

  lastBreathEl.classList.toggle('hidden', !showLastBreath);
}
