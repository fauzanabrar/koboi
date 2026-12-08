/**
 * Pure combat rules: effective reaction speed, body-part damage, armor absorption,
 * debuffs, and deterministic bullet-clash vs sequential duel resolution.
 */
import {
  PART_BASE_DAMAGE,
  SIMULTANEOUS_WINDOW_MS,
  BASE_CLASH_THRESHOLD,
  HEAVY_CLASH_THRESHOLD,
  NEAR_MISS_THRESHOLD
} from '../config/constants.js';
import { computeFiringAnglesAndMuzzle } from '../scene/cowboyModel.js';
import { verifySweptBulletTrajectory, computeMovingBulletsClosestApproach } from './ballistics.js';

/** Applies gauntlet speed bonus (-25ms) and tremble penalty (+120ms). */
export function getEffectiveReactionMs(action, combatant) {
  if (action.falseStart) return 9999;
  let ms = action.reactionMs;
  if (combatant.loadout.includes('gauntlet')) ms -= 25;
  if (combatant.debuffs.tremble) ms += 120;
  return Math.max(40, ms);
}

/**
 * Evaluates hit damage, armor durability loss, and next-round debuff for one shot.
 * Mutates `targetState.armor` charges when helmet or vest absorbs a hit.
 */
export function computeHitOutcome(targetState, hitPart, damageMultiplier = 1.0) {
  if (hitPart === 'miss') {
    return {
      dmg: 0,
      armorBroken: null,
      armorBlocked: false,
      appliedDebuff: null,
      note: 'Meleset!',
      floatText: 'MELESET!',
      floatColor: '#e7e5e4'
    };
  }

  if (hitPart === 'head') {
    if (targetState.armor.helmet > 0) {
      targetState.armor.helmet = 0;
      const dmg = Math.round(10 * damageMultiplier);
      return {
        dmg,
        armorBroken: 'helmet',
        armorBlocked: true,
        appliedDebuff: null,
        note: 'Helm Baja menahan headshot & terpental!',
        floatText: `HELM PECAH! -${dmg}`,
        floatColor: '#93c5fd'
      };
    }
    const dmg = Math.round(PART_BASE_DAMAGE.head * damageMultiplier);
    return {
      dmg,
      armorBroken: null,
      armorBlocked: false,
      appliedDebuff: 'dizzy',
      note: 'HEADSHOT! Lawan Pusing di ronde berikutnya!',
      floatText: `-${dmg} KEPALA!`,
      floatColor: '#f87171'
    };
  }

  if (hitPart === 'torso') {
    let base = PART_BASE_DAMAGE.torso;
    if (targetState.armor.vest > 0) {
      targetState.armor.vest -= 1;
      base = Math.round(base * 0.5);
      const dmg = Math.round(base * damageMultiplier);
      const broke = targetState.armor.vest === 0;
      return {
        dmg,
        armorBroken: broke ? 'vest' : null,
        armorBlocked: true,
        appliedDebuff: null,
        note: broke ? 'Rompi Besi hancur & terpental!' : 'Rompi Besi kurangi 50% damage!',
        floatText: broke ? `ROMPI HANCUR! -${dmg}` : `ROMPI TAHAN! -${dmg}`,
        floatColor: '#93c5fd'
      };
    }
    const dmg = Math.round(base * damageMultiplier);
    return {
      dmg,
      armorBroken: null,
      armorBlocked: false,
      appliedDebuff: null,
      note: 'Tembakan telak ke dada!',
      floatText: `-${dmg} DADA!`,
      floatColor: '#fbbf24'
    };
  }

  if (hitPart === 'arm') {
    const dmg = Math.round(PART_BASE_DAMAGE.arm * damageMultiplier);
    if (targetState.loadout.includes('gauntlet')) {
      return {
        dmg,
        armorBroken: null,
        armorBlocked: true,
        appliedDebuff: null,
        note: 'Sarung Tangan Besi kebal efek gemetar!',
        floatText: `KEBAL GEMETAR! -${dmg}`,
        floatColor: '#93c5fd'
      };
    }
    return {
      dmg,
      armorBroken: null,
      armorBlocked: false,
      appliedDebuff: 'tremble',
      note: 'Tangan Penembak tertembak! (+120ms refleks)',
      floatText: `-${dmg} TANGAN!`,
      floatColor: '#fb923c'
    };
  }

  // Legs / knee
  const dmg = Math.round(PART_BASE_DAMAGE.legs * damageMultiplier);
  if (targetState.loadout.includes('kneepads')) {
    return {
      dmg,
      armorBroken: null,
      armorBlocked: true,
      appliedDebuff: null,
      note: 'Pelindung Lutut kebal efek pincang!',
      floatText: `KEBAL PINCANG! -${dmg}`,
      floatColor: '#93c5fd'
    };
  }
  return {
    dmg,
    armorBroken: null,
    armorBlocked: false,
    appliedDebuff: 'limp',
    note: 'Kaki tertembak! Lawan pincang & berlutut!',
    floatText: `-${dmg} KAKI!`,
    floatColor: '#f472b6'
  };
}

/**
 * Deterministically resolves both shots for a round (identical on host & guest).
 * Returns the full sequence descriptor consumed by the Slow-Mo Director.
 */
export function buildDeterministicRoundPlan({
  pAction,
  eAction,
  playerState,
  enemyState,
  playerChar,
  enemyChar,
  isGuestTieBreaker = false
}) {
  playerChar.root.updateMatrixWorld(true);
  enemyChar.root.updateMatrixWorld(true);

  const pEff = getEffectiveReactionMs(pAction, playerState);
  const eEff = getEffectiveReactionMs(eAction, enemyState);

  let pFires = !pAction.falseStart && !pAction.tooSlowCutoff;
  let eFires = !eAction.falseStart && !eAction.tooSlowCutoff;

  if (pFires && eFires && Math.abs(pEff - eEff) > SIMULTANEOUS_WINDOW_MS) {
    if (pEff < eEff) eFires = false;
    else pFires = false;
  }

  const pAimWorld = enemyChar.root.localToWorld(
    new THREE.Vector3(pAction.aimLocalTarget[0], pAction.aimLocalTarget[1], pAction.aimLocalTarget[2])
  );
  const eAimWorld = playerChar.root.localToWorld(
    new THREE.Vector3(eAction.aimLocalTarget[0], eAction.aimLocalTarget[1], eAction.aimLocalTarget[2])
  );

  const pFireData = computeFiringAnglesAndMuzzle(playerChar, pAimWorld);
  const eFireData = computeFiringAnglesAndMuzzle(enemyChar, eAimWorld);

  const pVerified = pFires
    ? verifySweptBulletTrajectory(pFireData.muzzleWorldPos, pAimWorld, enemyChar, pAction.preferredZone)
    : { hitPart: 'miss', endPoint: pAimWorld.clone(), dir: new THREE.Vector3(0, 0, -1) };

  const eVerified = eFires
    ? verifySweptBulletTrajectory(eFireData.muzzleWorldPos, eAimWorld, playerChar, eAction.preferredZone)
    : { hitPart: 'miss', endPoint: eAimWorld.clone(), dir: new THREE.Vector3(0, 0, 1) };

  const pHeavy = playerState.loadout.includes('heavyslug');
  const eHeavy = enemyState.loadout.includes('heavyslug');

  let isClash = false;
  let isNearMiss = false;
  let clashPoint = null;
  let clashT_P = 0.5;
  let clashT_E = 0.5;
  let nearMissT = 0.5;
  let pMult = 1.0;
  let eMult = 1.0;
  let clashOutcomeText = '';

  if (pFires && eFires) {
    const approach = computeMovingBulletsClosestApproach(
      pFireData.muzzleWorldPos,
      pVerified.endPoint,
      eFireData.muzzleWorldPos,
      eVerified.endPoint
    );
    const threshold = pHeavy || eHeavy ? HEAVY_CLASH_THRESHOLD : BASE_CLASH_THRESHOLD;

    if (approach.inMidAir && approach.minDist <= threshold) {
      isClash = true;
      clashPoint = approach.posA.clone().add(approach.posB).multiplyScalar(0.5);
      clashT_P = approach.tA;
      clashT_E = approach.tB;

      if (pHeavy && !eHeavy) {
        pMult = 0.4;
        eMult = 0;
        clashOutcomeText = '💣 PELURU BERAT KAMU menghancurkan peluru lawan & tembus 40% DMG!';
      } else if (eHeavy && !pHeavy) {
        pMult = 0;
        eMult = 0.4;
        clashOutcomeText = '💣 PELURU BERAT LAWAN menghancurkan pelurumu & tembus 40% DMG!';
      } else {
        pMult = 0;
        eMult = 0;
        clashOutcomeText = '⚡ PELURU BERTABRAKAN! Kedua peluru saling meniadakan!';
      }
    } else if (approach.inMidAir && approach.minDist <= NEAR_MISS_THRESHOLD) {
      isNearMiss = true;
      nearMissT = (approach.tA + approach.tB) * 0.5;
    }
  }

  const nextPDebuffs = { dizzy: false, tremble: false, limp: false };
  const nextEDebuffs = { dizzy: false, tremble: false, limp: false };

  let pHitResult = {
    dmg: 0,
    armorBroken: null,
    armorBlocked: false,
    appliedDebuff: null,
    note: pAction.falseStart ? 'False Start (Macet)' : !pFires ? 'Kalah Cepat!' : 'Meleset!',
    floatText: 'MELESET!',
    floatColor: '#e7e5e4'
  };
  let eHitResult = {
    dmg: 0,
    armorBroken: null,
    armorBlocked: false,
    appliedDebuff: null,
    note: eAction.falseStart ? 'False Start (Macet)' : !eFires ? 'Kalah Cepat!' : 'Meleset!',
    floatText: 'MELESET!',
    floatColor: '#e7e5e4'
  };

  if (pFires && pMult > 0) {
    pHitResult = computeHitOutcome(enemyState, pVerified.hitPart, pMult);
    if (pHitResult.appliedDebuff) nextEDebuffs[pHitResult.appliedDebuff] = true;
  } else if (isClash && pMult === 0) {
    pHitResult.note = 'Dinetralkan saat Clash!';
  }

  if (eFires && eMult > 0) {
    eHitResult = computeHitOutcome(playerState, eVerified.hitPart, eMult);
    if (eHitResult.appliedDebuff) nextPDebuffs[eHitResult.appliedDebuff] = true;
  } else if (isClash && eMult === 0) {
    eHitResult.note = 'Dinetralkan saat Clash!';
  }

  const pShotRec = {
    owner: 'player',
    shooterLabel: 'KAMU',
    accent: 'amber',
    fires: pFires,
    falseStart: pAction.falseStart,
    tooSlowCutoff: Boolean(pAction.tooSlowCutoff),
    effMs: pEff,
    heavy: pHeavy,
    mult: pMult,
    fireData: pFireData,
    verified: pVerified,
    hitResult: pHitResult,
    shooterChar: playerChar,
    targetChar: enemyChar,
    shooterState: playerState,
    targetState: enemyState,
    clashT: clashT_P
  };

  const eShotRec = {
    owner: 'enemy',
    shooterLabel: 'LAWAN',
    accent: 'red',
    fires: eFires,
    falseStart: eAction.falseStart,
    tooSlowCutoff: Boolean(eAction.tooSlowCutoff),
    effMs: eEff,
    heavy: eHeavy,
    mult: eMult,
    fireData: eFireData,
    verified: eVerified,
    hitResult: eHitResult,
    shooterChar: enemyChar,
    targetChar: playerChar,
    shooterState: enemyState,
    targetState: playerState,
    clashT: clashT_E
  };

  let playerGoesFirst = true;
  if (pEff !== eEff) {
    playerGoesFirst = pEff < eEff;
  } else if (isGuestTieBreaker) {
    playerGoesFirst = false;
  }

  return {
    pShot: pShotRec,
    eShot: eShotRec,
    orderedShots: playerGoesFirst ? [pShotRec, eShotRec] : [eShotRec, pShotRec],
    isClash,
    isNearMiss,
    nearMissT,
    clashPoint,
    clashOutcomeText,
    nextPDebuffs,
    nextEDebuffs
  };
}
