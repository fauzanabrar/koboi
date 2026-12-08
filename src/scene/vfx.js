/**
 * Particle effects, bullets, muzzle flashes, shockwaves, broken armor debris,
 * screen flash, and 3D-projected floating damage text.
 */
import { world } from './worldContext.js';

export const activeBullets = [];
const floatingDebris = [];
const impactParticles = [];
const smokeParticles = [];
const shockwaves = [];
const muzzleFlashes = [];

let sharedSmokeGeo = null;
let sharedSparkGeo = null;

function getSharedSmokeGeo() {
  if (!sharedSmokeGeo) sharedSmokeGeo = new THREE.DodecahedronGeometry(1, 0);
  return sharedSmokeGeo;
}

function getSharedSparkGeo() {
  if (!sharedSparkGeo) sharedSparkGeo = new THREE.OctahedronGeometry(0.08, 0);
  return sharedSparkGeo;
}

/** Removes all active bullet meshes from the scene. */
export function clearActiveBullets() {
  activeBullets.forEach((b) => {
    if (b.mesh && b.mesh.parent) world.scene.remove(b.mesh);
  });
  activeBullets.length = 0;
}

/** Clears all transient particles/debris (used when leaving a match). */
export function clearTransientVfx() {
  clearActiveBullets();
  [floatingDebris, impactParticles, smokeParticles, shockwaves, muzzleFlashes].forEach((list) => {
    list.forEach((item) => {
      if (item.mesh && item.mesh.parent) world.scene.remove(item.mesh);
    });
    list.length = 0;
  });
}

export function triggerScreenFlash(color = '#fef3c7') {
  const el = document.getElementById('screen-flash');
  el.style.backgroundColor = color;
  el.style.opacity = '0.52';
  setTimeout(() => {
    el.style.opacity = '0';
  }, 110);
}

export function spawnFloatingImpactText(worldPos, text, colorHex = '#fde047') {
  const layer = document.getElementById('impact-float-layer');
  if (!layer || !world.camera) return;

  const proj = worldPos.clone().project(world.camera);
  let sx = (proj.x * 0.5 + 0.5) * window.innerWidth;
  let sy = (-proj.y * 0.5 + 0.5) * window.innerHeight;

  // Clamp inside viewport so mobile players never miss the popup
  sx = THREE.MathUtils.clamp(sx, 78, window.innerWidth - 78);
  sy = THREE.MathUtils.clamp(sy, 115, window.innerHeight - 110);

  const el = document.createElement('div');
  el.className = 'impact-float-tag text-xl sm:text-3xl font-extrabold tracking-wide';
  el.style.left = `${sx}px`;
  el.style.top = `${sy}px`;
  el.style.color = colorHex;
  el.textContent = text;
  layer.appendChild(el);

  setTimeout(() => {
    if (el.parentNode) el.parentNode.removeChild(el);
  }, 1400);
}

export function spawnSmokePuff(pos, count = 6, baseRadius = 0.14) {
  const geo = getSharedSmokeGeo();
  for (let i = 0; i < count; i++) {
    const mat = new THREE.MeshBasicMaterial({
      color: 0xe7e5e4,
      transparent: true,
      opacity: 0.55
    });
    const mesh = new THREE.Mesh(geo, mat);
    mesh.scale.setScalar(baseRadius);
    mesh.position.copy(pos).add(
      new THREE.Vector3(
        (Math.random() - 0.5) * 0.12,
        (Math.random() - 0.5) * 0.12,
        (Math.random() - 0.5) * 0.12
      )
    );
    world.scene.add(mesh);
    smokeParticles.push({
      mesh,
      baseScale: baseRadius,
      vel: new THREE.Vector3(
        (Math.random() - 0.5) * 0.6,
        0.55 + Math.random() * 0.7,
        (Math.random() - 0.5) * 0.6
      ),
      life: 0.85 + Math.random() * 0.45,
      maxLife: 1.3
    });
  }
}

export function spawnBurstParticles(pos, colorHex, count = 18, speed = 4.2) {
  const geo = getSharedSparkGeo();
  const mat = new THREE.MeshBasicMaterial({ color: colorHex });
  for (let i = 0; i < count; i++) {
    const mesh = new THREE.Mesh(geo, mat);
    mesh.position.copy(pos);
    world.scene.add(mesh);
    const dir = new THREE.Vector3(
      (Math.random() - 0.5) * 2,
      (Math.random() - 0.2) * 2,
      (Math.random() - 0.5) * 2
    ).normalize();
    impactParticles.push({
      mesh,
      vel: dir.multiplyScalar(speed * (0.4 + Math.random() * 0.9)),
      life: 0.55 + Math.random() * 0.45,
      maxLife: 1.0
    });
  }
}

export function spawnMuzzleFlash(pos, dirVec) {
  const flashGroup = new THREE.Group();
  const cone = new THREE.Mesh(
    new THREE.ConeGeometry(0.18, 0.62, 6),
    new THREE.MeshBasicMaterial({ color: 0xfffbeb, transparent: true, opacity: 1 })
  );
  cone.rotation.x = Math.PI / 2;
  cone.position.z = 0.28;

  const core = new THREE.Mesh(
    new THREE.OctahedronGeometry(0.18, 0),
    new THREE.MeshBasicMaterial({ color: 0xfbbf24, transparent: true, opacity: 0.95 })
  );
  flashGroup.add(cone, core);
  flashGroup.position.copy(pos);
  flashGroup.lookAt(pos.clone().add(dirVec));
  world.scene.add(flashGroup);

  muzzleFlashes.push({ mesh: flashGroup, life: 0.13, maxLife: 0.13 });
  spawnBurstParticles(pos, 0xfbbf24, 10, 2.4);
  spawnSmokePuff(pos, 7, 0.15);
}

export function spawnShockwave(pos, colorHex = 0xfef08a) {
  const ring = new THREE.Mesh(
    new THREE.TorusGeometry(0.18, 0.045, 8, 20),
    new THREE.MeshBasicMaterial({ color: colorHex, transparent: true, opacity: 0.95 })
  );
  ring.position.copy(pos);
  ring.lookAt(world.camera.position);
  world.scene.add(ring);
  shockwaves.push({ mesh: ring, scale: 1, life: 0.65, maxLife: 0.65 });
}

export function createBulletVisual(isHeavy, owner) {
  const group = new THREE.Group();
  const scale = isHeavy ? 1.55 : 1.05;
  const slugColor = isHeavy ? 0xef4444 : owner === 'player' ? 0xfacc15 : 0xfb923c;
  const trailColor = isHeavy ? 0xff5722 : owner === 'player' ? 0xfef08a : 0xfdba74;

  const slug = new THREE.Mesh(
    new THREE.CylinderGeometry(0.032 * scale, 0.044 * scale, 0.25 * scale, 7),
    new THREE.MeshStandardMaterial({
      color: slugColor,
      emissive: slugColor,
      emissiveIntensity: 0.95,
      metalness: 0.8,
      roughness: 0.2,
      flatShading: true
    })
  );
  slug.rotation.x = Math.PI / 2;
  group.add(slug);

  const tail = new THREE.Mesh(
    new THREE.CylinderGeometry(0.014 * scale, 0.055 * scale, 1.75 * scale, 6),
    new THREE.MeshBasicMaterial({
      color: trailColor,
      transparent: true,
      opacity: 0.76
    })
  );
  tail.rotation.x = Math.PI / 2;
  tail.position.z = -0.92 * scale;
  group.add(tail);

  world.scene.add(group);
  return group;
}

/** Detaches an armor piece and sends it spinning across the arena. */
export function launchBrokenArmor(charObj, armorKey, impulseDir) {
  const armorGroup = charObj.armorVisuals[armorKey];
  if (!armorGroup || !armorGroup.visible) return;

  const worldPos = new THREE.Vector3();
  const worldQuat = new THREE.Quaternion();
  armorGroup.getWorldPosition(worldPos);
  armorGroup.getWorldQuaternion(worldQuat);

  const flyingClone = armorGroup.clone();
  flyingClone.visible = true;
  flyingClone.position.copy(worldPos);
  flyingClone.quaternion.copy(worldQuat);
  world.scene.add(flyingClone);

  armorGroup.visible = false;
  if (armorKey === 'helmet') {
    charObj.hatGroup.visible = false;
  }

  floatingDebris.push({
    mesh: flyingClone,
    vel: new THREE.Vector3(
      impulseDir.x * 3.5 + (Math.random() - 0.5) * 2.5,
      4.8 + Math.random() * 1.8,
      impulseDir.z * 3.5 + (Math.random() - 0.5) * 1.5
    ),
    rotVel: new THREE.Vector3(
      (Math.random() - 0.5) * 16,
      (Math.random() - 0.5) * 16,
      (Math.random() - 0.5) * 16
    ),
    life: 3.5
  });
}

/** Advances ambient dust, tumbleweed, and active particle systems each frame. */
export function updateWorldEffects(dt, realDt) {
  if (world.dustParticles) {
    const arr = world.dustParticles.geometry.attributes.position.array;
    for (let i = 0; i < arr.length; i += 3) {
      arr[i] += dt * 0.55;
      if (arr[i] > 14) arr[i] = -14;
    }
    world.dustParticles.geometry.attributes.position.needsUpdate = true;
  }

  if (world.tumbleweed) {
    world.tumbleweed.position.x += dt * 1.15;
    world.tumbleweed.rotation.z -= dt * 2.4;
    world.tumbleweed.position.y = 0.42 + Math.abs(Math.sin(world.tumbleweed.position.x * 1.2)) * 0.16;
    if (world.tumbleweed.position.x > 14) world.tumbleweed.position.x = -14;
  }

  for (let i = floatingDebris.length - 1; i >= 0; i--) {
    const d = floatingDebris[i];
    d.life -= realDt;
    d.vel.y -= 11.5 * dt;
    d.mesh.position.addScaledVector(d.vel, dt);
    d.mesh.rotation.x += d.rotVel.x * dt;
    d.mesh.rotation.y += d.rotVel.y * dt;
    d.mesh.rotation.z += d.rotVel.z * dt;
    if (d.mesh.position.y < 0.18) {
      d.mesh.position.y = 0.18;
      d.vel.y *= -0.42;
      d.vel.x *= 0.7;
      d.vel.z *= 0.7;
    }
    if (d.life <= 0) {
      world.scene.remove(d.mesh);
      floatingDebris.splice(i, 1);
    }
  }

  for (let i = impactParticles.length - 1; i >= 0; i--) {
    const p = impactParticles[i];
    p.life -= realDt;
    p.vel.y -= 7.0 * dt;
    p.mesh.position.addScaledVector(p.vel, dt);
    p.mesh.scale.setScalar(Math.max(0.01, p.life / p.maxLife));
    if (p.life <= 0) {
      world.scene.remove(p.mesh);
      impactParticles.splice(i, 1);
    }
  }

  for (let i = smokeParticles.length - 1; i >= 0; i--) {
    const s = smokeParticles[i];
    s.life -= realDt;
    s.mesh.position.addScaledVector(s.vel, dt);
    const progress = 1 - Math.max(0, s.life / s.maxLife);
    s.mesh.scale.setScalar((1 + progress * 2.2) * (s.baseScale || 1));
    s.mesh.material.opacity = Math.max(0, (1 - progress) * 0.5);
    if (s.life <= 0) {
      world.scene.remove(s.mesh);
      smokeParticles.splice(i, 1);
    }
  }

  for (let i = shockwaves.length - 1; i >= 0; i--) {
    const sw = shockwaves[i];
    sw.life -= realDt;
    sw.scale += realDt * 9.5;
    sw.mesh.scale.setScalar(sw.scale);
    sw.mesh.material.opacity = Math.max(0, sw.life / sw.maxLife);
    sw.mesh.lookAt(world.camera.position);
    if (sw.life <= 0) {
      world.scene.remove(sw.mesh);
      shockwaves.splice(i, 1);
    }
  }

  for (let i = muzzleFlashes.length - 1; i >= 0; i--) {
    const mf = muzzleFlashes[i];
    mf.life -= realDt;
    mf.mesh.scale.setScalar(1 + (1 - mf.life / mf.maxLife) * 1.1);
    if (mf.life <= 0) {
      world.scene.remove(mf.mesh);
      muzzleFlashes.splice(i, 1);
    }
  }
}
