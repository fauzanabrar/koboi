/**
 * Shared DOM helpers: screen switching, toast notifications, and center duel banners.
 */

const SCREEN_IDS = [
  'screen-menu',
  'screen-online',
  'screen-loadout',
  'screen-hud',
  'screen-gameover',
  'screen-guide'
];

export function showScreen(id) {
  SCREEN_IDS.forEach((screenId) => {
    document.getElementById(screenId).classList.add('hidden');
  });
  if (id) {
    document.getElementById(id).classList.remove('hidden');
  }
}

export function showToast(msg) {
  const box = document.getElementById('toast-box');
  const txt = document.getElementById('toast-msg');
  txt.textContent = msg;
  box.classList.remove('opacity-0', '-translate-y-4');
  box.classList.add('opacity-100', 'translate-y-0');

  clearTimeout(box._tid);
  box._tid = setTimeout(() => {
    box.classList.add('opacity-0', '-translate-y-4');
    box.classList.remove('opacity-100', 'translate-y-0');
  }, 2800);
}

export function setCenterBanner(title, sub = '', colorClass = 'text-amber-300') {
  const wrap = document.getElementById('center-banner');
  const titleEl = document.getElementById('center-banner-title');
  const subEl = document.getElementById('center-banner-sub');

  if (!title) {
    wrap.classList.add('hidden');
    return;
  }

  wrap.classList.remove('hidden');
  titleEl.className = `font-western text-5xl sm:text-7xl drop-shadow-[0_6px_0_#451a03] animate-pop ${colorClass}`;
  void titleEl.offsetWidth; // Restart pop animation
  titleEl.textContent = title;

  if (sub) {
    subEl.textContent = sub;
    subEl.classList.remove('hidden');
  } else {
    subEl.classList.add('hidden');
  }
}
