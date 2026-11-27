/**
 * Manages camera positioning, smooth interpolation, orbit drag controls,
 * and screen shake across all game modes (menu orbit, loadout preview, duel, slow-mo, victory).
 */
import { PLAYER_Z, ENEMY_Z } from '../config/constants.js';
import { game } from '../state/gameState.js';
import { world } from './worldContext.js';

export const camState = {
  mode: 'orbit', // 'orbit' | 'loadout' | 'duel' | 'slowmo' | 'victory'
  orbitAngle: 0.45,
  orbitPitch: 0.25,
  dragging: false,
  lastX: 0,
  lastY: 0,
  shakeIntensity: 0,
  currentPos: new THREE.Vector3(6, 3.2, 8),
  currentLook: new THREE.Vector3(0, 1.4, 0),
  targetPos: new THREE.Vector3(6, 3.2, 8),
  targetLook: new THREE.Vector3(0, 1.4, 0)
};

export function setupCameraOrbitControls() {
  const canvas = document.getElementById('game-canvas');

  const onDown = (x, y) => {
    if (camState.mode === 'duel' || camState.mode === 'slowmo') return;
    camState.dragging = true;
    camState.lastX = x;
    camState.lastY = y;
  };

  const onMove = (x, y) => {
    if (!camState.dragging) return;
    const dx = x - camState.lastX;
    const dy = y - camState.lastY;
    camState.lastX = x;
    camState.lastY = y;
    camState.orbitAngle -= dx * 0.008;
    camState.orbitPitch = THREE.MathUtils.clamp(camState.orbitPitch + dy * 0.005, 0.08, 0.72);
  };

  const onUp = () => {
    camState.dragging = false;
  };

  canvas.addEventListener('mousedown', (e) => onDown(e.clientX, e.clientY));
  window.addEventListener('mousemove', (e) => onMove(e.clientX, e.clientY));
  window.addEventListener('mouseup', onUp);

  canvas.addEventListener(
    'touchstart',
    (e) => {
      if (e.touches.length === 1) onDown(e.touches[0].clientX, e.touches[0].clientY);
    },
    { passive: true }
  );
  window.addEventListener(
    'touchmove',
    (e) => {
      if (camState.dragging && e.touches.length === 1) onMove(e.touches[0].clientX, e.touches[0].clientY);
    },
    { passive: true }
  );
  window.addEventListener('touchend', onUp);
}

export function updateCamera(dt, elapsed) {
  const isPortrait = window.innerWidth < window.innerHeight;

  if (camState.mode === 'orbit' || camState.mode === 'victory') {
    if (!camState.dragging) camState.orbitAngle += dt * 0.16;
    const dist = camState.mode === 'victory' ? 8.2 : 10.2;
    camState.targetPos.set(
      Math.sin(camState.orbitAngle) * dist,
      2.1 + Math.sin(camState.orbitPitch) * 3.2,
      Math.cos(camState.orbitAngle) * dist
    );
    camState.targetLook.set(0, 1.35, 0);
  } else if (camState.mode === 'loadout') {
    const isBottomDock = window.innerWidth < 640;

    if (isBottomDock) {
      // Push cowboy into the upper half of portrait screen so boots-to-hat stay clear above the bottom tray
      const dist = 5.15;
      camState.targetPos.set(
        Math.sin(camState.orbitAngle) * dist,
        1.55 + Math.sin(camState.orbitPitch) * 0.75,
        PLAYER_Z + Math.cos(camState.orbitAngle) * dist
      );
      camState.targetLook.set(0, 0.08, PLAYER_Z);
    } else {
      // Shift camera rightward proportionally to aspect ratio so cowboy stands cleanly left of right-side dock
      const aspect = window.innerWidth / Math.max(1, window.innerHeight);
      const dist = aspect < 1 ? 4.95 : 4.55;
      const camX = Math.sin(camState.orbitAngle) * dist;
      const camZ = PLAYER_Z + Math.cos(camState.orbitAngle) * dist;
      const forwardX = -Math.sin(camState.orbitAngle);
      const forwardZ = -Math.cos(camState.orbitAngle);
      const rightX = -forwardZ;
      const rightZ = forwardX;
      const sideOffset = THREE.MathUtils.clamp(aspect * 0.74, 0.68, 1.30);

      camState.targetPos.set(
        camX + rightX * sideOffset,
        1.62 + Math.sin(camState.orbitPitch) * 0.85,
        camZ + rightZ * sideOffset
      );
      camState.targetLook.set(rightX * sideOffset, 0.96, PLAYER_Z + rightZ * sideOffset);
    }
  } else if (camState.mode === 'duel') {
    const swayX = Math.sin(elapsed * 0.8) * 0.04;
    const swayY = Math.cos(elapsed * 1.1) * 0.025;
    if (isPortrait) {
      camState.targetPos.set(0.88 + swayX, 1.98 + swayY, 6.75);
      camState.targetLook.set(-0.08, 1.36, ENEMY_Z);
    } else {
      camState.targetPos.set(1.18 + swayX, 2.02 + swayY, 6.85);
      camState.targetLook.set(-0.06, 1.40, ENEMY_Z);
    }
  }

  const isQuickDrawZoom = game.slowMo && game.slowMo.stage === 'draw';
  const isSeqPan = game.slowMo && game.slowMo.stage === 'seq2_transition';
  const lerpFactor =
    isQuickDrawZoom || isSeqPan
      ? Math.min(1, dt * 12.0)
      : camState.mode === 'slowmo'
        ? Math.min(1, dt * 7.5)
        : Math.min(1, dt * 5.0);

  camState.currentPos.lerp(camState.targetPos, lerpFactor);
  camState.currentLook.lerp(camState.targetLook, lerpFactor);
  world.camera.position.copy(camState.currentPos);

  if (camState.shakeIntensity > 0.005) {
    world.camera.position.x += (Math.random() - 0.5) * camState.shakeIntensity;
    world.camera.position.y += (Math.random() - 0.5) * camState.shakeIntensity;
    camState.shakeIntensity = Math.max(0, camState.shakeIntensity - dt * 1.25);
  }
  world.camera.lookAt(camState.currentLook);
}
