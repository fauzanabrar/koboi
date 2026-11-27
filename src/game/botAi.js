/**
 * Bot AI opponent logic: picks random 2-item loadouts and generates reaction times
 * and body-part aim coordinates based on difficulty and active debuffs.
 */
import { ITEMS_CATALOG, DIFFICULTY_CFG } from '../config/constants.js';

export function pickBotLoadout() {
  const pool = ITEMS_CATALOG.map((i) => i.id);
  const chosen = [];
  while (chosen.length < 2) {
    const pick = pool.splice(Math.floor(Math.random() * pool.length), 1)[0];
    chosen.push(pick);
  }
  return chosen;
}

function getWorldCenterOfHitZone(charObj, zone) {
  charObj.root.updateMatrixWorld(true);
  const list = charObj.hitboxesByZone[zone];
  if (!list || list.length === 0) {
    return new THREE.Vector3(charObj.root.position.x, 1.35, charObj.root.position.z);
  }
  const mesh = zone === 'legs' ? list[list.length - 1] : list[0];
  const box = new THREE.Box3().setFromObject(mesh);
  const center = new THREE.Vector3();
  box.getCenter(center);
  return center;
}

export function generateBotShot(difficulty, playerState, enemyState, playerChar) {
  const cfg = DIFFICULTY_CFG[difficulty];

  if (difficulty === 'pemula' && Math.random() < 0.10) {
    return {
      reactionMs: 9999,
      preferredZone: 'miss',
      aimLocalTarget: [0, 0.5, 0],
      falseStart: true
    };
  }

  const rawMs = Math.round(cfg.minMs + Math.random() * (cfg.maxMs - cfg.minMs));

  let targetZone = 'torso';
  const roll = Math.random();
  if (roll < cfg.missChance) {
    targetZone = 'miss';
  } else if (
    roll < cfg.missChance + cfg.headChance &&
    (difficulty === 'pemula' || playerState.armor.helmet === 0 || Math.random() < 0.35)
  ) {
    targetZone = 'head';
  } else {
    const pool = ['torso', 'arm', 'legs', 'legs', 'arm'];
    if (playerState.armor.vest === 0) pool.push('torso', 'torso');
    if (playerState.armor.helmet === 0 && difficulty === 'legenda') pool.push('head');
    targetZone = pool[Math.floor(Math.random() * pool.length)];
  }

  let aimWorld;
  const spread =
    cfg.spread * (enemyState.debuffs.dizzy ? 2.3 : 1.0) * (enemyState.debuffs.tremble ? 1.45 : 1.0);

  if (targetZone === 'miss') {
    const side = Math.random() < 0.5 ? -1 : 1;
    aimWorld = new THREE.Vector3(
      side * (0.95 + Math.random() * 0.8),
      0.9 + Math.random() * 1.1,
      playerChar.root.position.z
    );
  } else {
    aimWorld = getWorldCenterOfHitZone(playerChar, targetZone);
    aimWorld.x += (Math.random() - 0.5) * spread * 1.35;
    aimWorld.y += (Math.random() - 0.5) * spread * 1.15;
  }

  playerChar.root.updateMatrixWorld(true);
  const aimLocal = playerChar.root.worldToLocal(aimWorld.clone());

  return {
    reactionMs: rawMs,
    preferredZone: targetZone,
    aimLocalTarget: [
      Number(aimLocal.x.toFixed(3)),
      Number(aimLocal.y.toFixed(3)),
      Number(aimLocal.z.toFixed(3))
    ],
    falseStart: false
  };
}
