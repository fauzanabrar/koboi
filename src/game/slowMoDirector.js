/**
 * Cinematic Slow-Motion Director.
 * Orchestrates the quick-draw pose, muzzle flash, bullet flight curves,
 * sequential 1/2 -> 2/2 slow-mo camera pans, mid-air Bullet Clash, and impact hitstop.
 */
import { DRAW_GRAB_MOMENT, DRAW_FIRE_MOMENT } from '../config/constants.js';
import { game, schedule } from '../state/gameState.js';
import { sfx } from '../audio/soundEngine.js';
import { world } from '../scene/worldContext.js';
import { setCowboyAnimState } from '../scene/cowboyModel.js';
import { camState } from '../scene/cameraController.js';
import {
  activeBullets,
  clearActiveBullets,
  createBulletVisual,
  launchBrokenArmor,
  spawnBurstParticles,
  spawnFloatingImpactText,
  spawnMuzzleFlash,
  spawnShockwave,
  spawnSmokePuff,
  triggerScreenFlash
} from '../scene/vfx.js';
import { buildBulletTrackingCurve } from './ballistics.js';
import { setCenterBanner } from '../ui/dom.js';
import { setSlowMoBadge, updateHUD } from '../ui/hud.js';

function sampleBulletPos(b, t) {
  if (!b.useClashBend) {
    return new THREE.Vector3().lerpVectors(b.start, b.end, t);
  }
  if (t <= b.clashT) {
    const u = b.clashT > 0.001 ? t / b.clashT : 1;
    return new THREE.Vector3().lerpVectors(b.start, b.mid, u);
  }
  const u = 1 - b.clashT > 0.001 ? (t - b.clashT) / (1 - b.clashT) : 1;
  return new THREE.Vector3().lerpVectors(b.mid, b.end, u);
}

function positionBulletMesh(b, t) {
  if (!b || !b.alive) return;
  const clampedT = THREE.MathUtils.clamp(t, 0, 1);
  const pos = sampleBulletPos(b, clampedT);
  const nextPos = sampleBulletPos(b, Math.min(1, clampedT + 0.025));
  b.mesh.position.copy(pos);
  if (pos.distanceToSquared(nextPos) > 1e-6) {
    b.mesh.lookAt(nextPos);
  }
}

function launchBulletsFromMuzzles(sm) {
  const { seq } = sm;
  sfx.playSlowMoDrop(false);
  triggerScreenFlash('#fde68a');

  clearActiveBullets();
  const [firstShot, secondShot] = seq.orderedShots;

  [firstShot, secondShot].forEach((s, idx) => {
    if (!s.fires) return;
    s.shooterChar.anim.recoil = 1.0;
    spawnMuzzleFlash(s.fireData.muzzleWorldPos, s.verified.dir);
    schedule(() => sfx.playGunshot(s.heavy), idx === 0 ? 0 : 65);

    const start = s.fireData.muzzleWorldPos.clone();
    const end = s.verified.endPoint.clone();
    const mid = seq.isClash ? seq.clashPoint.clone() : start.clone().lerp(end, 0.5);

    const bObj = {
      owner: s.owner,
      shot: s,
      mesh: createBulletVisual(s.heavy, s.owner),
      start,
      mid,
      end,
      clashT: s.clashT,
      useClashBend: seq.isClash,
      stopsAtClash: seq.isClash && s.mult === 0,
      alive: true
    };
    bObj.mesh.position.copy(start);
    bObj.mesh.lookAt(end);
    activeBullets.push(bObj);
  });

  sm.bullet1 = activeBullets[0] || null;
  sm.bullet2 = activeBullets[1] || null;
}

/** Applies HP loss, armor shatter, hitstop, and floating damage text for one bullet. */
function applySingleShotImpact(shot, bulletObj) {
  if (bulletObj && bulletObj.alive) {
    bulletObj.alive = false;
    world.scene.remove(bulletObj.mesh);
  }

  if (!shot.fires || shot.mult <= 0) return;

  const hitPos = shot.verified.endPoint.clone();
  const res = shot.hitResult;

  if (shot.verified.hitPart === 'miss') {
    spawnBurstParticles(hitPos, 0xd98a4c, 16, 3.2);
    spawnSmokePuff(hitPos, 4, 0.14);
    sfx.playRicochetMiss();
    spawnFloatingImpactText(hitPos.clone().add(new THREE.Vector3(0, 0.25, 0)), 'MELESET!', '#e7e5e4');
    return;
  }

  game.hitstopTimer = 0.09;

  shot.targetState.hp = Math.max(0, shot.targetState.hp - res.dmg);
  updateHUD();

  camState.shakeIntensity = shot.owner === 'enemy' ? 0.32 : 0.26;
  triggerScreenFlash(shot.owner === 'enemy' ? '#ef4444' : '#fef08a');

  if (res.armorBlocked) {
    sfx.playMetalClang(false);
    spawnBurstParticles(hitPos, 0xfef08a, 26, 5.2);
    if (res.armorBroken) {
      const pushZ = shot.owner === 'player' ? -1 : 1;
      const pushX = shot.owner === 'player' ? 0.45 : -0.45;
      launchBrokenArmor(shot.targetChar, res.armorBroken, new THREE.Vector3(pushX, 0.85, pushZ));
    }
  } else {
    sfx.playHitThud();
    spawnBurstParticles(hitPos, 0xef4444, 24, 4.3);
    spawnBurstParticles(hitPos, 0xd98a4c, 10, 2.5);
  }

  if (shot.targetState.hp <= 0) {
    setCowboyAnimState(shot.targetChar, 'DEAD');
  } else {
    if (res.appliedDebuff === 'limp') {
      shot.targetChar.anim.kneeling = true;
    }
    setCowboyAnimState(shot.targetChar, 'FLINCH');
  }

  spawnFloatingImpactText(hitPos.clone().add(new THREE.Vector3(0, 0.35, 0)), res.floatText, res.floatColor);
}

/** Shared bullet-flight camera follower used by both sequential and single-shot slow-mo. */
function advanceBulletFlight(sm, bulletObj, tKey, duration, speedMultiplier, curve, realDt) {
  const midProx = 1 - Math.abs(sm[tKey] - 0.5) * 2;
  const speedFactor = 0.78 - Math.max(0, midProx) * 0.30;
  sm[tKey] = Math.min(1, sm[tKey] + (realDt / duration) * speedFactor * speedMultiplier);

  positionBulletMesh(bulletObj, sm[tKey]);
  camState.targetPos.copy(curve.getPoint(sm[tKey]));
  camState.targetLook.copy(sampleBulletPos(bulletObj, Math.min(1, sm[tKey] + 0.08)));

  return sm[tKey] >= 1;
}

function concludeSlowMo(sm) {
  const { seq, onComplete } = sm;
  clearActiveBullets();
  game.slowMo = null;

  game.player.debuffs = seq.nextPDebuffs;
  game.enemy.debuffs = seq.nextEDebuffs;
  updateHUD();

  setSlowMoBadge(false);
  document.body.classList.remove('slowmo-active');
  onComplete?.(seq);
}

/** Starts the quick-draw -> slow-motion presentation for a resolved round plan. */
export function startQuickDrawAndSlowMo(seq, onComplete) {
  const { pShot, eShot, orderedShots, isClash } = seq;

  // Double false start edge case
  if (!pShot.fires && !eShot.fires) {
    sfx.playJamClick();
    setCowboyAnimState(world.playerChar, 'JAMMED');
    setCowboyAnimState(world.enemyChar, 'JAMMED');
    schedule(() => onComplete?.(seq), 1100);
    return;
  }

  document.body.classList.add('slowmo-active');
  camState.mode = 'slowmo';

  [pShot, eShot].forEach((s) => {
    if (s.fires) {
      setCowboyAnimState(s.shooterChar, 'DRAW_AND_FIRE', {
        aimPitch: s.fireData.aimPitch,
        aimYaw: s.fireData.aimYaw
      });
    } else {
      setCowboyAnimState(s.shooterChar, s.falseStart ? 'JAMMED' : 'TOO_SLOW');
    }
  });

  const primaryShot = orderedShots.find((s) => s.fires) || pShot;
  const focusPlayer = primaryShot.owner === 'player';
  const focusPos = primaryShot.shooterChar.root.position;
  const drawCamPos = focusPlayer
    ? new THREE.Vector3(1.85, 1.52, focusPos.z - 1.65)
    : new THREE.Vector3(-1.85, 1.52, focusPos.z + 1.65);
  const drawCamLook = new THREE.Vector3(focusPlayer ? 0.15 : -0.15, 1.38, focusPos.z);

  let slowMoMode = 'single';
  if (pShot.fires && eShot.fires) {
    slowMoMode = isClash ? 'clash' : 'sequential';
  }

  let curve1 = null;
  let curve2 = null;
  let clashCurve = null;

  if (slowMoMode === 'sequential') {
    const s1 = orderedShots[0];
    const s2 = orderedShots[1];
    curve1 = buildBulletTrackingCurve(s1.fireData.muzzleWorldPos, s1.verified.endPoint, s1.owner === 'player' ? 1 : -1);
    curve2 = buildBulletTrackingCurve(s2.fireData.muzzleWorldPos, s2.verified.endPoint, s2.owner === 'player' ? -1 : 1);
  } else if (slowMoMode === 'single') {
    curve1 = buildBulletTrackingCurve(
      primaryShot.fireData.muzzleWorldPos,
      primaryShot.verified.endPoint,
      primaryShot.owner === 'player' ? 1 : -1
    );
  } else {
    const camSide = pShot.fires ? 4.1 : -4.1;
    clashCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(camSide * 0.72, 1.95, 3.2),
      new THREE.Vector3(camSide, 1.82, 0.0),
      new THREE.Vector3(camSide * 0.72, 1.88, -3.2)
    ]);
  }

  game.slowMo = {
    seq,
    onComplete,
    mode: slowMoMode,
    stage: 'draw',
    drawClock: 0,
    playedDrawSound: false,
    launchedBullets: false,

    bullet1: null,
    bullet2: null,
    t1: 0,
    t2: 0,
    flightDur1: 1.65,
    flightDur2: 1.55,
    holdTimer: 0,
    transTimer: 0,
    transStartPos: new THREE.Vector3(),
    transStartLook: new THREE.Vector3(),
    curve1,
    curve2,

    clashCurve,
    clashFlightT: 0,
    clashDuration: 2.55,
    clashTriggered: false,
    nearMissTriggered: false,

    drawCamPos,
    drawCamLook
  };
}

function updateDrawStage(sm, realDt) {
  sm.drawClock += realDt;
  camState.targetPos.copy(sm.drawCamPos);
  camState.targetLook.copy(sm.drawCamLook);

  if (!sm.playedDrawSound && sm.drawClock >= DRAW_GRAB_MOMENT) {
    sm.playedDrawSound = true;
    sfx.playHolsterDrawAndCock();
  }

  if (!sm.launchedBullets && sm.drawClock >= DRAW_FIRE_MOMENT) {
    sm.launchedBullets = true;
    launchBulletsFromMuzzles(sm);
  }

  if (sm.drawClock >= 0.30) {
    if (sm.mode === 'sequential') {
      sm.stage = 'seq1_flight';
      const s1 = sm.bullet1.shot;
      setSlowMoBadge(true, `PELURU 1/2 • LEBIH CEPAT (${s1.effMs} ms) — ${s1.shooterLabel}`, s1.accent, false);
    } else if (sm.mode === 'single') {
      sm.stage = 'single_flight';
      const s1 = sm.bullet1.shot;
      setSlowMoBadge(true, `TEMBAKAN TERCEPAT (${s1.effMs} ms) — ${s1.shooterLabel}`, s1.accent, false);
    } else {
      sm.stage = 'clash_flight';
      setSlowMoBadge(true, '⚡ SAMA CEPAT — LINTASAN BERTEMU!', 'amber', false);
    }
  }
}

function updateSequentialSlowMo(sm, realDt) {
  const { seq } = sm;
  const b1 = sm.bullet1;
  const b2 = sm.bullet2;

  if (sm.stage === 'seq1_flight') {
    const finished = advanceBulletFlight(sm, b1, 't1', sm.flightDur1, 1.35, sm.curve1, realDt);
    // Keep bullet #2 drifting slowly in bullet-time
    sm.t2 = Math.min(0.14, sm.t2 + realDt * 0.085);
    positionBulletMesh(b2, sm.t2);

    if (seq.isNearMiss && !sm.nearMissTriggered && sm.t1 >= seq.nearMissT) {
      sm.nearMissTriggered = true;
      sfx.playBulletWhiz();
    }

    if (finished) {
      applySingleShotImpact(b1.shot, b1);
      sm.stage = 'seq1_hold';
      sm.holdTimer = 0.68;
    }
    return;
  }

  if (sm.stage === 'seq1_hold') {
    sm.holdTimer -= realDt;
    sm.t2 = Math.min(0.16, sm.t2 + realDt * 0.015);
    positionBulletMesh(b2, sm.t2);
    camState.targetLook.copy(b1.shot.verified.endPoint);

    if (sm.holdTimer <= 0) {
      sm.stage = 'seq2_transition';
      sm.transTimer = 0;
      sm.transStartPos.copy(camState.currentPos);
      sm.transStartLook.copy(camState.currentLook);

      const s1 = b1.shot;
      const s2 = b2.shot;
      const deltaMs = Math.max(0, s2.effMs - s1.effMs);
      const deltaStr = deltaMs > 0 ? `, +${deltaMs} ms` : ', SERI ms';
      const isLastBreath = s2.shooterState.hp <= 0;

      setSlowMoBadge(
        true,
        `PELURU 2/2 • SUSULAN (${s2.effMs} ms${deltaStr}) — ${s2.shooterLabel}`,
        s2.accent,
        isLastBreath
      );
      sfx.playSlowMoDrop(true);
    }
    return;
  }

  if (sm.stage === 'seq2_transition') {
    sm.transTimer += realDt;
    const p = Math.min(1, sm.transTimer / 0.42);
    const eased = 1 - Math.pow(1 - p, 3);

    camState.targetPos.lerpVectors(sm.transStartPos, sm.curve2.getPoint(sm.t2), eased);
    camState.targetLook.lerpVectors(sm.transStartLook, sampleBulletPos(b2, Math.min(1, sm.t2 + 0.06)), eased);
    positionBulletMesh(b2, sm.t2);

    if (p >= 1) sm.stage = 'seq2_flight';
    return;
  }

  if (sm.stage === 'seq2_flight') {
    const finished = advanceBulletFlight(sm, b2, 't2', sm.flightDur2, 1.32, sm.curve2, realDt);
    if (finished) {
      applySingleShotImpact(b2.shot, b2);
      sm.stage = 'seq2_hold';
      sm.holdTimer = 0.74;
    }
    return;
  }

  if (sm.stage === 'seq2_hold') {
    sm.holdTimer -= realDt;
    camState.targetLook.copy(b2.shot.verified.endPoint);
    if (sm.holdTimer <= 0) concludeSlowMo(sm);
  }
}

function updateSingleSlowMo(sm, realDt) {
  const b1 = sm.bullet1;

  if (sm.stage === 'single_flight') {
    const finished = advanceBulletFlight(sm, b1, 't1', 1.75, 1.35, sm.curve1, realDt);
    if (finished) {
      applySingleShotImpact(b1.shot, b1);
      sm.stage = 'single_hold';
      sm.holdTimer = 0.95;
    }
    return;
  }

  if (sm.stage === 'single_hold') {
    sm.holdTimer -= realDt;
    camState.targetLook.copy(b1.shot.verified.endPoint);
    if (sm.holdTimer <= 0) concludeSlowMo(sm);
  }
}

function updateClashSlowMo(sm, realDt) {
  const { seq } = sm;

  if (sm.stage === 'clash_flight') {
    const midProx = 1 - Math.abs(sm.clashFlightT - 0.5) * 2;
    const speedFactor = 0.72 - midProx * 0.34;
    sm.clashFlightT = Math.min(1, sm.clashFlightT + (realDt / sm.clashDuration) * speedFactor * 1.45);

    activeBullets.forEach((b) => positionBulletMesh(b, sm.clashFlightT));

    const clashMoment = (seq.pShot.clashT + seq.eShot.clashT) * 0.5;
    if (!sm.clashTriggered && sm.clashFlightT >= clashMoment) {
      sm.clashTriggered = true;
      game.hitstopTimer = 0.11;
      sfx.playMetalClang(true);
      triggerScreenFlash('#fef08a');
      camState.shakeIntensity = 0.38;

      spawnBurstParticles(seq.clashPoint, 0xfef08a, 34, 6.2);
      spawnBurstParticles(seq.clashPoint, 0xf97316, 20, 4.5);
      spawnShockwave(seq.clashPoint, 0xfef08a);
      spawnFloatingImpactText(seq.clashPoint.clone().add(new THREE.Vector3(0, 0.35, 0)), '⚡ BULLET CLASH!', '#fef08a');
      setCenterBanner('⚡ PELURU BERTABRAKAN! ⚡', seq.clashOutcomeText, 'text-yellow-300');

      activeBullets.forEach((b) => {
        if (b.stopsAtClash) {
          b.alive = false;
          world.scene.remove(b.mesh);
        }
      });

      if (seq.pShot.mult === 0 && seq.eShot.mult === 0) {
        sm.stage = 'clash_hold';
        sm.holdTimer = 1.15;
        return;
      }
    }

    camState.targetPos.copy(sm.clashCurve.getPoint(sm.clashFlightT));
    if (sm.clashFlightT > 0.25 && sm.clashFlightT < 0.72) {
      camState.targetLook.copy(seq.clashPoint);
    } else {
      const lead = activeBullets.find((b) => b.alive);
      if (lead) camState.targetLook.copy(lead.mesh.position);
    }

    if (sm.clashFlightT >= 1) {
      activeBullets.forEach((b) => {
        if (b.alive) applySingleShotImpact(b.shot, b);
      });
      sm.stage = 'clash_hold';
      sm.holdTimer = 1.05;
    }
    return;
  }

  if (sm.stage === 'clash_hold') {
    sm.holdTimer -= realDt;
    if (sm.holdTimer <= 0) concludeSlowMo(sm);
  }
}

export function updateSlowMo(realDt) {
  const sm = game.slowMo;
  if (!sm) return;

  if (sm.stage === 'draw') {
    updateDrawStage(sm, realDt);
  } else if (sm.mode === 'sequential') {
    updateSequentialSlowMo(sm, realDt);
  } else if (sm.mode === 'single') {
    updateSingleSlowMo(sm, realDt);
  } else {
    updateClashSlowMo(sm, realDt);
  }
}
