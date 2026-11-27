/**
 * Ballistics math: swept raycast hit detection, 3D moving-bullet closest approach
 * (for mid-air Bullet Clash), and smooth camera tracking curves.
 */

const bulletRaycaster = new THREE.Raycaster();

/**
 * Verifies where a bullet fired from `muzzlePos` toward `aimWorldPos` actually lands
 * on `targetChar`'s hitboxes, including a slight inward nudge on grazed edges.
 */
export function verifySweptBulletTrajectory(muzzlePos, aimWorldPos, targetChar, preferredZoneIfGrazed = null) {
  targetChar.root.updateMatrixWorld(true);

  const dir = new THREE.Vector3().subVectors(aimWorldPos, muzzlePos);
  if (dir.lengthSq() < 1e-6) {
    dir.set(0, 0, targetChar.owner === 'enemy' ? -1 : 1);
  }
  dir.normalize();

  bulletRaycaster.set(muzzlePos, dir);
  bulletRaycaster.near = 0.05;
  bulletRaycaster.far = 22.0;

  let hits = bulletRaycaster.intersectObjects(targetChar.hitboxes, false);

  if (hits.length === 0 && preferredZoneIfGrazed && preferredZoneIfGrazed !== 'miss') {
    const inwardTarget = aimWorldPos.clone().lerp(
      new THREE.Vector3(targetChar.root.position.x, aimWorldPos.y, targetChar.root.position.z),
      0.18
    );
    const dir2 = new THREE.Vector3().subVectors(inwardTarget, muzzlePos).normalize();
    bulletRaycaster.set(muzzlePos, dir2);
    hits = bulletRaycaster.intersectObjects(targetChar.hitboxes, false);
  }

  if (hits.length > 0) {
    const hit = hits[0];
    return {
      hitPart: hit.object.userData.hitZone,
      endPoint: hit.point.clone(),
      dir: new THREE.Vector3().subVectors(hit.point, muzzlePos).normalize()
    };
  }

  // Missed: trace out to ground or far arena edge
  let missDist = 14.2;
  if (dir.y < -0.01) {
    const tGround = (0.05 - muzzlePos.y) / dir.y;
    if (tGround > 0.5 && tGround < missDist) missDist = tGround;
  }

  return {
    hitPart: 'miss',
    endPoint: muzzlePos.clone().addScaledVector(dir, missDist),
    dir
  };
}

/**
 * Finds the minimum 3D distance between two simultaneously flying bullets over time
 * to determine whether they collide mid-air (Bullet Clash) or pass closely (Near Miss).
 */
export function computeMovingBulletsClosestApproach(startA, endA, startB, endB, speed = 34.0) {
  const vecA = new THREE.Vector3().subVectors(endA, startA);
  const vecB = new THREE.Vector3().subVectors(endB, startB);
  const lenA = Math.max(0.01, vecA.length());
  const lenB = Math.max(0.01, vecB.length());
  const velA = vecA.clone().normalize().multiplyScalar(speed);
  const velB = vecB.clone().normalize().multiplyScalar(speed);

  const maxTau = Math.min(lenA / speed, lenB / speed);
  const dp = new THREE.Vector3().subVectors(startA, startB);
  const dv = new THREE.Vector3().subVectors(velA, velB);
  const dv2 = dv.dot(dv);

  let tauStar = 0;
  if (dv2 > 1e-6) {
    tauStar = THREE.MathUtils.clamp(-dp.dot(dv) / dv2, 0, maxTau);
  }

  const posA = startA.clone().addScaledVector(velA, tauStar);
  const posB = startB.clone().addScaledVector(velB, tauStar);
  const minDist = posA.distanceTo(posB);
  const tA = (speed * tauStar) / lenA;
  const tB = (speed * tauStar) / lenB;

  const midZ = (posA.z + posB.z) * 0.5;
  const inMidAir = tA > 0.08 && tA < 0.92 && tB > 0.08 && tB < 0.92 && midZ > -3.7 && midZ < 3.7;

  return { minDist, tauStar, posA, posB, tA, tB, inMidAir };
}

/** Builds a smooth 3D Catmull-Rom camera curve following a bullet from muzzle to impact. */
export function buildBulletTrackingCurve(startPos, endPos, sideSign = 1) {
  const dir = new THREE.Vector3().subVectors(endPos, startPos).normalize();
  const side = new THREE.Vector3()
    .crossVectors(dir, new THREE.Vector3(0, 1, 0))
    .normalize()
    .multiplyScalar(sideSign);
  const mid = startPos.clone().lerp(endPos, 0.5);

  const p0 = startPos
    .clone()
    .addScaledVector(dir, -0.7)
    .addScaledVector(side, 2.35)
    .add(new THREE.Vector3(0, 0.58, 0));
  const p1 = mid
    .clone()
    .addScaledVector(side, 3.05)
    .add(new THREE.Vector3(0, 0.42, 0));
  const p2 = endPos
    .clone()
    .addScaledVector(dir, -1.6)
    .addScaledVector(side, 2.25)
    .add(new THREE.Vector3(0, 0.45, 0));

  p0.y = Math.max(0.85, p0.y);
  p1.y = Math.max(0.85, p1.y);
  p2.y = Math.max(0.85, p2.y);

  return new THREE.CatmullRomCurve3([p0, p1, p2]);
}
