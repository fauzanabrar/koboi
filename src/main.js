/**
 * Application entry point.
 * Bootstraps the 3D scene, camera orbit controls, holster aim input,
 * UI event bindings, WebSocket online multiplayer, and the main render loop.
 */
import { game } from './state/gameState.js';
import { world } from './scene/worldContext.js';
import { initThreeScene } from './scene/worldScene.js';
import { updateCharacterAnimation } from './scene/cowboyModel.js';
import { updateWorldEffects } from './scene/vfx.js';
import { setupCameraOrbitControls, updateCamera } from './scene/cameraController.js';
import { updateSlowMo } from './game/slowMoDirector.js';
import {
  beginRoundCountdown,
  resolveRoundDeterministic,
  startMatch,
  submitPlayerShot
} from './game/roundManager.js';
import { initAimControls, isCrosshairActive, updateCrosshairAndRaycast } from './input/aimController.js';
import { initOnlineConnection, registerOnlineHandlers } from './network/onlineManager.js';
import { bindUIEvents, returnToMainMenu } from './ui/eventBindings.js';

let lastFrameTime = 0;

function animate(now = 0) {
  requestAnimationFrame(animate);
  const realDt = Math.min(0.05, (now - lastFrameTime) / 1000 || 0.016);
  lastFrameTime = now;
  const elapsed = now * 0.001;

  // Hitstop micro-freeze right on bullet impact / clash for extra punch
  if (game.hitstopTimer > 0) {
    game.hitstopTimer -= realDt;
    updateCamera(realDt, elapsed);
    world.renderer.render(world.scene, world.camera);
    return;
  }

  const isBulletSlowMo =
    game.slowMo &&
    (game.slowMo.stage === 'seq1_flight' ||
      game.slowMo.stage === 'seq2_flight' ||
      game.slowMo.stage === 'single_flight' ||
      game.slowMo.stage === 'clash_flight');
  const simDt = isBulletSlowMo ? realDt * 0.22 : realDt;

  // Keep dizzy/tremble crosshair swaying live while aiming
  if (
    game.phase === 'draw_active' &&
    !game.hasFiredThisRound &&
    (game.player?.debuffs.dizzy || game.player?.debuffs.tremble) &&
    isCrosshairActive()
  ) {
    updateCrosshairAndRaycast(game.aimScreenX, game.aimScreenY, game.isTouchPointer);
  }

  if (game.slowMo) {
    updateSlowMo(realDt);
  }

  if (world.playerChar) updateCharacterAnimation(world.playerChar, simDt, realDt, elapsed);
  if (world.enemyChar) updateCharacterAnimation(world.enemyChar, simDt, realDt, elapsed);
  updateWorldEffects(simDt, realDt);
  updateCamera(realDt, elapsed);

  world.renderer.render(world.scene, world.camera);
}

window.addEventListener('load', () => {
  initThreeScene();
  setupCameraOrbitControls();
  initAimControls(submitPlayerShot);
  registerOnlineHandlers({
    onStartMatch: startMatch,
    onBeginRound: beginRoundCountdown,
    onResolveRound: resolveRoundDeterministic,
    onOpponentLeft: returnToMainMenu
  });
  bindUIEvents();
  initOnlineConnection();
  requestAnimationFrame(animate);
});
