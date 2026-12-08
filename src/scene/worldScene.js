/**
 * Initializes the Three.js WebGLRenderer, scene lighting, desert arena,
 * and both cowboy characters.
 */
import { PLAYER_Z, ENEMY_Z } from '../config/constants.js';
import { world } from './worldContext.js';
import { buildDesertArena } from './desertArena.js';
import { createLowPolyCowboy } from './cowboyModel.js';

export function handleResize() {
  if (!world.renderer || !world.camera) return;
  const w = window.innerWidth;
  const h = window.innerHeight;
  world.renderer.setSize(w, h, false);
  world.camera.aspect = w / h;
  world.camera.fov = w < h ? 58 : 48;
  world.camera.updateProjectionMatrix();
}

export function initThreeScene() {
  const canvas = document.getElementById('game-canvas');
  const isMobile = window.innerWidth < 768 || /Mobi|Android|iPhone|iPad/i.test(navigator.userAgent);

  const renderer = new THREE.WebGLRenderer({
    canvas,
    antialias: true,
    powerPreference: 'high-performance'
  });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, isMobile ? 1.5 : 2));
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = isMobile ? THREE.PCFShadowMap : THREE.PCFSoftShadowMap;
  renderer.outputEncoding = THREE.sRGBEncoding;

  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0xd96b27);
  scene.fog = new THREE.FogExp2(0xd96b27, 0.020);

  const camera = new THREE.PerspectiveCamera(50, window.innerWidth / window.innerHeight, 0.1, 180);

  world.renderer = renderer;
  world.scene = scene;
  world.camera = camera;
  handleResize();

  // Three-point Western sunset lighting
  scene.add(new THREE.HemisphereLight(0xffe1b5, 0x5c2c16, 0.9));

  const sunLight = new THREE.DirectionalLight(0xffb454, 1.45);
  sunLight.position.set(-18, 14, -12);
  sunLight.castShadow = true;
  const shadowSize = isMobile ? 512 : 1024;
  sunLight.shadow.mapSize.width = shadowSize;
  sunLight.shadow.mapSize.height = shadowSize;
  sunLight.shadow.camera.near = 2;
  sunLight.shadow.camera.far = 55;
  const shadowBound = 14;
  sunLight.shadow.camera.left = -shadowBound;
  sunLight.shadow.camera.right = shadowBound;
  sunLight.shadow.camera.top = shadowBound;
  sunLight.shadow.camera.bottom = -shadowBound;
  scene.add(sunLight);

  const rimLight = new THREE.DirectionalLight(0xffedd5, 0.45);
  rimLight.position.set(10, 6, 12);
  scene.add(rimLight);

  buildDesertArena(scene);

  // Player cowboy (blue shirt, golden scarf)
  const playerChar = createLowPolyCowboy({
    owner: 'player',
    shirtColor: 0x2563eb,
    scarfColor: 0xf59e0b,
    hatColor: 0x5c3a21,
    pantsColor: 0x3f2e21
  });
  playerChar.root.position.set(0, 0, PLAYER_Z);
  playerChar.root.rotation.y = Math.PI;
  scene.add(playerChar.root);

  // Enemy cowboy (crimson shirt, dark scarf)
  const enemyChar = createLowPolyCowboy({
    owner: 'enemy',
    shirtColor: 0xb91c1c,
    scarfColor: 0x1c1917,
    hatColor: 0x292524,
    pantsColor: 0x27272a
  });
  enemyChar.root.position.set(0, 0, ENEMY_Z);
  enemyChar.root.rotation.y = 0;
  scene.add(enemyChar.root);

  world.playerChar = playerChar;
  world.enemyChar = enemyChar;

  window.addEventListener('resize', handleResize);
}
