/**
 * Interactive kid-friendly guide page controller.
 * - Step 1: Real Holster-to-Aim practice pad (Hold -> Wait -> Drag crosshair onto target -> Release)
 *           with window-level pointer tracking so mouse release on PC desktop never gets stuck.
 * - Step 2: Clickable cowboy body diagram covering head, chest, left arm, right shooting arm/hand, and legs.
 * - Step 3: All 3 real bullet outcomes (Clash <=190ms same line, Sequential <=190ms diff line, Single >190ms).
 * - Step 4: Interactive 5-item showcase.
 */
import { sfx } from '../audio/soundEngine.js';

const KID_ITEMS = [
  {
    id: 'helmet',
    icon: '🪖',
    name: 'Helm Baja',
    short: 'Kepala',
    kidDesc: 'Tahan 1x tembakan kepala (tidak jadi pusing).'
  },
  {
    id: 'vest',
    icon: '🦺',
    name: 'Rompi Besi',
    short: 'Dada',
    kidDesc: 'Kurangi sakit dada 50% selama 2x tembakan.'
  },
  {
    id: 'gauntlet',
    icon: '🥊',
    name: 'Sarung Tangan',
    short: 'Tangan',
    kidDesc: 'Kebal gemetar & tarik pistol 25ms lebih cepat.'
  },
  {
    id: 'kneepads',
    icon: '🦿',
    name: 'Pelindung Lutut',
    short: 'Kaki',
    kidDesc: 'Kebal pincang & badan lebih ramping (-15% hitbox).'
  },
  {
    id: 'heavyslug',
    icon: '💣',
    name: 'Peluru Berat',
    short: 'Peluru',
    kidDesc: 'Tabrakan lebih lebar (0.38m) & tembus 40% damage vs peluru biasa.'
  }
];

const BODY_INFO = {
  head: {
    emoji: '😵',
    title: 'KEPALA (-70 HP)',
    desc: 'Bikin PUSING: layar buram & kekeran goyang berat.',
    badge: 'Efek: PUSING 😵',
    dizzy: true
  },
  torso: {
    emoji: '🛡️',
    title: 'DADA (-35 HP)',
    desc: 'Target paling besar dan stabil.',
    badge: 'Tidak ada efek samping',
    dizzy: false
  },
  leftarm: {
    emoji: '💪',
    title: 'LENGAN KIRI (-35 HP)',
    desc: 'Dihitung kena Dada/Badan (tidak bikin gemetar).',
    badge: 'Masuk Hitbox Dada',
    dizzy: false
  },
  arm: {
    emoji: '🫨',
    title: 'LENGAN & TANGAN KANAN (-20 HP)',
    desc: 'Tangan penembak jadi GEMETAR (+120ms lebih lambat).',
    badge: 'Efek: GEMETAR 🫨',
    dizzy: false
  },
  legs: {
    emoji: '🦵',
    title: 'KAKI / LUTUT (-25 HP)',
    desc: 'Lawan PINCANG & berlutut lebih rendah.',
    badge: 'Efek: PINCANG 🦵',
    dizzy: false
  }
};

let activeTab = 0;

function setActiveTab(index) {
  activeTab = Math.max(0, Math.min(3, index));

  document.querySelectorAll('.guide-tab').forEach((btn) => {
    const idx = Number(btn.dataset.tab);
    const isActive = idx === activeTab;
    btn.className = `guide-tab ${isActive ? 'btn-western' : 'btn-secondary'} py-2.5 px-2 rounded-2xl text-xs sm:text-sm flex items-center justify-center gap-1.5`;
  });

  document.querySelectorAll('.guide-panel').forEach((panel) => {
    panel.classList.toggle('hidden', Number(panel.dataset.panel) !== activeTab);
  });

  document.getElementById('btn-guide-prev').classList.toggle('hidden', activeTab === 0);
  document.getElementById('btn-guide-next').classList.toggle('hidden', activeTab === 3);
}

/* ---------- 1. Practice Holster-to-Aim Mini-Arena ---------- */
function setupPracticePad() {
  const btn = document.getElementById('practice-holster-btn');
  const targetEl = document.getElementById('practice-target');
  const targetEmojiEl = document.getElementById('practice-target-emoji');
  const targetLabelEl = document.getElementById('practice-target-label');
  const targetHintEl = document.getElementById('practice-target-hint');
  const bannerEl = document.getElementById('practice-banner');
  const subEl = document.getElementById('practice-sub');
  const btnTextEl = document.getElementById('practice-btn-text');

  const crosshairEl = document.getElementById('practice-crosshair');
  const ringEl = document.getElementById('practice-ring');
  const ringLabelEl = document.getElementById('practice-ring-label');

  let state = 'idle'; // 'idle' | 'holding' | 'fire'
  let activePointerId = null;
  let isTouch = false;
  let pointerX = 0;
  let pointerY = 0;
  let hoveringTarget = false;
  let timers = [];
  let signalAt = 0;

  const clearTimers = () => {
    timers.forEach((id) => clearTimeout(id));
    timers = [];
  };

  const resetVisuals = () => {
    crosshairEl.classList.add('hidden');
    hoveringTarget = false;
    btn.className =
      'w-full max-w-xs h-20 rounded-3xl border-2 border-amber-400 bg-gradient-to-b from-amber-800 to-amber-950 text-amber-100 font-western text-base sm:text-lg shadow-xl flex items-center justify-center gap-3 transition select-none cursor-pointer';
    btnTextEl.textContent = 'TAHAN SARUNG PISTOL';
    targetEl.className =
      'w-44 py-3 px-4 rounded-3xl border-2 border-dashed border-red-400/70 bg-red-950/35 flex flex-col items-center gap-1 transition-all duration-150';
  };

  const updatePracticeCrosshair = (clientX, clientY) => {
    const aimX = clientX;
    const aimY = clientY - (isTouch ? 56 : 0);

    crosshairEl.style.left = `${aimX}px`;
    crosshairEl.style.top = `${aimY}px`;

    const rect = targetEl.getBoundingClientRect();
    const pad = 12;
    hoveringTarget =
      aimX >= rect.left - pad &&
      aimX <= rect.right + pad &&
      aimY >= rect.top - pad &&
      aimY <= rect.bottom + pad;

    if (hoveringTarget) {
      ringEl.setAttribute('stroke', '#4ade80');
      ringLabelEl.textContent = 'KENA! LEPAS!';
      ringLabelEl.className =
        'absolute left-1/2 -translate-x-1/2 -top-6 whitespace-nowrap px-2 py-0.5 rounded-full text-[10px] font-extrabold bg-emerald-950 text-emerald-300 border border-emerald-400';
      targetEl.className =
        'w-44 py-3 px-4 rounded-3xl border-2 border-emerald-400 bg-emerald-900/50 scale-105 shadow-[0_0_24px_rgba(74,222,128,0.6)] flex flex-col items-center gap-1 transition-all duration-150';
    } else {
      ringEl.setAttribute('stroke', '#facc15');
      ringLabelEl.textContent = 'GESER KE 💀!';
      ringLabelEl.className =
        'absolute left-1/2 -translate-x-1/2 -top-6 whitespace-nowrap px-2 py-0.5 rounded-full text-[10px] font-extrabold bg-black/90 text-amber-200 border border-amber-400';
      targetEl.className =
        'w-44 py-3 px-4 rounded-3xl border-2 border-dashed border-red-400/80 bg-red-950/35 flex flex-col items-center gap-1 transition-all duration-150';
    }
  };

  btn.addEventListener('pointerdown', (e) => {
    e.preventDefault();
    sfx.unlock();
    clearTimers();

    state = 'holding';
    activePointerId = e.pointerId;
    isTouch = e.pointerType === 'touch';
    pointerX = e.clientX;
    pointerY = e.clientY;
    hoveringTarget = false;

    targetEmojiEl.textContent = '💀';
    targetLabelEl.textContent = '🎯 SASARAN LAWAN';
    targetHintEl.classList.remove('hidden');
    subEl.classList.remove('hidden');
    btn.className =
      'w-full max-w-xs h-20 rounded-3xl border-2 border-yellow-300 bg-gradient-to-b from-amber-600 to-amber-800 text-amber-50 font-western text-base sm:text-lg shadow-[0_0_25px_rgba(250,204,21,0.65)] flex items-center justify-center gap-3 scale-95 transition select-none cursor-pointer';
    btnTextEl.textContent = 'TAHAN TERUS...';
    bannerEl.className = 'font-western text-3xl text-amber-300';
    bannerEl.textContent = '3';
    subEl.textContent = 'Tahan terus...';
    sfx.playTick(400);

    timers.push(
      setTimeout(() => {
        if (state !== 'holding') return;
        bannerEl.textContent = '2';
        subEl.textContent = 'Sebentar lagi...';
        sfx.playTick(480);
      }, 750)
    );

    timers.push(
      setTimeout(() => {
        if (state !== 'holding') return;
        bannerEl.textContent = '1';
        subEl.textContent = 'Siap...';
        sfx.playTick(560);
      }, 1500)
    );

    const extraWait = 450 + Math.floor(Math.random() * 800);
    timers.push(
      setTimeout(() => {
        if (state !== 'holding') return;
        state = 'fire';
        signalAt = performance.now();
        sfx.playDrawBell();

        bannerEl.className = 'font-western text-2xl sm:text-3xl text-red-400 animate-pop';
        bannerEl.textContent = 'TEMBAK!';
        subEl.textContent = 'Geser ke 💀 lalu lepas!';
        btn.className =
          'w-full max-w-xs h-20 rounded-3xl border-2 border-red-400 bg-gradient-to-b from-red-600 to-red-900 text-white font-western text-base sm:text-lg shadow-[0_0_32px_rgba(239,68,68,0.9)] flex items-center justify-center gap-3 animate-pulse select-none cursor-pointer';
        btnTextEl.textContent = 'GESER KE 💀 & LEPAS!';

        crosshairEl.classList.remove('hidden');
        updatePracticeCrosshair(pointerX, pointerY);
      }, 1900 + extraWait)
    );
  });

  window.addEventListener('pointermove', (e) => {
    if (state === 'idle' || e.pointerId !== activePointerId) return;
    pointerX = e.clientX;
    pointerY = e.clientY;
    if (state === 'fire') {
      updatePracticeCrosshair(pointerX, pointerY);
    }
  });

  const handleRelease = (e) => {
    if (state === 'idle') return;
    if (e && e.pointerId !== undefined && activePointerId !== null && e.pointerId !== activePointerId) return;

    if (e && typeof e.clientX === 'number' && state === 'fire') {
      updatePracticeCrosshair(e.clientX, e.clientY);
    }

    const currentState = state;
    const hitTarget = hoveringTarget;
    state = 'idle';
    activePointerId = null;
    clearTimers();
    resetVisuals();

    if (currentState === 'holding') {
      sfx.playJamClick();
      targetEmojiEl.textContent = '😜';
      bannerEl.className = 'font-western text-2xl text-red-400 animate-pop';
      bannerEl.textContent = 'TERLALU CEPAT!';
      subEl.textContent = 'Pistol macet! Tunggu tulisan TEMBAK!';
      return;
    }

    if (currentState === 'fire') {
      const ms = Math.max(80, Math.round(performance.now() - signalAt));
      if (hitTarget) {
        sfx.playGunshot(false);
        setTimeout(() => sfx.playHitThud(), 70);
        targetEmojiEl.textContent = '💥';
        targetLabelEl.textContent = `KENA! (${ms} ms)`;
        targetHintEl.classList.add('hidden');
        bannerEl.className = 'font-western text-2xl sm:text-3xl text-emerald-300 animate-pop';
        bannerEl.textContent = `DOR! (${ms} ms)`;
        subEl.textContent = '';
        subEl.classList.add('hidden');
      } else {
        sfx.playRicochetMiss();
        targetEmojiEl.textContent = '😅';
        targetLabelEl.textContent = 'MELESET!';
        bannerEl.className = 'font-western text-2xl text-amber-300 animate-pop';
        bannerEl.textContent = `MELESET! (${ms} ms)`;
        subEl.textContent = 'Geser ke 💀 sebelum lepas.';
      }
    }
  };

  window.addEventListener('pointerup', handleRelease);
  window.addEventListener('pointercancel', handleRelease);
  window.addEventListener('blur', () => handleRelease(null));
}

/* ---------- 2. Interactive Cowboy Body Explorer ---------- */
function setupBodyExplorer() {
  const emojiEl = document.getElementById('body-fb-emoji');
  const titleEl = document.getElementById('body-fb-title');
  const descEl = document.getElementById('body-fb-desc');
  const badgeEl = document.getElementById('body-fb-badge');

  document.querySelectorAll('.body-part-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      sfx.unlock();
      sfx.playHitThud();
      const info = BODY_INFO[btn.dataset.part];
      if (!info) return;

      emojiEl.textContent = info.emoji;
      emojiEl.className = `text-5xl ${info.dizzy ? 'anim-dizzy' : 'animate-pop'}`;
      titleEl.textContent = info.title;
      descEl.textContent = info.desc;
      badgeEl.textContent = info.badge;
      badgeEl.classList.remove('hidden');
    });
  });
}

/* ---------- 3. Interactive 3-Outcome Bullet System Demo ---------- */
function setupBulletDemo() {
  const bPlayer = document.getElementById('clash-bullet-p');
  const bEnemy = document.getElementById('clash-bullet-e');
  const spark = document.getElementById('clash-mid-spark');
  const caption = document.getElementById('clash-demo-caption');
  let demoTimers = [];

  const resetDemo = () => {
    demoTimers.forEach((id) => clearTimeout(id));
    demoTimers = [];
    bPlayer.classList.add('hidden');
    bEnemy.classList.add('hidden');
    spark.classList.add('hidden');
    bPlayer.style.animation = '';
    bEnemy.style.animation = '';
    bPlayer.style.top = '50%';
    bEnemy.style.top = '50%';
  };

  // Outcome 1: Clash (<= 190ms & aligned paths)
  document.getElementById('btn-demo-clash').addEventListener('click', () => {
    sfx.unlock();
    resetDemo();
    sfx.playGunshot(false);

    caption.textContent = '💥 Selisih ≤ 190 ms & arah segaris: kedua peluru meluncur berhadapan...';
    bPlayer.classList.remove('hidden');
    bEnemy.classList.remove('hidden');
    bPlayer.style.animation = 'bulletLeftToMid 0.75s linear forwards';
    bEnemy.style.animation = 'bulletRightToMid 0.75s linear forwards';

    demoTimers.push(
      setTimeout(() => {
        bPlayer.classList.add('hidden');
        bEnemy.classList.add('hidden');
        spark.classList.remove('hidden');
        sfx.playMetalClang(true);
        caption.textContent = '⚡ CLASH! Bertabrakan di tengah & hancur! (Kecuali Peluru Berat: tembus 40% DMG)';
      }, 750)
    );
  });

  // Outcome 2: Sequential 1/2 -> 2/2 (<= 190ms & different paths)
  document.getElementById('btn-demo-seq').addEventListener('click', () => {
    sfx.unlock();
    resetDemo();
    sfx.playGunshot(false);

    caption.textContent = '🎬 Selisih ≤ 190 ms & beda arah: Peluru 1/2 (lebih cepat) kena duluan!';
    bPlayer.style.top = '34%';
    bEnemy.style.top = '66%';
    bPlayer.classList.remove('hidden');
    bPlayer.style.animation = 'bulletLeftToRight 0.85s ease-out forwards';

    demoTimers.push(
      setTimeout(() => {
        sfx.playHitThud();
        bPlayer.classList.add('hidden');
        caption.textContent = '🔥 Peluru 2/2 (susulan) tetap meluncur membalas — bisa Double KO!';
        sfx.playGunshot(false);
        bEnemy.classList.remove('hidden');
        bEnemy.style.animation = 'bulletRightToLeft 0.85s ease-out forwards';
      }, 950)
    );

    demoTimers.push(
      setTimeout(() => {
        sfx.playHitThud();
        bEnemy.classList.add('hidden');
        caption.textContent = '✅ Keduanya kena! Bergantian (Slow-Mo 1/2 → 2/2).';
      }, 1850)
    );
  });

  // Outcome 3: Single shot only (> 190ms difference or False Start)
  document.getElementById('btn-demo-single').addEventListener('click', () => {
    sfx.unlock();
    resetDemo();
    sfx.playGunshot(false);

    caption.textContent = '🔥 Selisih > 190 ms: hanya si paling cepat yang menembak!';
    bPlayer.style.top = '50%';
    bPlayer.classList.remove('hidden');
    bPlayer.style.animation = 'bulletLeftToRight 0.78s ease-out forwards';

    demoTimers.push(
      setTimeout(() => {
        sfx.playHitThud();
        bPlayer.classList.add('hidden');
        caption.textContent = '💨 Lawan "Kalah Cepat!" — peluru lawan tidak sempat keluar sama sekali.';
      }, 820)
    );
  });
}

/* ---------- 4. Interactive Item Showcase ---------- */
function setupItemShowcase() {
  const grid = document.getElementById('guide-items-grid');
  const iconEl = document.getElementById('item-show-icon');
  const nameEl = document.getElementById('item-show-name');
  const descEl = document.getElementById('item-show-desc');

  let selectedId = KID_ITEMS[0].id;

  const render = () => {
    grid.innerHTML = '';
    KID_ITEMS.forEach((item) => {
      const active = item.id === selectedId;
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = `p-3 rounded-2xl border-2 text-center flex flex-col items-center gap-1 transition ${
        active
          ? 'bg-amber-500/30 border-amber-300 shadow-[0_0_16px_rgba(245,158,11,0.35)] scale-105'
          : 'bg-stone-900/80 border-amber-500/30 hover:border-amber-400/70'
      }`;
      btn.innerHTML = `
        <span class="text-3xl">${item.icon}</span>
        <span class="text-[11px] font-extrabold text-amber-100 leading-tight">${item.name}</span>
        <span class="text-[10px] text-amber-300/80">${item.short}</span>
      `;
      btn.addEventListener('click', () => {
        sfx.unlock();
        sfx.playTick(560);
        selectedId = item.id;
        iconEl.textContent = item.icon;
        nameEl.textContent = item.name;
        descEl.textContent = item.kidDesc;
        render();
      });
      grid.appendChild(btn);
    });
  };

  render();
}

window.addEventListener('load', () => {
  document.getElementById('btn-guide-mute').addEventListener('click', () => {
    sfx.unlock();
    sfx.toggleMute();
  });

  document.querySelectorAll('.guide-tab').forEach((btn) => {
    btn.addEventListener('click', () => {
      sfx.unlock();
      sfx.playTick(520);
      setActiveTab(Number(btn.dataset.tab));
    });
  });

  document.getElementById('btn-guide-prev').addEventListener('click', () => {
    sfx.unlock();
    sfx.playTick(440);
    setActiveTab(activeTab - 1);
  });

  document.getElementById('btn-guide-next').addEventListener('click', () => {
    sfx.unlock();
    sfx.playTick(580);
    setActiveTab(activeTab + 1);
  });

  setupPracticePad();
  setupBodyExplorer();
  setupBulletDemo();
  setupItemShowcase();
  setActiveTab(0);
});
