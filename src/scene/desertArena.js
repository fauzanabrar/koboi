/**
 * Builds the Wild West desert environment: gradient sky dome, sunset sun,
 * sculpted sand terrain, saloon, wooden fences, mesas, cacti, rocks, tumbleweed, and dust.
 */
import { flatMat } from './materials.js';
import { world } from './worldContext.js';

function createLowPolyCactus() {
  const group = new THREE.Group();
  const mat = flatMat(0x2f7a3e, { roughness: 0.85 });

  const trunk = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.28, 2.3, 6), mat);
  trunk.position.y = 1.15;
  trunk.castShadow = true;
  group.add(trunk);

  const armL = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.16, 0.85, 6), mat);
  armL.position.set(-0.42, 1.45, 0);
  armL.rotation.z = 0.4;
  const armLUp = new THREE.Mesh(new THREE.CylinderGeometry(0.13, 0.15, 0.75, 6), mat);
  armLUp.position.set(-0.66, 1.85, 0);
  group.add(armL, armLUp);

  const armR = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.16, 0.75, 6), mat);
  armR.position.set(0.38, 1.15, 0);
  armR.rotation.z = -0.45;
  const armRUp = new THREE.Mesh(new THREE.CylinderGeometry(0.13, 0.15, 0.65, 6), mat);
  armRUp.position.set(0.6, 1.5, 0);
  group.add(armR, armRUp);

  return group;
}

export function buildDesertArena(scene) {
  // 1. Gradient sunset sky dome
  const skyGeo = new THREE.SphereGeometry(95, 16, 12);
  const skyPos = skyGeo.attributes.position;
  const skyColors = [];
  const topCol = new THREE.Color(0x3b132a);
  const midCol = new THREE.Color(0xc2410c);
  const lowCol = new THREE.Color(0xfbbf24);

  for (let i = 0; i < skyPos.count; i++) {
    const yNorm = THREE.MathUtils.clamp((skyPos.getY(i) + 10) / 85, 0, 1);
    const col = new THREE.Color();
    if (yNorm < 0.35) col.lerpColors(lowCol, midCol, yNorm / 0.35);
    else col.lerpColors(midCol, topCol, (yNorm - 0.35) / 0.65);
    skyColors.push(col.r, col.g, col.b);
  }
  skyGeo.setAttribute('color', new THREE.Float32BufferAttribute(skyColors, 3));
  scene.add(
    new THREE.Mesh(skyGeo, new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.BackSide, fog: false }))
  );

  // 2. Low-poly sun disc
  const sunMesh = new THREE.Mesh(
    new THREE.CircleGeometry(11.5, 18),
    new THREE.MeshBasicMaterial({ color: 0xffd166, fog: false })
  );
  sunMesh.position.set(-16, 11, -55);
  scene.add(sunMesh);

  // 3. Desert terrain (flat dueling center, rolling outer dunes)
  const groundGeo = new THREE.PlaneGeometry(110, 110, 26, 26);
  groundGeo.rotateX(-Math.PI / 2);
  const posAttr = groundGeo.attributes.position;
  for (let i = 0; i < posAttr.count; i++) {
    const x = posAttr.getX(i);
    const z = posAttr.getZ(i);
    const distCenter = Math.hypot(x, z);
    if (distCenter > 7.5) {
      const ridge = Math.sin(x * 0.18) * Math.cos(z * 0.16) * 1.4 + Math.max(0, (distCenter - 12) * 0.11);
      posAttr.setY(i, ridge);
    } else {
      posAttr.setY(i, 0);
    }
  }
  groundGeo.computeVertexNormals();
  const groundMesh = new THREE.Mesh(groundGeo, flatMat(0xd98a4c, { roughness: 0.95 }));
  groundMesh.receiveShadow = true;
  scene.add(groundMesh);

  // 4. Center duel lane
  const lane = new THREE.Mesh(new THREE.BoxGeometry(3.4, 0.04, 12.5), flatMat(0xb86b35, { roughness: 0.98 }));
  lane.position.set(0, 0.01, 0);
  lane.receiveShadow = true;
  scene.add(lane);

  // 5. Distant desert mesas
  const mesaMat = flatMat(0x9a3412, { roughness: 0.9 });
  [
    [-22, 0, -28, 12, 9],
    [24, 0, -32, 15, 11],
    [-30, 0, -6, 10, 7],
    [32, 0, 8, 12, 8],
    [0, 0, -42, 22, 10]
  ].forEach(([x, _y, z, w, h]) => {
    const mesh = new THREE.Mesh(new THREE.CylinderGeometry(w * 0.45, w * 0.72, h, 7), mesaMat);
    mesh.position.set(x, h * 0.45, z);
    mesh.rotation.y = Math.random() * Math.PI;
    scene.add(mesh);
  });

  // 6. Wooden duel corral fences
  const woodMat = flatMat(0x6b3f23, { roughness: 0.92 });
  [-4.8, 4.8].forEach((sideX) => {
    for (let z = -7; z <= 7; z += 2.8) {
      const post = new THREE.Mesh(new THREE.BoxGeometry(0.24, 1.35, 0.24), woodMat);
      post.position.set(sideX, 0.65, z);
      post.rotation.z = (Math.random() - 0.5) * 0.08;
      post.castShadow = true;
      post.receiveShadow = true;
      scene.add(post);
    }
    [0.45, 0.98].forEach((railY) => {
      const rail = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.14, 14.5), woodMat);
      rail.position.set(sideX, railY, 0);
      rail.castShadow = true;
      scene.add(rail);
    });
  });

  // 7. Background Wild West saloon
  const saloonGroup = new THREE.Group();
  const sBody = new THREE.Mesh(new THREE.BoxGeometry(7.5, 4.6, 5), flatMat(0x7c4728));
  sBody.position.y = 2.3;
  const sFront = new THREE.Mesh(new THREE.BoxGeometry(7.8, 5.8, 0.4), flatMat(0x8c512d));
  sFront.position.set(0, 2.9, 2.55);
  const sSign = new THREE.Mesh(new THREE.BoxGeometry(4.2, 0.9, 0.2), flatMat(0xf59e0b));
  sSign.position.set(0, 4.9, 2.8);
  const sDoor = new THREE.Mesh(new THREE.BoxGeometry(1.6, 2.2, 0.2), flatMat(0x3b1f10));
  sDoor.position.set(0, 1.1, 2.75);
  saloonGroup.add(sBody, sFront, sSign, sDoor);
  saloonGroup.position.set(11.5, 0, -13);
  saloonGroup.rotation.y = -0.45;
  scene.add(saloonGroup);

  // 8. Cacti & boulders
  [
    [-6.8, -6.5, 1.1],
    [-8.4, 1.2, 0.9],
    [7.2, -3.5, 1.25],
    [8.5, 4.2, 0.95],
    [-6.2, -12.5, 1.3],
    [5.8, -10.5, 0.85],
    [-12, -16, 1.4],
    [14, -6, 1.1]
  ].forEach(([x, z, s]) => {
    const cactus = createLowPolyCactus();
    cactus.position.set(x, 0, z);
    cactus.scale.setScalar(s);
    cactus.rotation.y = Math.random() * Math.PI * 2;
    scene.add(cactus);
  });

  const rockMat = flatMat(0xa1623b, { roughness: 0.95 });
  for (let i = 0; i < 16; i++) {
    const angle = (i / 16) * Math.PI * 2;
    const dist = 7 + Math.random() * 14;
    const rock = new THREE.Mesh(new THREE.DodecahedronGeometry(0.45 + Math.random() * 0.75, 0), rockMat);
    rock.position.set(Math.cos(angle) * dist, 0.25, Math.sin(angle) * dist);
    rock.scale.set(1.2, 0.65, 1.0);
    rock.rotation.set(Math.random(), Math.random(), Math.random());
    rock.castShadow = true;
    scene.add(rock);
  }

  // 9. Animated tumbleweed
  world.tumbleweed = new THREE.Mesh(
    new THREE.IcosahedronGeometry(0.42, 0),
    new THREE.MeshStandardMaterial({ color: 0x854d0e, wireframe: true })
  );
  world.tumbleweed.position.set(-11, 0.42, -1.2);
  scene.add(world.tumbleweed);

  // 10. Floating desert dust motes
  const dustCount = 160;
  const dustPos = new Float32Array(dustCount * 3);
  for (let i = 0; i < dustCount; i++) {
    dustPos[i * 3] = (Math.random() - 0.5) * 28;
    dustPos[i * 3 + 1] = 0.2 + Math.random() * 6.5;
    dustPos[i * 3 + 2] = (Math.random() - 0.5) * 26;
  }
  const dustGeo = new THREE.BufferGeometry();
  dustGeo.setAttribute('position', new THREE.BufferAttribute(dustPos, 3));
  world.dustParticles = new THREE.Points(
    dustGeo,
    new THREE.PointsMaterial({ color: 0xfde68a, size: 0.13, transparent: true, opacity: 0.6 })
  );
  scene.add(world.dustParticles);
}
