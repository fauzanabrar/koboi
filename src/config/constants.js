/**
 * Game balance constants, item catalog, and bot difficulty presets.
 * Edit values here to tune gameplay without touching engine code.
 */

export const ITEMS_CATALOG = [
  {
    id: 'helmet',
    name: 'Helm Baja',
    slot: 'Kepala',
    icon: '🪖',
    visible: true,
    desc: 'Tahan 1x headshot (damage jadi 10, kebal Pusing). Terpental lepas berputar saat terkena tembakan.'
  },
  {
    id: 'vest',
    name: 'Rompi Besi',
    slot: 'Dada',
    icon: '🦺',
    visible: true,
    desc: 'Kurangi damage dada 50% selama 2x kena tembak. Retak dan terpental lepas setelah habis.'
  },
  {
    id: 'gauntlet',
    name: 'Sarung Tangan Besi',
    slot: 'Tangan',
    icon: '🥊',
    visible: true,
    desc: 'Kebal efek Tangan Gemetar & percepat refleks tarik pelatuk -25ms.'
  },
  {
    id: 'kneepads',
    name: 'Pelindung Lutut',
    slot: 'Kaki',
    icon: '🦿',
    visible: true,
    desc: 'Kebal efek Pincang & postur menyamping lebih ramping (-15% lebar hitbox dada).'
  },
  {
    id: 'heavyslug',
    name: 'Peluru Berat',
    slot: 'Taktis (Tersembunyi)',
    icon: '💣',
    visible: false,
    desc: 'Radius Bullet Clash lebih besar (0.38m); saat bertabrakan vs peluru biasa, tembus dengan 40% damage!'
  }
];

export const PART_LABELS = {
  head: 'KEPALA',
  torso: 'DADA',
  arm: 'TANGAN PENEMBAK',
  legs: 'KAKI / LUTUT',
  miss: 'MELESET'
};

export const PART_BASE_DAMAGE = {
  head: 70,
  torso: 35,
  arm: 20,
  legs: 25
};

export const DIFFICULTY_CFG = {
  pemula: { name: 'Bot Pemula', minMs: 620, maxMs: 980, headChance: 0.10, missChance: 0.32, spread: 0.40 },
  koboi: { name: 'Bot Koboi', minMs: 430, maxMs: 660, headChance: 0.18, missChance: 0.18, spread: 0.24 },
  legenda: { name: 'Bot Legenda', minMs: 310, maxMs: 490, headChance: 0.28, missChance: 0.10, spread: 0.14 }
};

// Simultaneous duel & mid-air bullet clash thresholds
export const SIMULTANEOUS_WINDOW_MS = 190;
export const BASE_CLASH_THRESHOLD = 0.24;
export const HEAVY_CLASH_THRESHOLD = 0.38;
export const NEAR_MISS_THRESHOLD = 0.80;

// Quick-draw animation keyframes (in seconds)
export const DRAW_GRAB_MOMENT = 0.07;
export const DRAW_FIRE_MOMENT = 0.18;

// Arena placement & timing
export const PLAYER_Z = 4.6;
export const ENEMY_Z = -4.6;
export const DRAW_TIMEOUT_MS = 2600;
export const MAX_LOADOUT_ITEMS = 2;
export const TOUCH_AIM_OFFSET_Y = 82;

// Networking defaults
export const LAN_SERVER_PORT = 3001;
export const DEFAULT_ONLINE_SERVER_URL = '';
