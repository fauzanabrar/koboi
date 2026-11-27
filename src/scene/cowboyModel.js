/**
 * Articulated low-poly cowboy 3D rig, armor attachments, hitboxes,
 * aiming angle solver, and state-driven pose animation.
 */
import { DRAW_GRAB_MOMENT, DRAW_FIRE_MOMENT } from '../config/constants.js';
import { flatMat } from './materials.js';
import { spawnSmokePuff } from './vfx.js';

function createRevolverMesh(steelMat, darkSteelMat, woodMat) {
  const group = new THREE.Group();

  const grip = new THREE.Mesh(new THREE.BoxGeometry(0.075, 0.19, 0.10), woodMat);
  grip.position.set(0, -0.05, -0.03);
  grip.rotation.x = 0.36;

  const frame = new THREE.Mesh(new THREE.BoxGeometry(0.085, 0.12, 0.20), darkSteelMat);
  frame.position.set(0, 0.05, 0.06);

  const cyl = new THREE.Mesh(new THREE.CylinderGeometry(0.052, 0.052, 0.12, 6), steelMat);
  cyl.rotation.x = Math.PI / 2;
  cyl.position.set(0, 0.06, 0.07);

  const barrel = new THREE.Mesh(new THREE.CylinderGeometry(0.032, 0.036, 0.40, 6), steelMat);
  barrel.rotation.x = Math.PI / 2;
  barrel.position.set(0, 0.08, 0.32);

  const sight = new THREE.Mesh(new THREE.BoxGeometry(0.02, 0.04, 0.04), darkSteelMat);
  sight.position.set(0, 0.115, 0.49);

  const muzzlePoint = new THREE.Object3D();
  muzzlePoint.position.set(0, 0.08, 0.56);

  group.add(grip, frame, cyl, barrel, sight, muzzlePoint);
  group.userData.muzzlePoint = muzzlePoint;
  return group;
}

function createLegMesh(xOffset, pantsMat, bootMat) {
  const leg = new THREE.Group();
  leg.position.set(xOffset, 0, 0);

  const thigh = new THREE.Mesh(new THREE.BoxGeometry(0.27, 0.82, 0.29), pantsMat);
  thigh.position.y = -0.41;
  thigh.castShadow = true;

  const boot = new THREE.Mesh(new THREE.BoxGeometry(0.29, 0.25, 0.44), bootMat);
  boot.position.set(0, -0.80, 0.07);
  boot.castShadow = true;

  leg.add(thigh, boot);
  return leg;
}

function createArmMesh(xOffset, shirtMat, skinMat) {
  const shoulder = new THREE.Group();
  shoulder.position.set(xOffset, 0.80, 0);

  const upper = new THREE.Mesh(new THREE.BoxGeometry(0.23, 0.38, 0.23), shirtMat);
  upper.position.y = -0.17;
  upper.castShadow = true;
  shoulder.add(upper);

  const elbow = new THREE.Group();
  elbow.position.set(0, -0.35, 0);
  shoulder.add(elbow);

  const forearm = new THREE.Mesh(new THREE.BoxGeometry(0.20, 0.32, 0.20), shirtMat);
  forearm.position.y = -0.14;
  forearm.castShadow = true;

  const hand = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.18, 0.18), skinMat);
  hand.position.y = -0.32;
  elbow.add(forearm, hand);

  return { shoulder, elbow };
}

/** Builds an articulated cowboy with gapless overlapping hitboxes and hip holster. */
export function createLowPolyCowboy(cfg) {
  const root = new THREE.Group();
  const hipPivot = new THREE.Group();
  hipPivot.position.set(0, 0.92, 0);
  root.add(hipPivot);

  const skinMat = flatMat(0xf1c29b, { roughness: 0.78 });
  const shirtMat = flatMat(cfg.shirtColor);
  const scarfMat = flatMat(cfg.scarfColor);
  const hatMat = flatMat(cfg.hatColor);
  const pantsMat = flatMat(cfg.pantsColor);
  const bootMat = flatMat(0x2e1a10);
  const leatherMat = flatMat(0x522b14, { roughness: 0.88 });
  const woodMat = flatMat(0x6b3f23);
  const steelMat = flatMat(0x94a3b8, { roughness: 0.32, metalness: 0.78 });
  const darkSteelMat = flatMat(0x475569, { roughness: 0.38, metalness: 0.72 });
  const goldTrimMat = flatMat(0xf59e0b, { roughness: 0.28, metalness: 0.82 });

  const hitboxes = [];
  const hitboxesByZone = { head: [], torso: [], arm: [], legs: [] };

  const addHitbox = (parent, hitZone, size, offset) => {
    const hb = new THREE.Mesh(
      new THREE.BoxGeometry(size[0], size[1], size[2]),
      new THREE.MeshBasicMaterial({ visible: false, side: THREE.DoubleSide })
    );
    hb.position.set(offset[0], offset[1], offset[2]);
    hb.userData = { owner: cfg.owner, hitZone };
    parent.add(hb);
    hitboxes.push(hb);
    hitboxesByZone[hitZone].push(hb);
    return hb;
  };

  // 1. Legs & knee pads
  const legsGroup = new THREE.Group();
  hipPivot.add(legsGroup);

  const leftLeg = createLegMesh(0.21, pantsMat, bootMat);
  const rightLeg = createLegMesh(-0.21, pantsMat, bootMat);
  legsGroup.add(leftLeg, rightLeg);

  const kneePadsGroup = new THREE.Group();
  [-0.21, 0.21].forEach((lx) => {
    const pad = new THREE.Mesh(new THREE.BoxGeometry(0.33, 0.29, 0.35), steelMat);
    pad.position.set(lx, -0.44, 0.05);
    const rivet = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.14, 0.39), goldTrimMat);
    rivet.position.set(lx, -0.44, 0.06);
    kneePadsGroup.add(pad, rivet);
  });
  kneePadsGroup.visible = false;
  legsGroup.add(kneePadsGroup);

  addHitbox(leftLeg, 'legs', [0.42, 0.96, 0.56], [0, -0.46, 0.04]);
  addHitbox(rightLeg, 'legs', [0.42, 0.96, 0.56], [0, -0.46, 0.04]);
  addHitbox(legsGroup, 'legs', [0.84, 0.96, 0.56], [0, -0.46, 0.04]);

  // 2. Leather hip holster
  const holsterGroup = new THREE.Group();
  holsterGroup.position.set(-0.44, -0.06, 0.06);
  hipPivot.add(holsterGroup);

  const hPouch = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.38, 0.22), leatherMat);
  hPouch.position.set(0, -0.10, 0);
  hPouch.rotation.x = 0.14;
  const hStrap = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.07, 0.32), leatherMat);
  hStrap.position.set(0.14, -0.22, -0.04);
  const hBuckle = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.09, 0.10), goldTrimMat);
  hBuckle.position.set(-0.08, -0.22, 0.04);
  holsterGroup.add(hPouch, hStrap, hBuckle);

  const holsteredGun = createRevolverMesh(steelMat, darkSteelMat, woodMat);
  holsteredGun.position.set(0, 0.02, 0.02);
  holsteredGun.rotation.set(Math.PI / 2 + 0.18, 0, 0);
  holsterGroup.add(holsteredGun);

  // 3. Torso & iron vest
  const torsoPivot = new THREE.Group();
  torsoPivot.position.set(0, 0.02, 0);
  hipPivot.add(torsoPivot);

  const hipsMesh = new THREE.Mesh(new THREE.BoxGeometry(0.76, 0.24, 0.44), pantsMat);
  hipsMesh.position.y = 0.04;
  const chest = new THREE.Mesh(new THREE.BoxGeometry(0.78, 0.84, 0.44), shirtMat);
  chest.position.y = 0.48;
  chest.castShadow = true;
  torsoPivot.add(hipsMesh, chest);

  const belt = new THREE.Mesh(new THREE.BoxGeometry(0.82, 0.15, 0.48), bootMat);
  belt.position.y = 0.08;
  const buckle = new THREE.Mesh(new THREE.BoxGeometry(0.19, 0.16, 0.51), goldTrimMat);
  buckle.position.y = 0.08;
  const scarf = new THREE.Mesh(new THREE.ConeGeometry(0.35, 0.38, 4), scarfMat);
  scarf.position.set(0, 0.80, 0.16);
  scarf.rotation.x = Math.PI;
  scarf.rotation.y = Math.PI / 4;
  torsoPivot.add(belt, buckle, scarf);

  const vestGroup = new THREE.Group();
  const vFront = new THREE.Mesh(new THREE.BoxGeometry(0.86, 0.72, 0.52), steelMat);
  vFront.position.y = 0.47;
  const vTrim = new THREE.Mesh(new THREE.BoxGeometry(0.88, 0.12, 0.55), darkSteelMat);
  vTrim.position.y = 0.23;
  const vBadge = new THREE.Mesh(new THREE.OctahedronGeometry(0.11, 0), goldTrimMat);
  vBadge.position.set(0.22, 0.63, 0.27);
  vestGroup.add(vFront, vTrim, vBadge);
  vestGroup.visible = false;
  torsoPivot.add(vestGroup);

  // Preview-only heavy ammo bandolier (shown only on player during Loadout)
  const heavyAmmoGroup = new THREE.Group();
  const redSlugMat = flatMat(0xef4444, { roughness: 0.35, metalness: 0.4, emissive: 0x7f1d1d, emissiveIntensity: 0.35 });
  for (let i = -2; i <= 2; i++) {
    const shell = new THREE.Mesh(new THREE.CylinderGeometry(0.042, 0.045, 0.19, 6), goldTrimMat);
    shell.position.set(i * 0.13, 0.18, 0.28);
    const tip = new THREE.Mesh(new THREE.ConeGeometry(0.042, 0.09, 6), redSlugMat);
    tip.position.set(i * 0.13, 0.31, 0.28);
    heavyAmmoGroup.add(shell, tip);
  }
  heavyAmmoGroup.visible = false;
  torsoPivot.add(heavyAmmoGroup);

  const torsoHitbox = addHitbox(torsoPivot, 'torso', [0.94, 1.00, 0.62], [0, 0.46, 0]);

  // 4. Head, cowboy hat & steel helmet
  const headPivot = new THREE.Group();
  headPivot.position.set(0, 0.92, 0);
  torsoPivot.add(headPivot);

  const neckMesh = new THREE.Mesh(new THREE.CylinderGeometry(0.13, 0.15, 0.14, 6), skinMat);
  neckMesh.position.y = 0.04;
  const headMesh = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.48, 0.46), skinMat);
  headMesh.position.y = 0.28;
  headMesh.castShadow = true;
  headPivot.add(neckMesh, headMesh);

  const eyeMat = flatMat(0x111827);
  const eyeL = new THREE.Mesh(new THREE.BoxGeometry(0.07, 0.07, 0.04), eyeMat);
  eyeL.position.set(0.11, 0.32, 0.235);
  const eyeR = new THREE.Mesh(new THREE.BoxGeometry(0.07, 0.07, 0.04), eyeMat);
  eyeR.position.set(-0.11, 0.32, 0.235);
  const mustache = new THREE.Mesh(new THREE.BoxGeometry(0.27, 0.06, 0.06), hatMat);
  mustache.position.set(0, 0.18, 0.24);
  headPivot.add(eyeL, eyeR, mustache);

  const hatGroup = new THREE.Group();
  const hatBrim = new THREE.Mesh(new THREE.CylinderGeometry(0.56, 0.58, 0.06, 8), hatMat);
  hatBrim.position.y = 0.53;
  hatBrim.castShadow = true;
  const hatCrown = new THREE.Mesh(new THREE.CylinderGeometry(0.25, 0.32, 0.28, 7), hatMat);
  hatCrown.position.y = 0.68;
  const hatBand = new THREE.Mesh(new THREE.CylinderGeometry(0.325, 0.325, 0.06, 7), goldTrimMat);
  hatBand.position.y = 0.57;
  hatGroup.add(hatBrim, hatCrown, hatBand);
  headPivot.add(hatGroup);

  const helmetGroup = new THREE.Group();
  const hDome = new THREE.Mesh(new THREE.DodecahedronGeometry(0.36, 0), steelMat);
  hDome.position.y = 0.50;
  hDome.scale.set(1.05, 0.85, 1.08);
  const hVisor = new THREE.Mesh(new THREE.BoxGeometry(0.62, 0.11, 0.62), darkSteelMat);
  hVisor.position.set(0, 0.44, 0.06);
  const hCrest = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.14, 0.52), goldTrimMat);
  hCrest.position.set(0, 0.70, 0);
  helmetGroup.add(hDome, hVisor, hCrest);
  helmetGroup.visible = false;
  headPivot.add(helmetGroup);

  addHitbox(headPivot, 'head', [0.66, 0.70, 0.66], [0, 0.32, 0]);

  // 5. Right shooting arm + iron gauntlet + drawn revolver
  const { shoulder: rightShoulder, elbow: rightElbow } = createArmMesh(-0.48, shirtMat, skinMat);
  torsoPivot.add(rightShoulder);

  const gauntletGroup = new THREE.Group();
  const gBrace = new THREE.Mesh(new THREE.BoxGeometry(0.29, 0.34, 0.29), steelMat);
  gBrace.position.y = -0.17;
  const gRim = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.08, 0.32), goldTrimMat);
  gRim.position.y = -0.04;
  const gFist = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.21, 0.24), darkSteelMat);
  gFist.position.y = -0.33;
  const gKnuckle = new THREE.Mesh(new THREE.BoxGeometry(0.26, 0.07, 0.26), goldTrimMat);
  gKnuckle.position.y = -0.36;
  gauntletGroup.add(gBrace, gRim, gFist, gKnuckle);
  gauntletGroup.visible = false;
  rightElbow.add(gauntletGroup);

  const handGun = createRevolverMesh(steelMat, darkSteelMat, woodMat);
  handGun.position.set(0, -0.36, 0.12);
  handGun.rotation.set(Math.PI / 2, 0, 0);
  handGun.visible = false;
  rightElbow.add(handGun);

  addHitbox(rightShoulder, 'arm', [0.38, 0.48, 0.40], [0, -0.18, 0]);
  addHitbox(rightElbow, 'arm', [0.40, 0.56, 0.54], [0, -0.24, 0.12]);

  // 6. Left arm (counts as torso hitbox so shoulders never tunnel)
  const { shoulder: leftShoulder, elbow: leftElbow } = createArmMesh(0.48, shirtMat, skinMat);
  torsoPivot.add(leftShoulder);

  addHitbox(leftShoulder, 'torso', [0.36, 0.46, 0.38], [0, -0.18, 0]);
  addHitbox(leftElbow, 'torso', [0.34, 0.44, 0.36], [0, -0.20, 0]);

  return {
    owner: cfg.owner,
    root,
    hipPivot,
    legsGroup,
    leftLeg,
    rightLeg,
    holsterGroup,
    holsteredGun,
    torsoPivot,
    headPivot,
    hatGroup,
    rightShoulder,
    rightElbow,
    leftShoulder,
    leftElbow,
    handGun,
    muzzlePoint: handGun.userData.muzzlePoint,
    armorVisuals: {
      helmet: helmetGroup,
      vest: vestGroup,
      gauntlet: gauntletGroup,
      kneepads: kneePadsGroup,
      heavyslug: heavyAmmoGroup
    },
    torsoHitbox,
    hitboxes,
    hitboxesByZone,
    anim: {
      state: 'READY_HOLSTER',
      timer: 0,
      kneeling: false,
      sideways: false,
      aimPitch: 0,
      aimYaw: 0,
      recoil: 0,
      deadProgress: 0,
      smokeCooldown: 0,
      breathOffset: Math.random() * Math.PI * 2
    }
  };
}

/** Toggles 3D armor meshes, angled stance hitbox, and kneeling state from combatant data. */
export function applyCharacterVisualLoadout(charObj, stateObj, isLoadoutPreview = false) {
  const hasHelmet = stateObj.armor.helmet > 0;
  const hasVest = stateObj.armor.vest > 0;
  const hasGauntlet = stateObj.loadout.includes('gauntlet');
  const hasKneePads = stateObj.loadout.includes('kneepads');
  const hasHeavySlug = stateObj.loadout.includes('heavyslug');

  charObj.armorVisuals.helmet.visible = hasHelmet;
  charObj.hatGroup.visible = !hasHelmet;
  charObj.armorVisuals.vest.visible = hasVest;
  charObj.armorVisuals.gauntlet.visible = hasGauntlet;
  charObj.armorVisuals.kneepads.visible = hasKneePads;
  if (charObj.armorVisuals.heavyslug) {
    charObj.armorVisuals.heavyslug.visible = isLoadoutPreview && hasHeavySlug;
  }

  charObj.anim.sideways = hasKneePads;
  // -15% narrower chest hitbox when wearing Knee Pads
  charObj.torsoHitbox.scale.x = hasKneePads ? 0.85 : 1.0;
  charObj.anim.kneeling = !!stateObj.debuffs.limp;
}

export function setCowboyAnimState(charObj, newState, opts = {}) {
  charObj.anim.state = newState;
  charObj.anim.timer = 0;
  if (opts.aimPitch !== undefined) charObj.anim.aimPitch = opts.aimPitch;
  if (opts.aimYaw !== undefined) charObj.anim.aimYaw = opts.aimYaw;

  if (newState === 'READY_HOLSTER') {
    charObj.holsteredGun.visible = true;
    charObj.handGun.visible = false;
    charObj.anim.recoil = 0;
    charObj.anim.deadProgress = 0;
  } else if (newState === 'JAMMED') {
    charObj.holsteredGun.visible = false;
    charObj.handGun.visible = true;
  }
}

/**
 * Temporarily poses the cowboy at full extension to read the exact muzzle world position,
 * then restores the current pose without modifying visual state.
 */
export function computeFiringAnglesAndMuzzle(charObj, targetWorldPos) {
  const saved = {
    hipY: charObj.hipPivot.position.y,
    hipRotX: charObj.hipPivot.rotation.x,
    torsoRotX: charObj.torsoPivot.rotation.x,
    torsoRotY: charObj.torsoPivot.rotation.y,
    rsRot: charObj.rightShoulder.rotation.clone(),
    reRot: charObj.rightElbow.rotation.clone(),
    handVis: charObj.handGun.visible
  };

  charObj.root.updateMatrixWorld(true);
  const localTarget = charObj.root.worldToLocal(targetWorldPos.clone());
  const shoulderApproxY = (charObj.anim.kneeling ? 0.56 : 0.90) + 0.82;
  const dx = localTarget.x - (-0.20);
  const dy = localTarget.y - shoulderApproxY;
  const dz = Math.max(1.5, localTarget.z);

  const aimYaw = THREE.MathUtils.clamp(Math.atan2(dx, dz), -0.45, 0.45);
  const aimPitch = THREE.MathUtils.clamp(Math.atan2(dy, dz), -0.35, 0.35);

  charObj.hipPivot.position.y = charObj.anim.kneeling ? 0.56 : 0.90;
  charObj.hipPivot.rotation.x = 0;
  charObj.torsoPivot.rotation.x = 0.04;
  charObj.torsoPivot.rotation.y = 0.32;
  charObj.rightShoulder.rotation.set(-Math.PI / 2 - aimPitch, aimYaw - 0.14, 0.05);
  charObj.rightElbow.rotation.set(0, 0, 0);
  charObj.handGun.visible = true;

  charObj.root.updateMatrixWorld(true);
  const muzzleWorldPos = new THREE.Vector3();
  charObj.muzzlePoint.getWorldPosition(muzzleWorldPos);

  charObj.hipPivot.position.y = saved.hipY;
  charObj.hipPivot.rotation.x = saved.hipRotX;
  charObj.torsoPivot.rotation.x = saved.torsoRotX;
  charObj.torsoPivot.rotation.y = saved.torsoRotY;
  charObj.rightShoulder.rotation.copy(saved.rsRot);
  charObj.rightElbow.rotation.copy(saved.reRot);
  charObj.handGun.visible = saved.handVis;
  charObj.root.updateMatrixWorld(true);

  return { aimPitch, aimYaw, muzzleWorldPos };
}

/* ---------- Per-State Pose Animators ---------- */

function animateDeadPose(charObj, dt, baseHipY) {
  const a = charObj.anim;
  a.deadProgress = Math.min(1, a.deadProgress + dt * 2.8);
  const eased = 1 - Math.pow(1 - a.deadProgress, 3);
  charObj.hipPivot.rotation.x = -eased * (Math.PI / 2);
  charObj.hipPivot.position.y = THREE.MathUtils.lerp(baseHipY, 0.24, eased);
  charObj.rightShoulder.rotation.x = THREE.MathUtils.lerp(charObj.rightShoulder.rotation.x, -0.3, Math.min(1, dt * 8));
  charObj.leftShoulder.rotation.z = THREE.MathUtils.lerp(charObj.leftShoulder.rotation.z, 0.55, Math.min(1, dt * 8));
}

function animateReadyHolsterPose(charObj, dt, realTime, baseHipY, baseSideY) {
  const a = charObj.anim;
  const breath = Math.sin(realTime * 2.6 + a.breathOffset) * 0.015;
  const twitch = Math.sin(realTime * 11.5 + a.breathOffset) * 0.025 + Math.sin(realTime * 23) * 0.012;

  charObj.holsteredGun.visible = true;
  charObj.handGun.visible = false;

  charObj.hipPivot.position.y = THREE.MathUtils.lerp(charObj.hipPivot.position.y, baseHipY - 0.04 + breath * 0.5, Math.min(1, dt * 10));
  charObj.torsoPivot.rotation.x = THREE.MathUtils.lerp(charObj.torsoPivot.rotation.x, 0.09, Math.min(1, dt * 10));
  charObj.torsoPivot.rotation.y = THREE.MathUtils.lerp(charObj.torsoPivot.rotation.y, baseSideY, Math.min(1, dt * 10));
  charObj.headPivot.rotation.y = THREE.MathUtils.lerp(charObj.headPivot.rotation.y, -baseSideY * 0.85, Math.min(1, dt * 10));
  charObj.headPivot.rotation.x = THREE.MathUtils.lerp(charObj.headPivot.rotation.x, -0.05, Math.min(1, dt * 10));

  charObj.rightShoulder.rotation.set(
    THREE.MathUtils.lerp(charObj.rightShoulder.rotation.x, 0.22 + twitch, Math.min(1, dt * 12)),
    THREE.MathUtils.lerp(charObj.rightShoulder.rotation.y, -0.10, Math.min(1, dt * 12)),
    THREE.MathUtils.lerp(charObj.rightShoulder.rotation.z, -0.22 - twitch * 0.6, Math.min(1, dt * 12))
  );
  charObj.rightElbow.rotation.set(
    THREE.MathUtils.lerp(charObj.rightElbow.rotation.x, -0.78 + twitch * 1.4, Math.min(1, dt * 12)),
    0,
    THREE.MathUtils.lerp(charObj.rightElbow.rotation.z, 0.25, Math.min(1, dt * 12))
  );

  charObj.leftShoulder.rotation.set(0.10, 0, 0.22);
  charObj.leftElbow.rotation.set(-0.35, 0, -0.10);
}

function animateDrawAndFirePose(charObj, dt, realDt, baseHipY, baseSideY) {
  const a = charObj.anim;
  const t = a.timer;

  if (t < DRAW_GRAB_MOMENT) {
    const p = t / DRAW_GRAB_MOMENT;
    charObj.holsteredGun.visible = true;
    charObj.handGun.visible = false;
    charObj.hipPivot.position.y = baseHipY - 0.04 - p * 0.07;
    charObj.torsoPivot.rotation.x = 0.09 + p * 0.08;
    charObj.torsoPivot.rotation.y = THREE.MathUtils.lerp(baseSideY, 0.24, p);
    charObj.rightShoulder.rotation.set(0.22 + p * 0.14, -0.10, -0.22 + p * 0.15);
    charObj.rightElbow.rotation.set(-0.78 + p * 0.55, 0, 0.25 - p * 0.15);
    return;
  }

  if (t < DRAW_FIRE_MOMENT) {
    const rawP = (t - DRAW_GRAB_MOMENT) / (DRAW_FIRE_MOMENT - DRAW_GRAB_MOMENT);
    const p = 1 - Math.pow(1 - rawP, 3);
    charObj.holsteredGun.visible = false;
    charObj.handGun.visible = true;

    charObj.hipPivot.position.y = THREE.MathUtils.lerp(baseHipY - 0.11, baseHipY - 0.02, p);
    charObj.torsoPivot.rotation.x = THREE.MathUtils.lerp(0.17, 0.04, p);
    charObj.torsoPivot.rotation.y = THREE.MathUtils.lerp(0.24, 0.32, p);
    charObj.headPivot.rotation.y = THREE.MathUtils.lerp(-0.20, -0.30, p);

    const targetShX = -Math.PI / 2 - a.aimPitch;
    const targetShY = a.aimYaw - 0.14;
    charObj.rightShoulder.rotation.set(
      THREE.MathUtils.lerp(0.36, targetShX, p),
      THREE.MathUtils.lerp(-0.10, targetShY, p),
      THREE.MathUtils.lerp(-0.07, 0.05, p)
    );
    charObj.rightElbow.rotation.set(THREE.MathUtils.lerp(-0.23, 0, p), 0, THREE.MathUtils.lerp(0.10, 0, p));

    charObj.leftShoulder.rotation.set(THREE.MathUtils.lerp(0.1, 0.45, p), 0, THREE.MathUtils.lerp(0.22, 0.58, p));
    charObj.leftElbow.rotation.set(THREE.MathUtils.lerp(-0.35, -0.55, p), 0, 0);
    return;
  }

  // Follow-through recoil & smoking barrel
  charObj.holsteredGun.visible = false;
  charObj.handGun.visible = true;
  a.recoil = Math.max(0, a.recoil - dt * 5.2);

  const kick = a.recoil * 0.55;
  charObj.hipPivot.position.y = THREE.MathUtils.lerp(charObj.hipPivot.position.y, baseHipY - 0.02, Math.min(1, dt * 8));
  charObj.torsoPivot.rotation.x = 0.04 - kick * 0.18;
  charObj.torsoPivot.rotation.y = 0.32;
  charObj.headPivot.rotation.y = -0.30;

  charObj.rightShoulder.rotation.set(-Math.PI / 2 - a.aimPitch - kick * 0.65, a.aimYaw - 0.14, 0.05);
  charObj.rightElbow.rotation.set(-kick * 0.55, 0, 0);

  a.smokeCooldown -= realDt;
  if (a.timer < 2.6 && a.smokeCooldown <= 0) {
    a.smokeCooldown = 0.15;
    const mPos = new THREE.Vector3();
    charObj.muzzlePoint.getWorldPosition(mPos);
    spawnSmokePuff(mPos, 1, 0.07);
  }
}

function animateTooSlowPose(charObj, dt) {
  if (charObj.anim.timer < 0.12) {
    const p = charObj.anim.timer / 0.12;
    charObj.holsteredGun.visible = true;
    charObj.handGun.visible = false;
    charObj.rightShoulder.rotation.set(0.28, -0.05, -0.12);
    charObj.rightElbow.rotation.set(-0.45 - p * 0.2, 0, 0.15);
  } else {
    charObj.torsoPivot.rotation.x = THREE.MathUtils.lerp(charObj.torsoPivot.rotation.x, -0.32, Math.min(1, dt * 12));
    charObj.rightShoulder.rotation.x = THREE.MathUtils.lerp(charObj.rightShoulder.rotation.x, -0.45, Math.min(1, dt * 10));
    charObj.rightElbow.rotation.x = THREE.MathUtils.lerp(charObj.rightElbow.rotation.x, -0.95, Math.min(1, dt * 10));
    charObj.leftShoulder.rotation.z = THREE.MathUtils.lerp(charObj.leftShoulder.rotation.z, 0.68, Math.min(1, dt * 10));
  }
}

function animateJammedPose(charObj) {
  const t = charObj.anim.timer;
  charObj.holsteredGun.visible = false;
  charObj.handGun.visible = true;
  const shake = Math.sin(t * 38) * 0.22 * Math.max(0, 1 - t * 0.8);
  charObj.torsoPivot.rotation.x = 0.14;
  charObj.headPivot.rotation.x = 0.32;
  charObj.rightShoulder.rotation.set(-0.75, 0.18 + shake, -0.15);
  charObj.rightElbow.rotation.set(-0.65, shake * 1.2, 0.2);
  charObj.leftShoulder.rotation.set(-0.45, -0.3, 0.15);
}

function animateFlinchPose(charObj, dt) {
  charObj.torsoPivot.rotation.x = THREE.MathUtils.lerp(charObj.torsoPivot.rotation.x, -0.40, Math.min(1, dt * 14));
  charObj.headPivot.rotation.x = THREE.MathUtils.lerp(charObj.headPivot.rotation.x, -0.25, Math.min(1, dt * 12));
  charObj.rightShoulder.rotation.x = THREE.MathUtils.lerp(charObj.rightShoulder.rotation.x, -0.35, Math.min(1, dt * 10));
  charObj.leftShoulder.rotation.z = THREE.MathUtils.lerp(charObj.leftShoulder.rotation.z, 0.72, Math.min(1, dt * 12));
}

export function updateCharacterAnimation(charObj, dt, realDt, realTime) {
  const a = charObj.anim;
  a.timer += realDt;

  const baseHipY = a.kneeling ? 0.56 : 0.92;
  const baseLegRot = a.kneeling ? 0.68 : 0.10;
  const baseSideY = a.sideways ? 0.34 : 0.15;

  charObj.leftLeg.rotation.x = THREE.MathUtils.lerp(charObj.leftLeg.rotation.x, baseLegRot, Math.min(1, dt * 10));
  charObj.rightLeg.rotation.x = THREE.MathUtils.lerp(
    charObj.rightLeg.rotation.x,
    a.kneeling ? -0.58 : -0.06,
    Math.min(1, dt * 10)
  );

  if (a.state === 'DEAD') {
    animateDeadPose(charObj, dt, baseHipY);
    return;
  }

  charObj.hipPivot.rotation.x = THREE.MathUtils.lerp(charObj.hipPivot.rotation.x, 0, Math.min(1, dt * 10));

  switch (a.state) {
    case 'READY_HOLSTER':
      animateReadyHolsterPose(charObj, dt, realTime, baseHipY, baseSideY);
      break;
    case 'DRAW_AND_FIRE':
      animateDrawAndFirePose(charObj, dt, realDt, baseHipY, baseSideY);
      break;
    case 'TOO_SLOW':
      animateTooSlowPose(charObj, dt);
      break;
    case 'JAMMED':
      animateJammedPose(charObj);
      break;
    case 'FLINCH':
      animateFlinchPose(charObj, dt);
      break;
    default:
      break;
  }
}
