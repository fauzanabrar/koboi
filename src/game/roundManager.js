/**
 * Match and round lifecycle manager:
 * Match setup -> 3-2-1 countdown -> TEMBAK! draw signal -> shot submission ->
 * slow-mo resolution -> round summary -> next round or game over.
 */
import { DIFFICULTY_CFG, DRAW_TIMEOUT_MS, ENEMY_Z, PART_LABELS } from '../config/constants.js';
import { game, createCombatantState, clearRoundTimers, schedule } from '../state/gameState.js';
import { sfx } from '../audio/soundEngine.js';
import { world } from '../scene/worldContext.js';
import { applyCharacterVisualLoadout, setCowboyAnimState } from '../scene/cowboyModel.js';
import { camState } from '../scene/cameraController.js';
import { triggerScreenFlash } from '../scene/vfx.js';
import { buildDeterministicRoundPlan } from './combatRules.js';
import { generateBotShot } from './botAi.js';
import { startQuickDrawAndSlowMo } from './slowMoDirector.js';
import { getServerNowMs, onlineState, signalOnlineNextRound, uploadOnlineAction } from '../network/onlineManager.js';
import {
  hideCrosshair,
  resetHolsterVisual,
  showCrosshair,
  updateCrosshairAndRaycast
} from '../input/aimController.js';
import { setCenterBanner, showScreen } from '../ui/dom.js';
import { setSlowMoBadge, updateHUD } from '../ui/hud.js';

function getEnemyVisibleArmorTip() {
  const seen = [];
  if (game.enemy.armor.helmet > 0) seen.push('Helm');
  if (game.enemy.armor.vest > 0) seen.push('Rompi');
  if (game.enemy.loadout.includes('gauntlet')) seen.push('Sarung Tangan');
  if (game.enemy.loadout.includes('kneepads')) seen.push('Pelindung Lutut');
  return seen.length === 0 ? 'Lawan tanpa armor terlihat!' : `Armor Lawan: ${seen.join(' + ')}`;
}

export function startMatch(playerLoadout, enemyLoadout) {
  clearRoundTimers();
  game.round = 1;
  game.stats = { bestMs: Infinity, clashes: 0 };
  game.player = createCombatantState(playerLoadout);
  game.enemy = createCombatantState(enemyLoadout);

  setCowboyAnimState(world.playerChar, 'READY_HOLSTER');
  setCowboyAnimState(world.enemyChar, 'READY_HOLSTER');
  applyCharacterVisualLoadout(world.playerChar, game.player);
  applyCharacterVisualLoadout(world.enemyChar, game.enemy);

  document.getElementById('hud-e-name').textContent =
    game.mode === 'bot' ? `${DIFFICULTY_CFG[game.difficulty].name.toUpperCase()} 💀` : 'LAWAN ONLINE 💀';
  document.getElementById('hud-ping-badge').classList.toggle('hidden', game.mode !== 'online');

  const hudPingBadge = document.getElementById('hud-ping-badge');
  if (hudPingBadge) {
    hudPingBadge.classList.toggle('hidden', game.mode !== 'online');
  }

  showScreen('screen-hud');
  camState.mode = 'duel';
  updateHUD();

  if (game.mode === 'bot') {
    const randomDelay = 420 + Math.floor(Math.random() * 1380);
    beginRoundCountdown(randomDelay);
  }
}

export function beginRoundCountdown(timingOrWaitMs) {
  clearRoundTimers();
  game.phase = 'countdown';
  game.hasFiredThisRound = false;
  game.holdingHolster = false;
  game.activePointerId = null;

  setSlowMoBadge(false);
  setCowboyAnimState(world.playerChar, 'READY_HOLSTER');
  setCowboyAnimState(world.enemyChar, 'READY_HOLSTER');
  applyCharacterVisualLoadout(world.playerChar, game.player);
  applyCharacterVisualLoadout(world.enemyChar, game.enemy);
  updateHUD();

  document.body.classList.remove('slowmo-active');
  document.getElementById('round-summary-card').classList.add('hidden');
  document.getElementById('holster-zone').classList.remove('hidden');
  resetHolsterVisual();
  hideCrosshair();
  camState.mode = 'duel';

  const isTimingObj = timingOrWaitMs && typeof timingOrWaitMs === 'object';
  const randomWaitMs = isTimingObj ? Number(timingOrWaitMs.roundDelayMs || 900) : Number(timingOrWaitMs || 900);
  const useServerClock = Boolean(isTimingObj && typeof timingOrWaitMs.drawAt === 'number');
  const startAt = useServerClock
    ? Number(timingOrWaitMs.countdownStartAt || timingOrWaitMs.drawAt - 2800 - randomWaitMs)
    : performance.now();
  const drawAt = useServerClock ? Number(timingOrWaitMs.drawAt) : startAt + 2800 + randomWaitMs;

  game.roundTimeline = {
    useServerClock,
    startAt,
    drawAt,
    stage: 0
  };

  setCenterBanner('BERSIAP', getEnemyVisibleArmorTip() || 'Tahan sarung pistol sekarang!');
  tickRoundTimeline();

  // Backup timer in case animation frames are briefly throttled
  const now = useServerClock ? getServerNowMs() : performance.now();
  const msToDraw = Math.max(0, Math.round(drawAt - now));
  schedule(() => tickRoundTimeline(), msToDraw + 20);
}

/** Advances the countdown and fires TEMBAK! at the synchronized round deadline. */
export function tickRoundTimeline() {
  const tl = game.roundTimeline;
  if (!tl) return;
  if (game.phase !== 'countdown' && game.phase !== 'wait_signal') {
    game.roundTimeline = null;
    return;
  }

  const now = tl.useServerClock ? getServerNowMs() : performance.now();

  if (now >= tl.drawAt) {
    game.roundTimeline = null;
    game.phase = 'wait_signal';
    triggerDrawSignal();
    return;
  }

  if (now >= tl.startAt + 2800) {
    if (tl.stage < 4) {
      tl.stage = 4;
      game.phase = 'wait_signal';
      setCenterBanner('...', 'Tunggu sinyal TEMBAK!', 'text-orange-300');
    }
    return;
  }

  if (now >= tl.startAt + 1900) {
    if (tl.stage < 3) {
      tl.stage = 3;
      setCenterBanner('1', 'Bersiap...');
      sfx.playTick(560);
    }
    return;
  }

  if (now >= tl.startAt + 950) {
    if (tl.stage < 2) {
      tl.stage = 2;
      setCenterBanner('2', 'Tetap tahan... jangan lepas dulu!');
      sfx.playTick(480);
    }
    return;
  }

  if (now >= tl.startAt && tl.stage < 1) {
    tl.stage = 1;
    setCenterBanner('3', getEnemyVisibleArmorTip() || 'Tahan sarung pistol sekarang!');
    sfx.playTick(400);
  }
}

function triggerDrawSignal() {
  game.phase = 'draw_active';
  game.drawSignalTime = performance.now();
  sfx.playDrawBell();
  triggerScreenFlash('#fef08a');

  setCenterBanner('TEMBAK!', 'Geser bidikan ke tubuh lawan lalu lepas!', 'text-red-400');
  document.getElementById('holster-btn').classList.add('ready-fire');
  document.getElementById('holster-label').textContent = 'CABUT & TEMBAK!';
  document.getElementById('holster-sub').textContent = 'Geser ke lawan & lepas untuk menembak!';

  schedule(() => {
    if (game.phase === 'draw_active') setCenterBanner(null);
  }, 480);

  if (game.holdingHolster) {
    updateCrosshairAndRaycast(game.aimScreenX, game.aimScreenY, game.isTouchPointer);
    showCrosshair();
  }

  schedule(() => {
    if (game.phase === 'draw_active' && !game.hasFiredThisRound) {
      submitPlayerShot({
        reactionMs: DRAW_TIMEOUT_MS,
        preferredZone: 'miss',
        aimPoint: new THREE.Vector3(1.8, 1.2, ENEMY_Z),
        falseStart: false,
        timedOut: true
      });
    }
  }, DRAW_TIMEOUT_MS);
}

export async function submitPlayerShot(shot) {
  if (game.hasFiredThisRound) return;
  game.hasFiredThisRound = true;
  hideCrosshair();
  resetHolsterVisual();
  document.getElementById('holster-zone').classList.add('hidden');

  world.enemyChar.root.updateMatrixWorld(true);
  const localTarget = world.enemyChar.root.worldToLocal(shot.aimPoint.clone());

  const normalizedShot = {
    round: game.round,
    reactionMs: shot.reactionMs,
    preferredZone: shot.preferredZone || 'miss',
    aimLocalTarget: [
      Number(localTarget.x.toFixed(3)),
      Number(localTarget.y.toFixed(3)),
      Number(localTarget.z.toFixed(3))
    ],
    falseStart: !!shot.falseStart
  };

  if (game.mode === 'bot') {
    clearRoundTimers();
    const botShot = generateBotShot(game.difficulty, game.player, game.enemy, world.playerChar);
    resolveRoundDeterministic(normalizedShot, botShot);
  } else {
    game.roundTimeline = null;
    game.phase = 'resolving';
    if (shot.falseStart) {
      setCenterBanner('FALSE START!', 'Pistolmu macet! Menunggu lawan...', 'text-red-400');
    } else if (shot.timedOut) {
      setCenterBanner('WAKTU HABIS!', 'Menunggu tembakan lawan...', 'text-amber-300');
    } else {
      sfx.playTick(760);
      setCenterBanner(`${shot.reactionMs} ms`, 'Tembakan terkunci! Menunggu lawan...', 'text-amber-300');
    }
    await uploadOnlineAction(normalizedShot);
  }
}

export function resolveRoundDeterministic(pAction, eAction) {
  clearRoundTimers();
  game.hasFiredThisRound = true;
  game.holdingHolster = false;
  game.activePointerId = null;
  hideCrosshair();
  resetHolsterVisual();
  document.getElementById('holster-zone').classList.add('hidden');

  game.phase = 'slowmo';
  setCenterBanner(null);

  const plan = buildDeterministicRoundPlan({
    pAction,
    eAction,
    playerState: game.player,
    enemyState: game.enemy,
    playerChar: world.playerChar,
    enemyChar: world.enemyChar,
    isGuestTieBreaker: game.mode === 'online' && onlineState.role === 'guest'
  });

  if (!pAction.falseStart && !pAction.tooSlowCutoff && plan.pShot.effMs < game.stats.bestMs) {
    game.stats.bestMs = plan.pShot.effMs;
  }
  if (plan.isClash) {
    game.stats.clashes += 1;
  }

  startQuickDrawAndSlowMo(plan, finishRoundSummary);
}

function finishRoundSummary(seq) {
  game.phase = 'round_end';
  setCenterBanner(null);

  const card = document.getElementById('round-summary-card');
  card.classList.remove('hidden');

  const [firstShot, secondShot] = seq.orderedShots;
  const pDead = game.player.hp <= 0;
  const eDead = game.enemy.hp <= 0;

  let headline = `HASIL RONDE ${game.round}`;
  if (pDead && eDead) headline = '💥 DOUBLE KO — SERI!';
  else if (seq.isClash) headline = '⚡ PELURU BERTABRAKAN!';
  else if (seq.pShot.fires && !seq.eShot.fires) headline = '🔥 KAMU LEBIH CEPAT!';
  else if (!seq.pShot.fires && seq.eShot.fires) headline = '💨 LAWAN LEBIH CEPAT!';
  else if (!seq.pShot.fires && !seq.eShot.fires) headline = '😅 KEDUANYA MACET!';
  else headline = '⚔️ SALING TEMBAK BERURUTAN!';

  document.getElementById('summary-headline').textContent = headline;

  const fillSlot = (slotNum, s, isFaster) => {
    const cardEl = document.getElementById(`summary-card-${slotNum}`);
    const lblEl = document.getElementById(`summary-${slotNum}-label`);
    const msEl = document.getElementById(`summary-${slotNum}-ms`);
    const hitEl = document.getElementById(`summary-${slotNum}-hit`);

    const isPlayer = s.owner === 'player';
    cardEl.className = `bg-stone-900/85 rounded-2xl p-2.5 border text-left ${
      isPlayer ? 'border-amber-500/45' : 'border-red-500/45'
    }`;
    lblEl.className = `text-[10px] font-extrabold uppercase tracking-wider ${
      isPlayer ? 'text-amber-300' : 'text-red-300'
    }`;
    hitEl.className = `text-[11px] font-bold mt-0.5 ${isPlayer ? 'text-amber-200' : 'text-red-200'}`;

    lblEl.textContent = `${isFaster ? '1. LEBIH CEPAT' : '2. SUSULAN'} • ${s.shooterLabel}`;
    msEl.textContent = s.falseStart ? 'MACET' : s.tooSlowCutoff ? 'TERLAMBAT' : `${s.effMs} ms`;
    hitEl.textContent = s.fires ? `${PART_LABELS[s.verified.hitPart]} (-${s.hitResult.dmg} HP)` : s.hitResult.note;
  };

  fillSlot(1, firstShot, true);
  fillSlot(2, secondShot, false);

  const details = [];
  if (seq.isClash) {
    details.push(seq.clashOutcomeText);
  } else if (seq.pShot.fires && seq.eShot.fires) {
    const diffMs = Math.abs(firstShot.effMs - secondShot.effMs);
    details.push(`Selisih ${diffMs} ms (beda arah, tidak bertabrakan).`);
  }
  if (firstShot.fires) details.push(`#1 ${firstShot.shooterLabel}: ${firstShot.hitResult.note}`);
  if (secondShot.fires) details.push(`#2 ${secondShot.shooterLabel}: ${secondShot.hitResult.note}`);
  document.getElementById('summary-detail').textContent = details.join(' • ') || 'Bersiap untuk ronde berikutnya!';

  if (pDead || eDead) {
    schedule(() => showGameOver(), 2000);
    return;
  }

  schedule(() => {
    if (game.mode === 'bot') {
      game.round += 1;
      const nextDelay = 420 + Math.floor(Math.random() * 1380);
      beginRoundCountdown(nextDelay);
    } else {
      signalOnlineNextRound();
    }
  }, 2100);
}

function showGameOver() {
  game.phase = 'gameover';
  camState.mode = 'victory';
  setSlowMoBadge(false);
  document.getElementById('round-summary-card').classList.add('hidden');
  document.getElementById('holster-zone').classList.add('hidden');
  document.getElementById('dizzy-overlay').classList.remove('active');

  const pDead = game.player.hp <= 0;
  const eDead = game.enemy.hp <= 0;
  let title = 'MENANG!';
  let sub = 'Kamu penembak tercepat di gurun Wild West!';
  let emoji = '🏆';

  if (pDead && eDead) {
    title = 'SERI (DOUBLE KO)!';
    sub = 'Tembakan terakhir menumbangkan kedua koboi sekaligus!';
    emoji = '🤝';
    sfx.playVictory(true);
  } else if (pDead) {
    title = 'KALAH!';
    sub = 'Lawan berhasil menumbangkanmu. Coba strategi item lain!';
    emoji = '💀';
    sfx.playVictory(false);
  } else {
    sfx.playVictory(true);
  }

  document.getElementById('gameover-emoji').textContent = emoji;
  document.getElementById('gameover-title').textContent = title;
  document.getElementById('gameover-subtitle').textContent = sub;
  document.getElementById('stat-rounds').textContent = game.round;
  document.getElementById('stat-best-ms').textContent = game.stats.bestMs < 9999 ? `${game.stats.bestMs} ms` : '-- ms';
  document.getElementById('stat-clashes').textContent = game.stats.clashes;

  showScreen('screen-gameover');
}
