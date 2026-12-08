import fs from 'node:fs/promises';
import path from 'node:path';
import { spawnSync } from 'node:child_process';

const ROOT = path.resolve(import.meta.dirname, '..');
const VENDOR_DIR = path.join(ROOT, 'vendor');
const WWW_DIR = path.join(ROOT, 'www');

await fs.mkdir(VENDOR_DIR, { recursive: true });

// 1. Copy browser-ready vendor scripts
await fs.copyFile(
  path.join(ROOT, 'node_modules/three/build/three.min.js'),
  path.join(VENDOR_DIR, 'three.min.js')
);
await fs.copyFile(
  path.join(ROOT, 'node_modules/qrcode-generator/dist/qrcode.mjs'),
  path.join(VENDOR_DIR, 'qrcode.mjs')
);

// 2. Compile Tailwind CSS locally for zero-internet LAN/Capacitor support
const twBin = path.join(
  ROOT,
  'node_modules/.bin',
  process.platform === 'win32' ? 'tailwindcss.cmd' : 'tailwindcss'
);
const twResult = spawnSync(
  twBin,
  ['-c', path.join(ROOT, 'tailwind.config.js'), '-i', path.join(ROOT, 'styles/tailwind.css'), '-o', path.join(VENDOR_DIR, 'tailwind.css'), '--minify'],
  { cwd: ROOT, stdio: 'inherit', shell: process.platform === 'win32' }
);
if (twResult.status !== 0) {
  throw new Error(`Tailwind build failed with exit code ${twResult.status}`);
}

// 3. Mirror static frontend files into www/ for Capacitor Android/iOS
await fs.rm(WWW_DIR, { recursive: true, force: true });
await fs.mkdir(WWW_DIR, { recursive: true });

await fs.copyFile(path.join(ROOT, 'index.html'), path.join(WWW_DIR, 'index.html'));
await fs.copyFile(path.join(ROOT, 'guide.html'), path.join(WWW_DIR, 'guide.html'));

for (const dirName of ['styles', 'src', 'vendor']) {
  await fs.cp(path.join(ROOT, dirName), path.join(WWW_DIR, dirName), { recursive: true });
}

console.log('Built offline vendor assets and synced www/');
