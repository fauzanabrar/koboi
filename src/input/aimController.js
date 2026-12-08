/**
 * Holster-to-Aim controls, dizzy/tremble sway modifiers, false-start handling,
 * and live crosshair raycasting against the enemy cowboy's hitboxes.
 */
import { ENEMY_Z, PART_LABELS, TOUCH_AIM_OFFSET_Y } from '../config/constants.js';
import { game } from '../state/gameState.js';
import { sfx } from '../audio/soundEngine.js';
import { world } from '../scene/worldContext.js';
import { setCowboyAnimState } from '../scene/cowboyModel.js';
import { spawnSmokePuff } from '../scene/vfx.js';
import { setCenterBanner } from '../ui/dom.js';

const aimRaycaster = new THREE.Raycaster();
const enemyZPlane = new THREE.Plane(new THREE.Vector3(0, 0, 1), -ENEMY_Z);

let submitShotCallback = null;
let aimDirty = false;

function getCrosshairElements() {
  return {
    holsterBtn: document.getElementById('holster-btn'),
    crosshairEl: document.getElementById('crosshair'),
    crosshairRing: document.getElementById('crosshair-ring'),
    crosshairLabel: document.getElementById('crosshair-label')
  };
}

export function resetHolsterVisual() {
  const { holsterBtn } = getCrosshairElements();
  holsterBtn.classList.remove('holding', 'ready-fire');
  document.getElementById('holster-label').textContent = 'TAHAN SARUNG PISTOL';
  document.getElementById('holster-sub').textContent = 'Jangan lepas sebelum sinyal TEMBAK!';
}

export function showCrosshair() {
  getCrosshairElements().crosshairEl.classList.add('active');
}

export function hideCrosshair() {
  aimDirty = false;
  getCrosshairElements().crosshairEl.classList.remove('active');
}

export function isCrosshairActive() {
  return getCrosshairElements().crosshairEl.classList.contains('active');
}

function getAimPositionWithModifiers(clientX, clientY, isTouch) {
  let x = clientX;
  let y = clientY - (isTouch ? TOUCH_AIM_OFFSET_Y : 0);

  const now = performance.now();
  // Heavy sway from Headshot (Pusing)
  if (game.player?.debuffs.dizzy) {
    const t = now * 0.0042;
    x += Math.sin(t * 1.7) * 56 + Math.cos(t * 0.9) * 24;
    y += Math.sin(t * 2.3) * 42;
  }
  // High-frequency jitter from Arm shot (Tangan Gemetar)
  if (game.player?.debuffs.tremble) {
    const jt = now * 0.032;
    x += Math.sin(jt * 1.3) * 14 + Math.cos(jt * 2.1) * 9;
    y += Math.cos(jt * 1.7) * 14;
  }

  return {
    x: THREE.MathUtils.clamp(x, 12, window.innerWidth - 12),
    y: THREE.MathUtils.clamp(y, 12, window.innerHeight - 12)
  };
}

export function updateCrosshairAndRaycast(clientX, clientY, isTouch) {
  aimDirty = false;
  const { crosshairEl, crosshairRing, crosshairLabel } = getCrosshairElements();
  const pos = getAimPositionWithModifiers(clientX, clientY, isTouch);
  crosshairEl.style.transform = `translate3d(${pos.x}px, ${pos.y}px, 0)`;

  world.enemyChar.root.updateMatrixWorld(true);

  const ndc = new THREE.Vector2(
    (pos.x / window.innerWidth) * 2 - 1,
    -(pos.y / window.innerHeight) * 2 + 1
  );
  aimRaycaster.setFromCamera(ndc, world.camera);

  const hits = aimRaycaster.intersectObjects(world.enemyChar.hitboxes, false);
  if (hits.length > 0) {
    const hit = hits[0];
    game.currentHoverPart = hit.object.userData.hitZone;
    game.currentAimPoint.copy(hit.point);

    crosshairRing.setAttribute('stroke', game.currentHoverPart === 'head' ? '#ef4444' : '#4ade80');
    crosshairLabel.textContent = PART_LABELS[game.currentHoverPart];
    crosshairLabel.style.color = game.currentHoverPart === 'head' ? '#fca5a5' : '#86efac';
  } else {
    game.currentHoverPart = 'miss';
    const planeHit = new THREE.Vector3();
    if (aimRaycaster.ray.intersectPlane(enemyZPlane, planeHit)) {
      planeHit.y = Math.max(0.05, planeHit.y);
      game.currentAimPoint.copy(planeHit);
    } else {
      aimRaycaster.ray.at(12, game.currentAimPoint);
    }
    crosshairRing.setAttribute('stroke', '#facc15');
    crosshairLabel.textContent = 'MELESET';
    crosshairLabel.style.color = '#fde68a';
  }
}

/** Runs coalesced 3D raycast once per animation frame during active aiming. */
export function syncCrosshairFrame() {
  if (game.phase !== 'draw_active' || game.hasFiredThisRound || !isCrosshairActive()) return;
  if (aimDirty || game.player?.debuffs.dizzy || game.player?.debuffs.tremble) {
    updateCrosshairAndRaycast(game.aimScreenX, game.aimScreenY, game.isTouchPointer);
  }
}

function handleFalseStart() {
  if (game.hasFiredThisRound) return;
  sfx.playJamClick();
  setCowboyAnimState(world.playerChar, 'JAMMED');

  const mPos = new THREE.Vector3();
  world.playerChar.muzzlePoint.getWorldPosition(mPos);
  spawnSmokePuff(mPos, 5, 0.12);

  hideCrosshair();
  resetHolsterVisual();
  setCenterBanner('FALSE START!', 'Pistolmu macet karena melepas terlalu cepat!', 'text-red-500');

  submitShotCallback?.({
    reactionMs: 9999,
    preferredZone: 'miss',
    aimPoint: new THREE.Vector3(0, 0.4, ENEMY_Z),
    falseStart: true
  });
}

function fireCurrentAim(clientX, clientY, isTouch) {
  updateCrosshairAndRaycast(clientX, clientY, isTouch);
  const rawMs = Math.max(45, Math.round(performance.now() - game.drawSignalTime));
  submitShotCallback?.({
    reactionMs: rawMs,
    preferredZone: game.currentHoverPart,
    aimPoint: game.currentAimPoint.clone(),
    falseStart: false
  });
}

export function initAimControls(onSubmitShot) {
  submitShotCallback = onSubmitShot;
  const { holsterBtn } = getCrosshairElements();
  const canvas = document.getElementById('game-canvas');

  holsterBtn.addEventListener('pointerdown', (e) => {
    e.preventDefault();
    sfx.unlock();
    if (game.hasFiredThisRound) return;
    if (game.phase !== 'countdown' && game.phase !== 'wait_signal' && game.phase !== 'draw_active') return;

    game.holdingHolster = true;
    game.activePointerId = e.pointerId;
    game.isTouchPointer = e.pointerType === 'touch';
    game.aimScreenX = e.clientX;
    game.aimScreenY = e.clientY;
    holsterBtn.classList.add('holding');
    sfx.playTick(310);

    if (game.phase === 'draw_active') {
      updateCrosshairAndRaycast(e.clientX, e.clientY, game.isTouchPointer);
      showCrosshair();
    }
  });

  function queueCrosshairMove(clientX, clientY, isTouch) {
    game.aimScreenX = clientX;
    game.aimScreenY = clientY;
    game.isTouchPointer = isTouch;
    const { crosshairEl } = getCrosshairElements();
    const pos = getAimPositionWithModifiers(clientX, clientY, isTouch);
    crosshairEl.style.transform = `translate3d(${pos.x}px, ${pos.y}px, 0)`;
    aimDirty = true;
    showCrosshair();
  }

  window.addEventListener('pointermove', (e) => {
    if (game.phase !== 'draw_active' || game.hasFiredThisRound) return;

    if (game.holdingHolster && e.pointerId === game.activePointerId) {
      queueCrosshairMove(e.clientX, e.clientY, game.isTouchPointer);
    } else if (e.pointerType === 'mouse' && !game.holdingHolster) {
      queueCrosshairMove(e.clientX, e.clientY, false);
    }
  });

  window.addEventListener('pointerup', (e) => {
    if (!game.holdingHolster || e.pointerId !== game.activePointerId) return;
    game.holdingHolster = false;
    game.activePointerId = null;
    holsterBtn.classList.remove('holding');

    if (game.hasFiredThisRound) return;

    if (game.phase === 'countdown' || game.phase === 'wait_signal') {
      handleFalseStart();
    } else if (game.phase === 'draw_active') {
      fireCurrentAim(e.clientX, e.clientY, game.isTouchPointer);
    }
  });

  window.addEventListener('pointercancel', (e) => {
    if (!game.holdingHolster || e.pointerId !== game.activePointerId) return;
    game.holdingHolster = false;
    game.activePointerId = null;
    aimDirty = false;
    holsterBtn.classList.remove('holding');
  });

  canvas.addEventListener('pointerdown', (e) => {
    sfx.unlock();
    if (game.hasFiredThisRound) return;

    if (game.phase === 'countdown' || game.phase === 'wait_signal') {
      handleFalseStart();
    } else if (game.phase === 'draw_active' && !game.holdingHolster) {
      fireCurrentAim(e.clientX, e.clientY, e.pointerType === 'touch');
    }
  });
}
