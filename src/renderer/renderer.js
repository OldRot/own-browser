'use strict';

const elementIds = [
  'tabs', 'new-tab', 'back', 'forward', 'reload', 'home', 'address', 'loading', 'bookmark', 'capture', 'zoom-level', 'address-suggestions', 'workspace-chip', 'workspace-name', 'workspace-menu',
  'history', 'bookmarks', 'downloads', 'permissions', 'settings', 'panel', 'panel-title', 'panel-list', 'panel-close',
  'clear-history', 'toast', 'minimize', 'maximize', 'close', 'security-mark',
  'findbar', 'find-input', 'find-count', 'find-prev', 'find-next', 'find-close',
  'newtab-page', 'newtab-form', 'newtab-input', 'tab-context-menu', 'newtab-tiles', 'newtab-add-form', 'newtab-add-name', 'newtab-add-url', 'newtab-add-cancel', 'newtab-canvas',
  'command-palette', 'command-input', 'command-list'
];
const elements = Object.fromEntries(elementIds.map((id) => [
  id.replace(/-([a-z])/g, (_match, letter) => letter.toUpperCase()),
  document.getElementById(id)
]));

let state = {
  tabs: [], activeId: null, bookmarks: [], history: [], downloads: [], permissions: [], workspaces: [], activeWorkspaceId: null,
  settings: { searchEngine: 'google', theme: 'dark', homepage: 'google', trackerBlocking: true, httpsOnly: false, tabSleepMinutes: 0, verticalTabs: false, customShortcuts: [], background: 'minimal-fox', animatedBackground: true, memorySaver: false }
};
let panelMode = 'bookmarks';
let panelTrigger = null;
let pendingTabFocus = null;
let lastTabsSignature = null;
let lastActiveId = null;
let lastNewTabBlank = false;
let clearDataArmed = false;
let contextTabId = null;
let toastTimer;

const action = async (name, payload) => {
  try {
    return await window.browserAPI.action(name, payload);
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Bilinmeyen işlem hatası';
    showToast(message.includes('Yetkisiz') ? 'İşlem reddedildi' : 'İşlem tamamlanamadı');
    console.error(`[renderer] ${name} failed:`, error);
    return null;
  }
};
const activeTab = () => state.tabs.find((tab) => tab.id === state.activeId);

function applyTheme() {
  document.documentElement.dataset.theme = state.settings?.theme === 'light' ? 'light' : 'dark';
}

const BACKGROUND_IDS = [
  'castle', 'forest-fox', 'moon-sea', 'city', 'dunes',
  'snow-aurora', 'space', 'sakura', 'volcano', 'minimal-fox'
];

let appliedBackgroundId = null;
let appliedAnimatedPref = null;

function applyBackground() {
  const id = BACKGROUND_IDS.includes(state.settings?.background) && state.settings.background !== 'castle' ? state.settings.background : 'minimal-fox';
  const url = `url("assets/wallpapers/${id}.jpg")`;
  if (elements.newtabPage.style.backgroundImage !== url) {
    elements.newtabPage.style.backgroundImage = url;
  }
  // Animasyon yalnızca tema/tercih değişince (veya durmuşsa) yeniden başlar;
  // her render'da yeniden başlatmak kare sayacını ve parçacıkları sıfırlar.
  const wantAnimated = state.settings?.animatedBackground !== false;
  if (!elements.newtabPage.hidden && (appliedBackgroundId !== id || appliedAnimatedPref !== wantAnimated || (wantAnimated && !ntpAnim))) {
    appliedBackgroundId = id;
    appliedAnimatedPref = wantAnimated;
    startNewTabAnimation(id);
  }
  return id;
}

function applyVerticalTabs() {
  const on = state.settings?.verticalTabs === true;
  document.body.classList.toggle('vertical-tabs', on);
  action('set-left-inset', { width: on ? 240 : 0 });
}

function showToast(message) {
  elements.toast.textContent = message;
  elements.toast.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => elements.toast.classList.remove('show'), 2200);
}

function renderTabs() {
  const signature = JSON.stringify([state.activeId, state.tabs]);
  if (signature === lastTabsSignature) return;
  lastTabsSignature = signature;
  const focusedTabId = elements.tabs.contains(document.activeElement)
    ? document.activeElement.closest?.('[data-tab-id]')?.dataset.tabId ?? document.activeElement.dataset?.tabId ?? null
    : null;
  if (pendingTabFocus && !state.tabs.some((tab) => tab.id === pendingTabFocus)) pendingTabFocus = null;
  elements.tabs.replaceChildren();
  for (const tab of state.tabs) {
    const item = document.createElement('div');
    item.className = `tab${tab.id === state.activeId ? ' active' : ''}${tab.pinned ? ' pinned' : ''}${tab.discarded ? ' discarded' : ''}`;
    item.title = tab.title;
    item.dataset.tabId = tab.id;
    item.setAttribute('role', 'tab');
    item.setAttribute('aria-selected', String(tab.id === state.activeId));
    item.setAttribute('aria-label', tab.title);
    item.tabIndex = tab.id === state.activeId ? 0 : -1;

    const icon = document.createElement(tab.favicon ? 'img' : 'span');
    icon.className = 'tab-favicon';
    if (tab.favicon) icon.src = tab.favicon;
    else icon.textContent = '●';

    const title = document.createElement('span');
    title.className = 'tab-title';
    const rawTitle = tab.recovering ? 'Yeniden yükleniyor…' : (tab.loading ? 'Yükleniyor…' : tab.title);
    title.textContent = tab.discarded ? `💤 ${rawTitle}` : rawTitle;

    const close = document.createElement('button');
    close.className = 'tab-close';
    close.tabIndex = -1;
    close.textContent = '×';
    close.title = 'Sekmeyi kapat';
    close.setAttribute('aria-label', `${tab.title} sekmesini kapat`);
    close.addEventListener('click', (event) => {
      event.stopPropagation();
      action('close-tab', { id: tab.id });
    });

    item.append(icon, title);
    if (tab.muted) {
      const muted = document.createElement('span');
      muted.className = 'tab-muted';
      muted.textContent = '🔇';
      muted.setAttribute('aria-label', 'Ses kapatılmış');
      item.append(muted);
    } else if (tab.audible) {
      const audible = document.createElement('span');
      audible.className = 'tab-muted';
      audible.textContent = '🔊';
      audible.setAttribute('aria-label', 'Ses çalınıyor');
      item.append(audible);
    }
    item.append(close);
    item.addEventListener('click', () => action('activate-tab', { id: tab.id }));
    item.addEventListener('auxclick', (event) => {
      if (event.button === 1 && !tab.pinned) {
        event.preventDefault();
        action('close-tab', { id: tab.id });
      }
    });
    item.addEventListener('keydown', (event) => {
      if (event.target !== item) return;
      if (event.key === 'Enter' || event.key === ' ') {
        event.preventDefault();
        action('activate-tab', { id: tab.id });
        return;
      }
      if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) return;
      event.preventDefault();
      const tabs = [...elements.tabs.querySelectorAll('[role="tab"]')];
      const index = tabs.indexOf(item);
      let nextIndex = index;
      if (event.key === 'ArrowRight') nextIndex = (index + 1) % tabs.length;
      if (event.key === 'ArrowLeft') nextIndex = (index - 1 + tabs.length) % tabs.length;
      if (event.key === 'Home') nextIndex = 0;
      if (event.key === 'End') nextIndex = tabs.length - 1;
      const next = tabs[nextIndex];
      if (!next) return;
      pendingTabFocus = next.dataset.tabId;
      action('activate-tab', { id: next.dataset.tabId });
    });
    elements.tabs.append(item);
  }
  if (focusedTabId && !pendingTabFocus) {
    elements.tabs.querySelector(`[data-tab-id="${focusedTabId}"]`)?.focus();
  }
  if (pendingTabFocus && state.activeId === pendingTabFocus) {
    const target = elements.tabs.querySelector(`[data-tab-id="${pendingTabFocus}"]`);
    pendingTabFocus = null;
    target?.focus();
  }
}

function renderToolbar() {
  const tab = activeTab();
  if (document.activeElement !== elements.address) {
    elements.address.value = tab?.url === 'about:blank' ? '' : (tab?.url ?? '');
  }
  elements.loading.hidden = !tab?.loading;
  const isLoading = tab?.loading === true;
  elements.reload.textContent = isLoading ? '⏹' : '↻';
  elements.reload.title = isLoading ? 'Durdur' : 'Yenile (Ctrl+R)';
  elements.reload.setAttribute('aria-label', isLoading ? 'Durdur' : 'Yenile');
  const zoomPct = tab?.zoomFactor ? Math.round(tab.zoomFactor * 100) : 100;
  elements.zoomLevel.hidden = !(tab && zoomPct !== 100);
  elements.zoomLevel.textContent = `%${zoomPct}`;
  const secure = tab?.url?.startsWith('https://') ?? false;
  const insecure = tab?.url?.startsWith('http://') ?? false;
  elements.securityMark.textContent = secure ? '◆' : '◇';
  elements.securityMark.classList.toggle('insecure', Boolean(tab?.errorUrl) || insecure);
  elements.securityMark.title = secure && !tab?.errorUrl
    ? 'Güvenli HTTPS bağlantısı'
    : tab?.errorUrl
      ? 'Sayfa yüklenemedi'
      : insecure
        ? 'Güvenli olmayan bağlantı'
        : '';
  elements.back.disabled = !tab?.canGoBack;
  elements.forward.disabled = !tab?.canGoForward;
  const canBookmark = Boolean(tab?.url)
    && tab.url !== 'about:blank'
    && !tab.errorUrl
    && /^https?:\/\//.test(tab.url);
  const bookmarked = canBookmark && state.bookmarks.some((item) => item.url === tab?.url);
  elements.bookmark.disabled = !canBookmark;
  elements.bookmark.textContent = bookmarked ? '★' : '☆';
  elements.bookmark.title = !canBookmark
    ? 'Bu sayfa favorilere eklenemez'
    : bookmarked
      ? 'Favorilerden çıkar'
      : 'Favoriye ekle';
  elements.bookmark.setAttribute('aria-label', elements.bookmark.title);
}

const DEFAULT_TILES = [
  { name: 'Google', url: 'https://www.google.com', iconSrc: 'assets/icons/google.png' },
  { name: 'YouTube', url: 'https://www.youtube.com', iconSrc: 'assets/icons/youtube.png' },
  { name: 'GitHub', url: 'https://github.com', iconSrc: 'assets/icons/github.png', iconBg: '#ffffff' },
  { name: 'Wikipedia', url: 'https://tr.wikipedia.org', iconSrc: 'assets/icons/wikipedia.png' },
  { name: 'BBC Türkçe', url: 'https://www.bbc.com/turkce', iconSrc: 'assets/icons/bbc.png' },
  { name: 'Tailless Fox', url: 'https://tailless-fox-archive.onrender.com', iconSrc: 'assets/logo.png' }
];

function tileColorFor(name) {
  const palette = ['#7a4a21', '#276749', '#5b3a8e', '#8f2f26', '#2563eb', '#0f766e'];
  let hash = 0;
  for (const ch of String(name || '?')) hash = (hash * 31 + ch.codePointAt(0)) >>> 0;
  return palette[hash % palette.length];
}

function makeShortcutTile({ name, url, icon, color, iconSrc, iconBg, custom }) {
  const tile = document.createElement('button');
  tile.type = 'button';
  tile.className = 'newtab-tile';
  tile.dataset.url = url;
  tile.title = url;
  tile.setAttribute('aria-label', `${name} aç`);
  const iconEl = document.createElement('span');
  iconEl.className = 'newtab-tile-icon';
  if (iconBg) iconEl.style.background = iconBg;
  if (iconSrc) {
    const img = document.createElement('img');
    img.src = iconSrc;
    img.alt = '';
    img.width = 34;
    img.height = 34;
    img.draggable = false;
    iconEl.append(img);
  } else {
    iconEl.style.background = color || tileColorFor(name);
    iconEl.textContent = icon || String(name || '?').trim().charAt(0).toLocaleUpperCase('tr-TR');
  }
  const label = document.createElement('span');
  label.className = 'newtab-tile-label';
  label.textContent = name;
  tile.append(iconEl, label);
  if (custom) {
    const remove = document.createElement('button');
    remove.type = 'button';
    remove.className = 'newtab-tile-remove';
    remove.textContent = '×';
    remove.title = 'Kısayolu kaldır';
    remove.setAttribute('aria-label', `${name} kısayolunu kaldır`);
    remove.addEventListener('click', async (event) => {
      event.stopPropagation();
      const next = (state.settings.customShortcuts || []).filter((item) => item.url !== url);
      const result = await action('update-settings', { customShortcuts: next });
      if (result) {
        state.settings = result;
        renderNewTabTiles();
        showToast('Kısayol kaldırıldı');
      }
    });
    tile.append(remove);
  }
  tile.addEventListener('click', () => {
    if (activeTab()) action('navigate', { id: state.activeId, url });
  });
  return tile;
}

function renderNewTabTiles() {
  elements.newtabTiles.replaceChildren();
  for (const tile of DEFAULT_TILES) elements.newtabTiles.append(makeShortcutTile(tile));
  for (const shortcut of state.settings?.customShortcuts || []) {
    elements.newtabTiles.append(makeShortcutTile({
      ...shortcut,
      icon: String(shortcut.name || '?').trim().charAt(0).toLocaleUpperCase('tr-TR'),
      color: tileColorFor(shortcut.name),
      custom: true
    }));
  }
  const addTile = document.createElement('button');
  addTile.type = 'button';
  addTile.className = 'newtab-tile';
  addTile.setAttribute('aria-label', 'Kısayol ekle');
  const addIcon = document.createElement('span');
  addIcon.className = 'newtab-tile-icon';
  addIcon.textContent = '+';
  const addLabel = document.createElement('span');
  addLabel.className = 'newtab-tile-label';
  addLabel.textContent = 'Kısayol ekle';
  addTile.append(addIcon, addLabel);
  addTile.addEventListener('click', () => {
    elements.newtabAddForm.hidden = false;
    elements.newtabAddName.focus();
  });
  elements.newtabTiles.append(addTile);
}

const NTP_THEME_FX = {
  castle: { stars: true, fall: { kind: 'ember', count: 22, ox: 0.5, oy: 0.42 }, meteor: true },
  'forest-fox': { stars: true, fall: { kind: 'leaf', count: 26 }, fireflies: 20, mist: true, swayTrees: true, meteor: true },
  'moon-sea': { stars: true, beam: { x: 0.802, y: 0.555 }, meteor: true },
  city: { stars: true, meteor: true, flicker: true },
  dunes: { fall: { kind: 'dust', count: 36 }, glow: { x: 0.5, y: 0.56, r: 230, color: '255,205,140' } },
  'snow-aurora': { fall: { kind: 'snow', count: 130 }, aurora: true },
  space: { stars: true, atom: true, meteor: true },
  sakura: { fall: { kind: 'petal', count: 60 } },
  volcano: { fall: { kind: 'ember', count: 48, ox: 0.5, oy: 0.34 }, glow: { x: 0.5, y: 0.36, r: 190, color: '255,140,60' } },
  'minimal-fox': { stars: true, fall: { kind: 'firefly', count: 10 }, mist: true, meteor: true }
};
let ntpAnim = null;

function stopNewTabAnimation() {
  if (ntpAnim?.raf) cancelAnimationFrame(ntpAnim.raf);
  ntpAnim = null;
}

function startNewTabAnimation(themeId) {
  stopNewTabAnimation();
  const canvas = elements.newtabCanvas;
  if (!canvas) return;
  canvas.dataset.theme = themeId || 'minimal-fox';
  if (state.settings?.animatedBackground === false) {
    canvas.hidden = true;
    canvas.dataset.frames = '0';
    return;
  }
  canvas.hidden = false;
  const ctx = canvas.getContext('2d');
  if (!ctx) return;
  const parent = elements.newtabPage;
  const fx = NTP_THEME_FX[themeId] || NTP_THEME_FX.castle;
  let seed = 987654321;
  const rnd = () => {
    seed = (seed * 1103515245 + 12345) & 0x7fffffff;
    return seed / 0x7fffffff;
  };
  const W = () => parent.clientWidth || 1;
  const H = () => parent.clientHeight || 1;
  function resize() {
    const dpr = Math.min(window.devicePixelRatio || 1, 1.5);
    canvas.width = Math.max(2, Math.round(W() * dpr));
    canvas.height = Math.max(2, Math.round(H() * dpr));
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  }
  resize();
  const starArr = fx.stars
    ? Array.from({ length: 110 }, () => ({ x: rnd(), y: rnd() * 0.62, r: 0.7 + rnd() * 1.3, ph: rnd() * 6.28, sp: 0.6 + rnd() * 1.6 }))
    : [];
  const flickers = fx.flicker
    ? Array.from({ length: 46 }, () => ({ x: rnd(), y: 0.45 + rnd() * 0.5, w: 3 + rnd() * 3, h: 5 + rnd() * 6 }))
    : [];
  function spawn(kind, initial) {
    const w = W(); const h = H();
    if (kind === 'snow') return { x: rnd() * w, y: initial ? rnd() * h : -12, vy: 26 + rnd() * 42, vx: -6 + rnd() * 12, r: 1 + rnd() * 2.2, ph: rnd() * 6.28, sw: 10 + rnd() * 18 };
    if (kind === 'petal') return { x: rnd() * w, y: initial ? rnd() * h : -14, vy: 20 + rnd() * 30, vx: 10 + rnd() * 26, size: 4 + rnd() * 5, rot: rnd() * 6.28, vr: (rnd() - 0.5) * 2.4 };
    if (kind === 'ember') {
      const ox = (fx.fall?.ox ?? 0.5) * w; const oy = (fx.fall?.oy ?? 0.4) * h;
      return { x: ox + (rnd() - 0.5) * 60, y: initial ? oy + rnd() * h * 0.18 : oy + rnd() * 10, vy: -(20 + rnd() * 42), vx: (rnd() - 0.5) * 22, age: 0, ttl: 2 + rnd() * 2.5 };
    }
    if (kind === 'firefly') return { x: rnd() * w, y: h * (0.35 + rnd() * 0.55), ph: rnd() * 6.28, sp: 0.3 + rnd() * 0.7, r: 1.8 };
    if (kind === 'leaf') return { x: rnd() * w, y: initial ? rnd() * h : -14, ph: rnd() * 6.28, rot: rnd() * 6.28, vr: (rnd() - 0.5) * 3, size: 4 + rnd() * 4, ci: Math.floor(rnd() * 3) };
    return { x: rnd() * w, y: rnd() * h, vy: (rnd() - 0.5) * 8, vx: 16 + rnd() * 30, r: 1 + rnd() * 1.6 };
  }
  const fallKind = fx.fall?.kind;
  let particles = [];
  function initParticles() {
    particles = fallKind ? Array.from({ length: fx.fall.count || 0 }, () => spawn(fallKind, true)) : [];
  }
  initParticles();
  const fireflies = fx.fireflies ? Array.from({ length: fx.fireflies }, () => spawn('firefly', true)) : [];
  function drawSwayPines(t) {
    if (!fx.swayTrees) return;
    const trees = [
      { x: 0.045, h: 0.44, ph: 0 },
      { x: 0.115, h: 0.32, ph: 1.7 },
      { x: 0.955, h: 0.47, ph: 3.1 },
      { x: 0.885, h: 0.34, ph: 4.6 }
    ];
    for (const tree of trees) {
      ctx.save();
      ctx.translate(tree.x * W(), H());
      ctx.rotate(Math.sin(t * 0.9 + tree.ph) * 0.018 + Math.sin(t * 0.37 + tree.ph) * 0.008);
      const th = H() * tree.h;
      ctx.fillStyle = '#04070a';
      ctx.fillRect(-th * 0.012, -th * 0.16, th * 0.024, th * 0.16);
      for (let i = 0; i < 4; i++) {
        const frac = 0.42 + i * 0.19;
        const tw = th * 0.36 * (1.06 - frac * 0.62);
        const topY = -th * frac;
        const botY = topY + th * 0.30;
        ctx.beginPath();
        ctx.moveTo(-tw, botY);
        ctx.lineTo(tw, botY);
        ctx.lineTo(0, topY - th * 0.18);
        ctx.closePath();
        ctx.fill();
      }
      ctx.restore();
    }
  }
  let meteor = null;
  let nextMeteorAt = 3 + rnd() * 4;
  function drawMeteor(t, dt) {
    if (!meteor && t > nextMeteorAt) {
      meteor = { x: W() * (0.3 + rnd() * 0.6), y: 30 + rnd() * 120, vx: -(320 + rnd() * 220), vy: 150 + rnd() * 90, life: 1 };
    }
    if (!meteor) return;
    meteor.x += meteor.vx * dt;
    meteor.y += meteor.vy * dt;
    meteor.life -= dt * 0.45;
    if (meteor.life <= 0 || meteor.x < -160 || meteor.y > H()) {
      meteor = null;
      nextMeteorAt = t + 4 + rnd() * 6;
      return;
    }
    const tailX = meteor.x - meteor.vx * 0.35;
    const tailY = meteor.y - meteor.vy * 0.35;
    const grad = ctx.createLinearGradient(meteor.x, meteor.y, tailX, tailY);
    grad.addColorStop(0, `rgba(255,255,255,${0.9 * meteor.life})`);
    grad.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.strokeStyle = grad;
    ctx.lineWidth = 2.2;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(meteor.x, meteor.y);
    ctx.lineTo(tailX, tailY);
    ctx.stroke();
  }
  function draw(t, dt) {
    const w = W(); const h = H();
    const wind = Math.sin(t * 0.6) * 0.6 + Math.sin(t * 1.7 + 1.3) * 0.4;
    ctx.clearRect(0, 0, w, h);
    if (fx.aurora) {
      const bands = [
        { y: h * 0.2, amp: 26, rgba: '70,230,170', ph: 0 },
        { y: h * 0.3, amp: 34, rgba: '80,180,240', ph: 2.1 }
      ];
      for (const band of bands) {
        const grad = ctx.createLinearGradient(0, band.y - 30, 0, band.y + 190);
        grad.addColorStop(0, `rgba(${band.rgba},0.20)`);
        grad.addColorStop(1, `rgba(${band.rgba},0)`);
        ctx.fillStyle = grad;
        ctx.beginPath();
        ctx.moveTo(0, band.y + Math.sin(t * 0.35 + band.ph) * band.amp);
        for (let x = 0; x <= w; x += 40) {
          ctx.lineTo(x, band.y + Math.sin(x / 300 + t * 0.5 + band.ph) * band.amp);
        }
        ctx.lineTo(w, band.y + 190);
        ctx.lineTo(0, band.y + 190);
        ctx.closePath();
        ctx.fill();
      }
    }
    if (fx.glow) {
      const gx = fx.glow.x * w; const gy = fx.glow.y * h;
      const rr = fx.glow.r * Math.min(1, w / 1600) + 30;
      const alpha = 0.16 + 0.06 * Math.sin(t * 1.4);
      const grad = ctx.createRadialGradient(gx, gy, 0, gx, gy, rr);
      grad.addColorStop(0, `rgba(${fx.glow.color},${alpha})`);
      grad.addColorStop(1, `rgba(${fx.glow.color},0)`);
      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.arc(gx, gy, rr, 0, Math.PI * 2);
      ctx.fill();
    }
    if (fx.beam) {
      const bx = fx.beam.x * w; const by = fx.beam.y * h;
      ctx.save();
      ctx.translate(bx, by);
      ctx.rotate(Math.sin(t * 0.45) * 0.55);
      const len = Math.min(w * 0.42, 640);
      const grad = ctx.createLinearGradient(0, 0, len, 0);
      grad.addColorStop(0, 'rgba(255,224,150,0.20)');
      grad.addColorStop(1, 'rgba(255,224,150,0)');
      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.lineTo(len, -30);
      ctx.lineTo(len, 30);
      ctx.closePath();
      ctx.fill();
      ctx.restore();
    }
    if (fx.atom) {
      const cx = w * 0.16; const cy = h * 0.30;
      const R = Math.min(w, h) * 0.17;
      for (let k = 0; k < 3; k++) {
        const rot = k * Math.PI / 3 + t * 0.05;
        ctx.strokeStyle = 'rgba(150,200,255,0.35)';
        ctx.lineWidth = 1.4;
        ctx.beginPath();
        ctx.ellipse(cx, cy, R, R * 0.38, rot, 0, Math.PI * 2);
        ctx.stroke();
        const th = t * 1.6 + k * 2.1;
        const lx = Math.cos(th) * R;
        const ly = Math.sin(th) * R * 0.38;
        const ex = cx + lx * Math.cos(rot) - ly * Math.sin(rot);
        const ey = cy + lx * Math.sin(rot) + ly * Math.cos(rot);
        ctx.fillStyle = 'rgba(190,220,255,0.95)';
        ctx.beginPath();
        ctx.arc(ex, ey, 3, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.fillStyle = 'rgba(210,230,255,0.95)';
      ctx.beginPath();
      ctx.arc(cx, cy, 4, 0, Math.PI * 2);
      ctx.fill();
    }
    for (const s of starArr) {
      const a = 0.25 + 0.6 * Math.abs(Math.sin(t * s.sp + s.ph));
      ctx.fillStyle = `rgba(255,252,240,${a})`;
      ctx.beginPath();
      ctx.arc(s.x * w, s.y * h, s.r, 0, Math.PI * 2);
      ctx.fill();
    }
    for (const f of flickers) {
      ctx.fillStyle = Math.random() < 0.5 ? 'rgba(255,196,110,0.85)' : 'rgba(255,196,110,0.15)';
      ctx.fillRect(f.x * w, f.y * h, f.w, f.h);
    }
    if (fx.mist) {
      for (let i = 0; i < 3; i++) {
        const bandY = h * (0.58 + i * 0.10) + Math.sin(t * 0.3 + i * 1.7) * 6;
        const span = w + 560;
        const cx = ((t * (14 + i * 9) + i * 430) % span) - 280;
        const grad = ctx.createLinearGradient(cx - 280, 0, cx + 280, 0);
        grad.addColorStop(0, 'rgba(220,235,245,0)');
        grad.addColorStop(0.5, `rgba(220,235,245,${0.05 + i * 0.02})`);
        grad.addColorStop(1, 'rgba(220,235,245,0)');
        ctx.fillStyle = grad;
        ctx.beginPath();
        ctx.ellipse(cx, bandY, 280, 26, 0, 0, Math.PI * 2);
        ctx.fill();
      }
    }
    if (fallKind) {
      for (let i = 0; i < particles.length; i++) {
        const p = particles[i];
        if (fallKind === 'snow') {
          p.y += p.vy * dt;
          p.x += (p.vx + wind * 10 + Math.sin(t * 1.3 + p.ph) * p.sw) * dt;
          if (p.y > h + 12) particles[i] = spawn('snow', false);
          ctx.fillStyle = 'rgba(255,255,255,0.85)';
          ctx.beginPath(); ctx.arc(p.x, p.y, p.r, 0, Math.PI * 2); ctx.fill();
        } else if (fallKind === 'petal') {
          p.y += p.vy * dt;
          p.x += (p.vx + wind * 26) * dt;
          p.rot += p.vr * dt;
          if (p.y > h + 16 || p.x > w + 16) particles[i] = spawn('petal', false);
          ctx.save();
          ctx.translate(p.x, p.y);
          ctx.rotate(p.rot);
          ctx.fillStyle = 'rgba(250,196,208,0.85)';
          ctx.beginPath();
          ctx.ellipse(0, 0, p.size, p.size * 0.62, 0, 0, Math.PI * 2);
          ctx.fill();
          ctx.restore();
        } else if (fallKind === 'ember') {
          p.age += dt;
          p.x += p.vx * dt;
          p.y += p.vy * dt;
          if (p.age > p.ttl || p.y < -12) particles[i] = spawn('ember', false);
          const a = Math.max(0, 1 - p.age / p.ttl);
          ctx.fillStyle = `rgba(255,${140 + Math.floor(60 * a)},70,${0.35 + 0.6 * a})`;
          ctx.beginPath(); ctx.arc(p.x, p.y, 2.2, 0, Math.PI * 2); ctx.fill();
        } else if (fallKind === 'leaf') {
          p.y += (14 + Math.sin(t * 1.3 + p.ph) * 10) * dt;
          p.x += (10 + wind * 34 + Math.sin(t * 2 + p.ph) * 12) * dt;
          p.rot += p.vr * dt;
          if (p.y > h + 16 || p.x > w + 16) particles[i] = spawn('leaf', false);
          const leafColors = ['#7a8b4f', '#a08444', '#5c7040'];
          ctx.save();
          ctx.translate(p.x, p.y);
          ctx.rotate(p.rot);
          ctx.fillStyle = leafColors[p.ci % leafColors.length];
          ctx.beginPath();
          ctx.ellipse(0, 0, p.size, p.size * 0.55, 0, 0, Math.PI * 2);
          ctx.fill();
          ctx.restore();
        } else if (fallKind === 'firefly') {
          const fx2 = p.x + Math.sin(t * p.sp + p.ph) * 26;
          const fy2 = p.y + Math.cos(t * p.sp * 0.8 + p.ph) * 18;
          const a = 0.25 + 0.65 * Math.abs(Math.sin(t * p.sp * 1.7 + p.ph));
          ctx.fillStyle = `rgba(190,240,150,${a})`;
          ctx.shadowColor = 'rgba(170,240,140,0.8)';
          ctx.shadowBlur = 8;
          ctx.beginPath(); ctx.arc(fx2, fy2, p.r, 0, Math.PI * 2); ctx.fill();
          ctx.shadowBlur = 0;
        } else {
          p.x += (p.vx + wind * 22) * dt;
          p.y += p.vy * dt;
          if (p.x > w + 12) particles[i] = spawn('dust', false);
          if (p.x < -12) p.x = w + 10;
          ctx.fillStyle = 'rgba(255,220,170,0.5)';
          ctx.beginPath(); ctx.arc(p.x, p.y, p.r, 0, Math.PI * 2); ctx.fill();
        }
      }
    }
    for (const p of fireflies) {
      const fx2 = p.x + Math.sin(t * p.sp + p.ph) * 26;
      const fy2 = p.y + Math.cos(t * p.sp * 0.8 + p.ph) * 18;
      const a = 0.25 + 0.65 * Math.abs(Math.sin(t * p.sp * 1.7 + p.ph));
      ctx.fillStyle = `rgba(190,240,150,${a})`;
      ctx.shadowColor = 'rgba(170,240,140,0.8)';
      ctx.shadowBlur = 8;
      ctx.beginPath(); ctx.arc(fx2, fy2, p.r, 0, Math.PI * 2); ctx.fill();
      ctx.shadowBlur = 0;
    }
    if (fx.meteor) drawMeteor(t, dt);
    drawSwayPines(t);
  }
  const reduced = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches === true;
  let frames = 0;
  let last = performance.now();
  canvas.dataset.frames = '0';
  if (reduced) {
    draw(0, 0);
    return;
  }
  function loop(now) {
    const dt = Math.min(0.05, (now - last) / 1000);
    last = now;
    draw(now / 1000, dt);
    frames += 1;
    if (frames % 30 === 0) canvas.dataset.frames = String(frames);
    ntpAnim.raf = requestAnimationFrame(loop);
  }
  ntpAnim = {
    raf: requestAnimationFrame(loop),
    resize() {
      resize();
      initParticles();
    }
  };
}
window.addEventListener('resize', () => ntpAnim?.resize?.());

function updateNewTabPage() {
  const tab = activeTab();
  const isBlank = Boolean(tab && tab.url === 'about:blank');
  elements.newtabPage.hidden = !isBlank;
  if (!isBlank) stopNewTabAnimation();
  if (isBlank) applyBackground();
  if (isBlank && !lastNewTabBlank) {
    renderNewTabTiles();
    elements.newtabInput.focus();
  }
  lastNewTabBlank = isBlank;
}

let renderQueued = false;
function render() {
  if (renderQueued) return;
  renderQueued = true;
  setTimeout(() => {
    renderQueued = false;
    renderNow();
  }, 0);
}

function renderNow() {
  const activeChanged = state.activeId !== lastActiveId;
  const previousActiveId = lastActiveId;
  lastActiveId = state.activeId;
  renderTabs();
  renderWorkspaceChip();
  renderToolbar();
  updateNewTabPage();
  if (activeChanged && !elements.findbar.hidden) {
    clearTimeout(findTimer);
    elements.findCount.textContent = '';
    if (previousActiveId && previousActiveId !== state.activeId) {
      action('stop-find-in-page', { id: previousActiveId });
    }
    if (elements.findInput.value) runFind();
  }
  if (!elements.panel.hidden) {
    const focused = document.activeElement;
    const settingsSelectFocused = panelMode === 'settings'
      && focused?.tagName === 'SELECT'
      && elements.panel.contains(focused);
    if (!settingsSelectFocused) renderPanel();
  }
}

function capturePanelFocus() {
  if (!elements.panel.contains(document.activeElement)) return null;
  const focusable = focusablePanelElements();
  return {
    id: document.activeElement.id || null,
    index: focusable.indexOf(document.activeElement),
    scrollTop: elements.panel.scrollTop
  };
}

function restorePanelFocus(saved) {
  if (!saved) return;
  elements.panel.scrollTop = saved.scrollTop;
  if (saved.id) {
    const byId = document.getElementById(saved.id);
    if (byId && elements.panel.contains(byId)) {
      byId.focus();
      return;
    }
  }
  if (saved.index < 0) return;
  const focusable = focusablePanelElements();
  focusable[Math.min(saved.index, focusable.length - 1)]?.focus();
}

function renderPanel() {
  const savedFocus = capturePanelFocus();
  try {
    renderPanelContent();
  } finally {
    restorePanelFocus(savedFocus);
  }
}

function renderPanelContent() {
  const titles = { bookmarks: 'Favoriler', history: 'Geçmiş', downloads: 'İndirmeler', permissions: 'Site izinleri', settings: 'Ayarlar' };
  elements.panelTitle.textContent = titles[panelMode];
  elements.clearHistory.hidden = panelMode !== 'history';
  elements.panelList.replaceChildren();

  if (panelMode === 'downloads') return renderDownloads();
  if (panelMode === 'permissions') return renderPermissions();
  if (panelMode === 'settings') return renderSettings();

  const items = panelMode === 'bookmarks' ? state.bookmarks : state.history;
  if (items.length === 0) {
    const empty = document.createElement('p');
    empty.className = 'panel-item-url';
    empty.textContent = panelMode === 'bookmarks' ? 'Henüz favoriniz yok.' : 'Henüz geçmiş kaydı yok.';
    elements.panelList.append(empty);
    return;
  }

  for (const item of items.slice(0, 100)) {
    const row = document.createElement('div');
    row.className = 'panel-item';
    row.setAttribute('role', 'button');
    row.tabIndex = 0;
    const icon = document.createElement('span');
    icon.className = 'panel-item-icon';
    icon.textContent = panelMode === 'bookmarks' ? '★' : '↗';
    const copy = document.createElement('div');
    copy.className = 'panel-item-copy';
    const title = document.createElement('div');
    title.className = 'panel-item-title';
    title.textContent = item.title || item.url;
    const url = document.createElement('div');
    url.className = 'panel-item-url';
    url.textContent = item.url;
    copy.append(title, url);
    row.append(icon, copy);

    if (panelMode === 'bookmarks') {
      const remove = document.createElement('button');
      remove.className = 'panel-remove';
      remove.textContent = '×';
      remove.title = 'Favoriyi kaldır';
      remove.setAttribute('aria-label', 'Favoriyi kaldır');
      remove.addEventListener('click', async (event) => {
        event.stopPropagation();
        const result = await action('remove-bookmark', { id: item.id });
        if (!result) return;
        state.bookmarks = result.items;
        render();
      });
      row.append(remove);
    }

    const openLibraryItem = async () => {
      const tab = await action('new-tab', { url: item.url });
      if (!tab) return;
      state.activeId = tab.id;
      closePanel({ restoreFocus: false });
      render();
    };
    row.addEventListener('click', openLibraryItem);
    row.addEventListener('keydown', (event) => {
      if (event.key !== 'Enter' && event.key !== ' ') return;
      if (event.target !== row) return;
      event.preventDefault();
      openLibraryItem();
    });
    elements.panelList.append(row);
  }
  if (items.length > 100) {
    const more = document.createElement('div');
    more.className = 'panel-item-url';
    more.style.textAlign = 'center';
    more.textContent = `… ve ${items.length - 100} kayıt daha`;
    elements.panelList.append(more);
  }
}

function renderDownloads() {
  if (state.downloads.length === 0) {
    const empty = document.createElement('p');
    empty.className = 'panel-item-url';
    empty.textContent = 'Henüz indirme yok.';
    elements.panelList.append(empty);
    return;
  }
  for (const item of state.downloads) {
    const row = document.createElement('div');
    row.className = 'panel-item';
    const copy = document.createElement('div');
    copy.className = 'panel-item-copy';
    const title = document.createElement('div');
    title.className = 'panel-item-title';
    title.textContent = item.filename;
    const status = document.createElement('div');
    status.className = 'panel-item-url';
    const percent = item.totalBytes ? Math.round(item.receivedBytes / item.totalBytes * 100) : 0;
    const stateLabels = {
      downloading: 'İndiriliyor',
      paused: 'Duraklatıldı',
      interrupted: 'Kesildi',
      completed: 'Tamamlandı',
      cancelled: 'İptal edildi'
    };
    status.textContent = item.state === 'completed'
      ? stateLabels.completed
      : `${stateLabels[item.state] ?? item.state} · %${percent}`;
    copy.append(title, status);
    row.append(copy);
    const canControl = item.state === 'downloading' || item.state === 'paused' || (item.state === 'interrupted' && item.canResume);
    if (canControl) {
      const controls = document.createElement('div');
      controls.className = 'download-actions';
      if ((item.state === 'paused' || item.state === 'interrupted') && item.canResume) {
        const resume = document.createElement('button');
        resume.className = 'panel-remove';
        resume.textContent = '▶';
        resume.title = 'İndirmeye devam et';
        resume.setAttribute('aria-label', 'İndirmeye devam et');
        resume.addEventListener('click', async (event) => {
          event.stopPropagation();
          await action('resume-download', { id: item.id });
        });
        controls.append(resume);
      } else if (item.state === 'downloading') {
        const pause = document.createElement('button');
        pause.className = 'panel-remove';
        pause.textContent = 'Ⅱ';
        pause.title = 'İndirmeyi duraklat';
        pause.setAttribute('aria-label', 'İndirmeyi duraklat');
        pause.addEventListener('click', async (event) => {
          event.stopPropagation();
          await action('pause-download', { id: item.id });
        });
        controls.append(pause);
      }
      const cancel = document.createElement('button');
      cancel.className = 'panel-remove';
      cancel.textContent = '×';
      cancel.title = 'İndirmeyi iptal et';
      cancel.setAttribute('aria-label', 'İndirmeyi iptal et');
      cancel.addEventListener('click', async (event) => {
        event.stopPropagation();
        await action('cancel-download', { id: item.id });
      });
      controls.append(cancel);
      row.append(controls);
    }
    elements.panelList.append(row);
  }
}

function renderPermissions() {
  if (state.permissions.length === 0) {
    const empty = document.createElement('p');
    empty.className = 'panel-item-url';
    empty.textContent = 'Henüz kayıtlı site izni yok.';
    elements.panelList.append(empty);
    return;
  }
  for (const item of state.permissions) {
    const row = document.createElement('div');
    row.className = 'panel-item';
    const copy = document.createElement('div');
    copy.className = 'panel-item-copy';
    const title = document.createElement('div');
    title.className = 'panel-item-title';
    const permissionLabels = {
      'media:video': 'Kamera',
      'media:audio': 'Mikrofon',
      geolocation: 'Konum',
      notifications: 'Bildirim',
      'display-capture': 'Ekran yakalama',
      'clipboard-read': 'Pano okuma',
      'fullscreen': 'Tam ekran'
    };
    title.textContent = permissionLabels[item.permission] ?? item.permission;
    const detail = document.createElement('div');
    detail.className = 'panel-item-url';
    detail.textContent = `${item.origin} · ${item.decision === 'allow' ? 'İzinli' : 'Engelli'}`;
    copy.append(title, detail);
    const remove = document.createElement('button');
    remove.className = 'panel-remove';
    remove.textContent = '×';
    remove.title = 'Kararı kaldır';
    remove.setAttribute('aria-label', 'Site izin kararını kaldır');
    remove.addEventListener('click', async () => {
      const items = await action('remove-permission', {
        origin: item.origin,
        permission: item.permission
      });
      if (!items) return;
      state.permissions = items;
      renderPanel();
    });
    row.append(copy, remove);
    elements.panelList.append(row);
  }
}

function renderSettings() {
  const makeSelect = (id, labelText, options, current, onChange, description) => {
    const row = document.createElement('div');
    row.className = 'settings-row';
    const label = document.createElement('label');
    label.htmlFor = id;
    label.textContent = labelText;
    if (description) label.title = description;
    const select = document.createElement('select');
    select.id = id;
    for (const [value, text] of options) {
      const option = document.createElement('option');
      option.value = value;
      option.textContent = text;
      option.selected = value === current;
      select.append(option);
    }
    select.addEventListener('change', async () => {
      const result = await action('update-settings', onChange(select.value));
      if (!result) {
        renderPanel();
        return;
      }
      state.settings = result;
      applyTheme();
      applyVerticalTabs();
      showToast('Ayarlar kaydedildi');
      renderPanel();
    });
    row.append(label, select);
    return row;
  };

  const searchRow = makeSelect('setting-search-engine', 'Arama motoru', [
    ['google', 'Google'], ['bing', 'Bing'], ['duckduckgo', 'DuckDuckGo']
  ], state.settings.searchEngine, (value) => ({ searchEngine: value }), 'Adres çubuğunda arama için kullanılacak motor');
  const themeRow = makeSelect('setting-theme', 'Tema', [
    ['dark', 'Koyu'], ['light', 'Açık']
  ], state.settings.theme, (value) => ({ theme: value }), 'Koyu temada başlık alanı da koyu kalır');
  const homepageRow = makeSelect('setting-homepage', 'Ana sayfa', [
    ['google', 'Google'], ['duckduckgo', 'DuckDuckGo'], ['github', 'GitHub'], ['blank', 'Boş sayfa']
  ], state.settings.homepage || 'google', (value) => ({ homepage: value }), 'Ana sayfa düğmesinin hedefi');
  const trackerRow = makeSelect('setting-tracker-blocking', 'İzleyici engelleme', [
    ['on', 'Açık'], ['off', 'Kapalı']
  ], state.settings.trackerBlocking === false ? 'off' : 'on', (value) => ({ trackerBlocking: value === 'on' }), 'Bilinen izleyici alan adlarına istekleri engeller');
  const httpsRow = makeSelect('setting-https-only', 'HTTPS-only modu', [
    ['off', 'Kapalı'], ['on', 'Açık']
  ], state.settings.httpsOnly === true ? 'on' : 'off', (value) => ({ httpsOnly: value === 'on' }), 'Herkese açık http gezintilerini https\'e yükseltir (yerel adresler hariç)');
  const sleepRow = makeSelect('setting-tab-sleep', 'Pasif sekmeleri uyut', [
    ['0', 'Kapalı'], ['5', '5 dakika'], ['15', '15 dakika'], ['30', '30 dakika']
  ], String(state.settings.tabSleepMinutes || 0), (value) => ({ tabSleepMinutes: Number(value) }), 'Uzun süre kullanılmayan sekmeler bellekten düşürülür');
  const memoryRow = makeSelect('setting-memory-saver', 'Bellek tasarrufu', [
    ['off', 'Kapalı'], ['on', 'Açık']
  ], state.settings.memorySaver === true ? 'on' : 'off', (value) => ({ memorySaver: value === 'on' }), 'Serbest bellek %15 altına düşünce en eski pasif sekmeler uyutulur');
  const positionRow = makeSelect('setting-tab-position', 'Sekme konumu', [
    ['top', 'Üst'], ['side', 'Yan (dikey)']
  ], state.settings.verticalTabs === true ? 'side' : 'top', (value) => ({ verticalTabs: value === 'side' }), 'Sekmelerin konumu: üst şerit veya sol sütun');
  const backgroundRow = makeSelect('setting-background', 'Yeni sekme arka planı', [
    ['castle', 'Gece Kalesi'], ['forest-fox', 'Tilki Ormanı'], ['moon-sea', 'Ay Denizi'],
    ['city', 'Gece Şehri'], ['dunes', 'Çöl Akşamı'], ['snow-aurora', 'Karlı Aurora'],
    ['space', 'Uzay'], ['sakura', 'Sakura'], ['volcano', 'Volkan'], ['minimal-fox', 'Minimal Tilki']
  ], BACKGROUND_IDS.includes(state.settings.background) && state.settings.background !== 'castle' ? state.settings.background : 'minimal-fox', (value) => ({ background: value }), 'Yeni sekme sayfasının arka plan görseli');
  const animatedRow = makeSelect('setting-animated-background', 'Hareketli arka plan', [
    ['on', 'Açık'], ['off', 'Kapalı']
  ], state.settings.animatedBackground === false ? 'off' : 'on', (value) => ({ animatedBackground: value === 'on' }), 'Arka planda canlı efektler (kar, yaprak, kor…)');

  const makeGroup = (title, rows) => {
    const group = document.createElement('div');
    group.className = 'settings-group';
    const heading = document.createElement('div');
    heading.className = 'settings-group-title';
    heading.textContent = title;
    group.append(heading, ...rows);
    return group;
  };
  elements.panelList.append(
    makeGroup('Genel', [searchRow, homepageRow]),
    makeGroup('Görünüm', [themeRow, positionRow, backgroundRow, animatedRow]),
    makeGroup('Gizlilik', [trackerRow, httpsRow, sleepRow, memoryRow])
  );

  const importRow = document.createElement('div');
  importRow.className = 'settings-row';
  const importLabel = document.createElement('label');
  importLabel.textContent = 'Chrome/Edge verileri';
  const importBtn = document.createElement('button');
  importBtn.type = 'button';
  importBtn.className = 'settings-danger-btn';
  importBtn.textContent = 'İçe aktar';
  importBtn.addEventListener('click', async () => {
    importBtn.disabled = true;
    const result = await action('import-browser-data');
    importBtn.disabled = false;
    if (result) {
      const total = (result.bookmarksAdded || 0) + (result.historyAdded || 0);
      showToast(total > 0
        ? `${result.bookmarksAdded} yer işareti ve ${result.historyAdded} geçmiş kaydı içe aktarıldı`
        : 'İçe aktarılacak yeni veri bulunamadı');
    }
  });
  importRow.append(importLabel, importBtn);

  const clearRow = document.createElement('div');
  clearRow.className = 'settings-danger';
  const clearText = document.createElement('span');
  clearText.textContent = clearDataArmed
    ? 'Emin misiniz? Çerezler ve site verileri silinecek.'
    : 'Çerezler, önbellek ve site verileri';
  clearRow.append(clearText);
  if (!clearDataArmed) {
    const clearBtn = document.createElement('button');
    clearBtn.type = 'button';
    clearBtn.textContent = 'Temizle';
    clearBtn.addEventListener('click', () => { clearDataArmed = true; renderPanel(); });
    clearRow.append(clearBtn);
  } else {
    const confirmBtn = document.createElement('button');
    confirmBtn.type = 'button';
    confirmBtn.className = 'confirm-yes';
    confirmBtn.textContent = 'Evet, temizle';
    confirmBtn.addEventListener('click', async () => {
      const result = await action('clear-browsing-data', { confirm: true });
      clearDataArmed = false;
      if (result) showToast('Tarama verileri temizlendi');
      renderPanel();
    });
    const cancelBtn = document.createElement('button');
    cancelBtn.type = 'button';
    cancelBtn.textContent = 'Vazgeç';
    cancelBtn.addEventListener('click', () => { clearDataArmed = false; renderPanel(); });
    clearRow.append(confirmBtn, cancelBtn);
  }
  elements.panelList.append(makeGroup('Veriler', [importRow, clearRow]));
}

const PANEL_STATE_KEY = 'own-browser-panel-state';

function readPanelState() {
  try {
    const stored = JSON.parse(sessionStorage.getItem(PANEL_STATE_KEY) || 'null');
    if (!stored || typeof stored !== 'object') return null;
    const modes = new Set(['bookmarks', 'history', 'downloads', 'permissions', 'settings']);
    return modes.has(stored.mode) ? stored : null;
  } catch {
    return null;
  }
}

function writePanelState() {
  try {
    sessionStorage.setItem(PANEL_STATE_KEY, JSON.stringify({
      mode: panelMode,
      open: !elements.panel.hidden
    }));
  } catch {
    // Session storage is a best-effort crash recovery aid.
  }
}

function panelButtons() {
  return [elements.history, elements.bookmarks, elements.downloads, elements.permissions, elements.settings];
}

function panelButtonForMode(mode) {
  return {
    history: elements.history,
    bookmarks: elements.bookmarks,
    downloads: elements.downloads,
    permissions: elements.permissions,
    settings: elements.settings
  }[mode] ?? null;
}

function updatePanelButtonState() {
  for (const button of panelButtons()) {
    button.setAttribute('aria-expanded', String(!elements.panel.hidden && button === panelTrigger));
  }
}

function closePanel({ restoreFocus = true } = {}) {
  elements.panel.hidden = true;
  clearDataArmed = false;
  action('set-panel-open', { open: false });
  updatePanelButtonState();
  writePanelState();
  if (restoreFocus && panelTrigger?.isConnected) panelTrigger.focus();
}

function openPanel(mode, trigger) {
  if (!elements.commandPalette.hidden) elements.commandPalette.hidden = true;
  panelMode = mode;
  panelTrigger = trigger ?? panelTrigger;
  elements.panel.hidden = false;
  action('set-panel-open', { open: true });
  updatePanelButtonState();
  renderPanel();
  writePanelState();
  elements.panelClose.focus();
}

function focusablePanelElements() {
  return [...elements.panel.querySelectorAll('button:not([disabled]), select:not([disabled]), [href], input:not([disabled]), [tabindex]:not([tabindex="-1"])')]
    .filter((element) => !element.hidden && element.offsetParent !== null);
}

let suggestionsOpen = false;
let suggestionItems = [];
let suggestionActive = -1;

function closeAddressSuggestions() {
  if (!suggestionsOpen) return;
  suggestionsOpen = false;
  elements.addressSuggestions.hidden = true;
  action('set-tabs-hidden', { hidden: false });
}

function updateSuggestionHighlight() {
  elements.addressSuggestions.querySelectorAll('.address-suggestion').forEach((el, index) => {
    el.classList.toggle('active', index === suggestionActive);
    el.setAttribute('aria-selected', String(index === suggestionActive));
  });
}

function renderAddressSuggestions() {
  const query = normalizeQuery(elements.address.value);
  if (!query) {
    closeAddressSuggestions();
    return;
  }
  const seen = new Set();
  const items = [];
  const push = (label, url) => {
    if (seen.has(url)) return;
    seen.add(url);
    items.push({ label, url });
  };
  for (const bookmark of state.bookmarks) {
    if (normalizeQuery(`${bookmark.title || ''} ${bookmark.url}`).includes(query)) push(bookmark.title || bookmark.url, bookmark.url);
  }
  for (const entry of state.history) {
    if (normalizeQuery(`${entry.title || ''} ${entry.url}`).includes(query)) push(entry.title || entry.url, entry.url);
  }
  suggestionItems = items.slice(0, 8);
  if (!suggestionItems.length) {
    closeAddressSuggestions();
    return;
  }
  suggestionActive = 0;
  elements.addressSuggestions.replaceChildren();
  suggestionItems.forEach((item, index) => {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = `address-suggestion${index === suggestionActive ? ' active' : ''}`;
    btn.setAttribute('role', 'option');
    btn.setAttribute('aria-selected', String(index === suggestionActive));
    const label = document.createElement('span');
    label.textContent = item.label;
    const url = document.createElement('span');
    url.className = 'suggestion-url';
    url.textContent = item.url;
    btn.append(label, url);
    btn.addEventListener('pointerdown', (event) => {
      event.preventDefault();
      selectSuggestion(index);
    });
    elements.addressSuggestions.append(btn);
  });
  if (!suggestionsOpen) {
    suggestionsOpen = true;
    // Öneriler içerik alanını örter; native sekme görünümleri geçici gizlenir.
    action('set-tabs-hidden', { hidden: true });
  }
  elements.addressSuggestions.hidden = false;
}

function selectSuggestion(index) {
  const item = suggestionItems[index];
  if (!item || !activeTab()) return;
  const id = state.activeId;
  closeAddressSuggestions();
  elements.address.value = item.url;
  elements.address.blur();
  action('navigate', { id, url: item.url });
}

async function navigateFromAddress() {
  closeAddressSuggestions();
  const value = elements.address.value.trim();
  if (!value) {
    const tab = activeTab();
    elements.address.value = tab?.url === 'about:blank' ? '' : (tab?.url ?? '');
    elements.address.blur();
    return;
  }
  const tab = activeTab();
  if (!tab) return action('new-tab', { url: value });
  await action('navigate', { id: tab.id, url: value });
  elements.address.blur();
}


let findTimer = null;

function openFindBar() {
  if (!activeTab()) return;
  const wasVisible = !elements.findbar.hidden;
  elements.findbar.hidden = false;
  if (wasVisible && elements.findInput.value) {
    runFind({ findNext: true, forward: true });
    elements.findInput.focus();
    return;
  }
  elements.findInput.focus();
  elements.findInput.select();
}

function closeFindBar() {
  elements.findbar.hidden = true;
  elements.findCount.textContent = '';
  clearTimeout(findTimer);
  if (activeTab()) action('stop-find-in-page', { id: state.activeId });
}

function runFind({ findNext = false, forward = true } = {}) {
  clearTimeout(findTimer);
  const tab = activeTab();
  if (!tab) return;
  const text = elements.findInput.value;
  if (!text) {
    elements.findCount.textContent = '';
    return action('find-in-page', { id: tab.id, text: '' });
  }
  return action('find-in-page', { id: tab.id, text, findNext, forward });
}

function cycleTab(delta) {
  if (!state.tabs.length) return;
  const index = state.tabs.findIndex((tab) => tab.id === state.activeId);
  const next = state.tabs[((index + delta) % state.tabs.length + state.tabs.length) % state.tabs.length];
  if (next) action('activate-tab', { id: next.id });
}

function activateTabByNumber(number) {
  const index = number === 9 ? state.tabs.length - 1 : number - 1;
  const tab = state.tabs[index];
  if (tab) action('activate-tab', { id: tab.id });
}

async function handleShortcut(shortcut, tabId) {
  const targetId = tabId && state.tabs.some((tab) => tab.id === tabId) ? tabId : state.activeId;
  switch (shortcut) {
    case 'command-palette': openCommandPalette(); return;
    case 'find-in-page': openFindBar(); return;
    case 'new-tab': await action('new-tab'); return;
    case 'reopen-closed-tab': {
      const tab = await action('reopen-closed-tab');
      if (tab) { state.activeId = tab.id; render(); }
      return;
    }
    case 'close-tab': if (targetId) await action('close-tab', { id: targetId }); return;
    case 'reload': if (targetId) await action('reload', { id: targetId }); return;
    case 'focus-address': elements.address.focus(); elements.address.select(); return;
    case 'go-back': if (targetId) await action('go-back', { id: targetId }); return;
    case 'go-forward': if (targetId) await action('go-forward', { id: targetId }); return;
    case 'zoom-in': if (targetId) await action('zoom-in', { id: targetId }); return;
    case 'zoom-out': if (targetId) await action('zoom-out', { id: targetId }); return;
    case 'zoom-reset': if (targetId) await action('zoom-reset', { id: targetId }); return;
    case 'next-tab': cycleTab(1); return;
    case 'previous-tab': cycleTab(-1); return;
    default: {
      const match = /^activate-tab-([1-9])$/.exec(shortcut);
      if (match) activateTabByNumber(Number(match[1]));
      return;
    }
  }
}

const normalizeQuery = (value) => String(value ?? '').toLocaleLowerCase('tr-TR').trim();
let paletteItems = [];
let paletteActiveIndex = 0;

function buildCommandItems() {
  const items = [];
  if (!activeTab()) return items;
  const activeId = state.activeId;
  const add = (label, hint, run) => items.push({ label, hint, run });
  add('Yeni sekme', 'Ctrl+T', () => action('new-tab'));
  add('Sekmeyi kapat', 'Ctrl+W', () => action('close-tab', { id: activeId }));
  add('Sekmeyi çoğalt', '', () => action('duplicate-tab', { id: activeId }));
  add('Sekmeyi sabitle/kaldır', '', () => action('toggle-pin-tab', { id: activeId }));
  add('Sekmeyi sessize al/aç', '', () => action('set-tab-muted', { id: activeId }));
  add('Sekmeyi uyut', '', () => action('sleep-tab', { id: activeId }));
  add('Ana sayfaya git', '', () => action('go-home', { id: activeId }));
  add('Sayfada bul', 'Ctrl+F', () => openFindBar());
  add('Ekran görüntüsü al', '', async () => {
    const savedPath = await action('capture-page', { id: activeId });
    showToast(savedPath ? 'Ekran görüntüsü kaydedildi' : 'Ekran görüntüsü iptal edildi');
  });
  add('Yakınlaştır', 'Ctrl++', () => action('zoom-in', { id: activeId }));
  add('Uzaklaştır', 'Ctrl+-', () => action('zoom-out', { id: activeId }));
  add('Yakınlaştırmayı sıfırla', 'Ctrl+0', () => action('zoom-reset', { id: activeId }));
  add('Geri git', 'Alt+←', () => action('go-back', { id: activeId }));
  add('İleri git', 'Alt+→', () => action('go-forward', { id: activeId }));
  add('Yenile', 'Ctrl+R', () => action('reload', { id: activeId }));
  add('Geçmiş panelini aç', '', () => openPanel('history', elements.history));
  add('Favoriler panelini aç', '', () => openPanel('bookmarks', elements.bookmarks));
  add('İndirmeler panelini aç', '', () => openPanel('downloads', elements.downloads));
  add('Site izinleri panelini aç', '', () => openPanel('permissions', elements.permissions));
  add('Ayarları aç', '', () => openPanel('settings', elements.settings));
  for (const [label, url] of [
    ['Google aç', 'https://www.google.com'],
    ['YouTube aç', 'https://www.youtube.com'],
    ['GitHub aç', 'https://github.com'],
    ['Wikipedia aç', 'https://tr.wikipedia.org'],
    ['Tailless Fox sitesini aç', 'https://tailless-fox-archive.onrender.com']
  ]) {
    add(label, url, () => action('navigate', { id: activeId, url }));
  }
  for (const tab of state.tabs) {
    add(`Sekme: ${tab.title}`, tab.url, () => action('activate-tab', { id: tab.id }));
  }
  for (const bookmark of state.bookmarks) {
    add(`Yer işareti: ${bookmark.title || bookmark.url}`, bookmark.url, () => action('navigate', { id: activeId, url: bookmark.url }));
  }
  return items;
}

function renderPaletteItems(query = '') {
  const needle = normalizeQuery(query);
  const filtered = needle
    ? paletteItems.filter((item) => normalizeQuery(`${item.label} ${item.hint}`).includes(needle))
    : paletteItems;
  if (paletteActiveIndex >= filtered.length) paletteActiveIndex = Math.max(0, filtered.length - 1);
  elements.commandList.replaceChildren();
  if (!filtered.length) {
    const empty = document.createElement('div');
    empty.className = 'command-empty';
    empty.textContent = 'Sonuç yok';
    elements.commandList.append(empty);
    return filtered;
  }
  filtered.forEach((item, index) => {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = `command-item${index === paletteActiveIndex ? ' active' : ''}`;
    btn.setAttribute('role', 'option');
    btn.setAttribute('aria-selected', String(index === paletteActiveIndex));
    const label = document.createElement('span');
    label.textContent = item.label;
    const hint = document.createElement('span');
    hint.className = 'command-hint';
    hint.textContent = item.hint || '';
    btn.append(label, hint);
    btn.addEventListener('click', () => {
      closeCommandPalette();
      item.run();
    });
    elements.commandList.append(btn);
  });
  return filtered;
}

function openCommandPalette() {
  if (!elements.commandPalette.hidden) {
    elements.commandInput.focus();
    return;
  }
  paletteItems = buildCommandItems();
  paletteActiveIndex = 0;
  elements.commandPalette.hidden = false;
  // Palet, yan panel ile aynı sağ şeridi kullanır; sekmeler daraltılır.
  action('set-panel-open', { open: true });
  elements.commandInput.value = '';
  renderPaletteItems('');
  elements.commandInput.focus();
  elements.commandInput.select();
}

function closeCommandPalette() {
  if (elements.commandPalette.hidden) return;
  elements.commandPalette.hidden = true;
  action('set-panel-open', { open: !elements.panel.hidden });
}

elements.commandInput.addEventListener('input', () => {
  paletteActiveIndex = 0;
  renderPaletteItems(elements.commandInput.value);
});
elements.commandInput.addEventListener('keydown', (event) => {
  if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
    event.preventDefault();
    const filtered = renderPaletteItems(elements.commandInput.value);
    if (!filtered.length) return;
    paletteActiveIndex = event.key === 'ArrowDown'
      ? (paletteActiveIndex + 1) % filtered.length
      : (paletteActiveIndex - 1 + filtered.length) % filtered.length;
    renderPaletteItems(elements.commandInput.value);
  } else if (event.key === 'Enter') {
    event.preventDefault();
    const filtered = renderPaletteItems(elements.commandInput.value);
    const item = filtered[paletteActiveIndex];
    if (item) {
      closeCommandPalette();
      item.run();
    }
  } else if (event.key === 'Escape') {
    event.preventDefault();
    closeCommandPalette();
  }
});

elements.newTab.addEventListener('click', () => action('new-tab'));
elements.back.addEventListener('click', () => activeTab() && action('go-back', { id: state.activeId }));
elements.forward.addEventListener('click', () => activeTab() && action('go-forward', { id: state.activeId }));
elements.reload.addEventListener('click', () => {
  if (!activeTab()) return;
  if (activeTab().loading) action('stop', { id: state.activeId });
  else action('reload', { id: state.activeId });
});
elements.zoomLevel.addEventListener('click', () => activeTab() && action('zoom-reset', { id: state.activeId }));
elements.home.addEventListener('click', () => activeTab() && action('go-home', { id: state.activeId }));
elements.capture.addEventListener('click', async () => {
  if (!activeTab()) return;
  const savedPath = await action('capture-page', { id: state.activeId });
  showToast(savedPath ? 'Ekran görüntüsü kaydedildi' : 'Ekran görüntüsü iptal edildi');
});
elements.newtabForm.addEventListener('submit', (event) => {
  event.preventDefault();
  const value = elements.newtabInput.value.trim();
  if (value && activeTab()) {
    action('navigate', { id: state.activeId, url: value });
    elements.newtabInput.value = '';
  }
});
elements.newtabAddCancel.addEventListener('click', () => {
  elements.newtabAddForm.hidden = true;
});
elements.newtabAddForm.addEventListener('submit', async (event) => {
  event.preventDefault();
  let url = elements.newtabAddUrl.value.trim();
  const name = elements.newtabAddName.value.trim();
  if (!url) return;
  if (!/^[a-z][a-z0-9+.-]*:\/\//i.test(url)) url = `https://${url}`;
  const next = [...(state.settings.customShortcuts || []), { name: name || url, url }];
  const result = await action('update-settings', { customShortcuts: next });
  if (!result) return;
  state.settings = result;
  const added = (result.customShortcuts || []).some((item) => item.url === url);
  showToast(added ? 'Kısayol eklendi' : 'Geçerli bir adres girin (https://…)');
  if (added) {
    elements.newtabAddForm.hidden = true;
    elements.newtabAddName.value = '';
    elements.newtabAddUrl.value = '';
    renderNewTabTiles();
  }
});

let renamingWorkspaceId = null;

function renderWorkspaceChip() {
  const active = (state.workspaces || []).find((ws) => ws.id === state.activeWorkspaceId);
  const name = active?.name || 'Çalışma alanı';
  if (elements.workspaceName.textContent !== name) elements.workspaceName.textContent = name;
}

function closeWorkspaceMenu() {
  if (elements.workspaceMenu.hidden) return;
  elements.workspaceMenu.hidden = true;
  renamingWorkspaceId = null;
  action('set-tabs-hidden', { hidden: false });
}

async function renameWorkspace(id, name) {
  const trimmed = String(name || '').trim();
  renamingWorkspaceId = null;
  if (!trimmed) {
    renderWorkspaceMenu();
    return;
  }
  const result = await action('rename-workspace', { id, name: trimmed });
  if (result) {
    state.workspaces = result.workspaces;
    state.activeWorkspaceId = result.activeWorkspaceId;
    renderWorkspaceMenu();
    renderWorkspaceChip();
  }
}

async function switchWorkspace(id) {
  closeWorkspaceMenu();
  if (id === state.activeWorkspaceId) return;
  const result = await action('switch-workspace', { id });
  if (result) {
    state.workspaces = result.workspaces;
    state.activeWorkspaceId = result.activeWorkspaceId;
    renderWorkspaceChip();
  }
}

function renderWorkspaceMenu() {
  elements.workspaceMenu.replaceChildren();
  for (const ws of state.workspaces || []) {
    const row = document.createElement('div');
    row.className = `workspace-item${ws.id === state.activeWorkspaceId ? ' active' : ''}`;
    if (renamingWorkspaceId === ws.id) {
      const input = document.createElement('input');
      input.className = 'workspace-rename-input';
      input.value = ws.name;
      input.maxLength = 24;
      input.setAttribute('aria-label', 'Çalışma alanı adı');
      input.addEventListener('keydown', (event) => {
        event.stopPropagation();
        if (event.key === 'Enter') {
          event.preventDefault();
          renameWorkspace(ws.id, input.value);
        } else if (event.key === 'Escape') {
          renamingWorkspaceId = null;
          renderWorkspaceMenu();
        }
      });
      input.addEventListener('blur', () => {
        if (renamingWorkspaceId === ws.id) renameWorkspace(ws.id, input.value);
      });
      row.append(input);
    } else {
      const mainBtn = document.createElement('button');
      mainBtn.type = 'button';
      mainBtn.className = 'workspace-item-main';
      mainBtn.textContent = `${ws.id === state.activeWorkspaceId ? '✓ ' : ''}${ws.name}`;
      mainBtn.title = ws.name;
      mainBtn.addEventListener('click', () => switchWorkspace(ws.id));
      const renameBtn = document.createElement('button');
      renameBtn.type = 'button';
      renameBtn.className = 'workspace-icon-btn';
      renameBtn.textContent = '✎';
      renameBtn.title = 'Yeniden adlandır';
      renameBtn.setAttribute('aria-label', `${ws.name} çalışma alanını yeniden adlandır`);
      renameBtn.addEventListener('click', (event) => {
        event.stopPropagation();
        renamingWorkspaceId = ws.id;
        renderWorkspaceMenu();
        const input = row.querySelector('input');
        input?.focus();
        input?.select();
      });
      row.append(mainBtn, renameBtn);
      if ((state.workspaces || []).length > 1) {
        const deleteBtn = document.createElement('button');
        deleteBtn.type = 'button';
        deleteBtn.className = 'workspace-icon-btn';
        deleteBtn.textContent = '×';
        deleteBtn.title = 'Çalışma alanını sil';
        deleteBtn.setAttribute('aria-label', `${ws.name} çalışma alanını sil`);
        deleteBtn.addEventListener('click', async (event) => {
          event.stopPropagation();
          const result = await action('delete-workspace', { id: ws.id });
          if (result) {
            state.workspaces = result.workspaces;
            state.activeWorkspaceId = result.activeWorkspaceId;
            renderWorkspaceMenu();
            renderWorkspaceChip();
          }
        });
        row.append(deleteBtn);
      }
    }
    elements.workspaceMenu.append(row);
  }
  const form = document.createElement('form');
  form.className = 'workspace-add-form';
  const nameInput = document.createElement('input');
  nameInput.type = 'text';
  nameInput.maxLength = 24;
  nameInput.placeholder = 'Yeni çalışma alanı';
  nameInput.setAttribute('aria-label', 'Yeni çalışma alanı adı');
  const addBtn = document.createElement('button');
  addBtn.type = 'submit';
  addBtn.textContent = 'Ekle';
  form.append(nameInput, addBtn);
  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    const name = nameInput.value.trim();
    if (!name) return;
    const result = await action('create-workspace', { name });
    if (result?.createdId) {
      state.workspaces = result.workspaces;
      state.activeWorkspaceId = result.activeWorkspaceId;
      await switchWorkspace(result.createdId);
    } else {
      showToast('En fazla 8 çalışma alanı olabilir');
    }
  });
  elements.workspaceMenu.append(form);
}

function toggleWorkspaceMenu() {
  if (!elements.workspaceMenu.hidden) {
    closeWorkspaceMenu();
    return;
  }
  renamingWorkspaceId = null;
  renderWorkspaceMenu();
  elements.workspaceMenu.hidden = false;
  // Menü, native sekme görünümlerinin altında kalmasın diye sekmeler gizlenir.
  action('set-tabs-hidden', { hidden: true });
}

elements.workspaceChip.addEventListener('click', (event) => {
  event.stopPropagation();
  toggleWorkspaceMenu();
});
document.addEventListener('pointerdown', (event) => {
  const wrap = elements.workspaceMenu.parentElement;
  if (!elements.workspaceMenu.hidden && wrap && !wrap.contains(event.target)) closeWorkspaceMenu();
}, true);

function closeTabContextMenu() {
  elements.tabContextMenu.hidden = true;
  contextTabId = null;
}
function openTabContextMenu(tabId, x, y) {
  const tab = state.tabs.find((item) => item.id === tabId);
  if (!tab) return;
  contextTabId = tabId;
  const pinBtn = elements.tabContextMenu.querySelector('[data-menu-action="pin"]');
  const muteBtn = elements.tabContextMenu.querySelector('[data-menu-action="mute"]');
  const closeBtn = elements.tabContextMenu.querySelector('[data-menu-action="close"]');
  const splitBtn = elements.tabContextMenu.querySelector('[data-menu-action="split"]');
  pinBtn.textContent = tab.pinned ? 'Sabiti kaldır' : 'Sekmeyi sabitle';
  muteBtn.textContent = tab.muted ? 'Sesi aç' : 'Sessize al';
  closeBtn.disabled = tab.pinned === true;
  if (splitBtn) splitBtn.textContent = state.splitPartnerId === tabId ? 'Bölünmüş ekranı kapat' : 'Bölünmüş ekranda aç';
  elements.tabContextMenu.hidden = false;
  const rect = elements.tabContextMenu.getBoundingClientRect();
  elements.tabContextMenu.style.left = `${Math.max(8, Math.min(x, window.innerWidth - rect.width - 8))}px`;
  elements.tabContextMenu.style.top = `${Math.max(8, Math.min(y, window.innerHeight - rect.height - 8))}px`;
  pinBtn.focus();
}
elements.tabs.addEventListener('contextmenu', (event) => {
  const item = event.target.closest?.('[data-tab-id]');
  if (!item) return;
  event.preventDefault();
  openTabContextMenu(item.dataset.tabId, event.clientX, event.clientY);
});
elements.tabContextMenu.addEventListener('click', async (event) => {
  const btn = event.target.closest?.('[data-menu-action]');
  if (!btn || !contextTabId || btn.disabled) return;
  const id = contextTabId;
  const menuAction = btn.dataset.menuAction;
  closeTabContextMenu();
  if (menuAction === 'pin') await action('toggle-pin-tab', { id });
  else if (menuAction === 'duplicate') await action('duplicate-tab', { id });
  else if (menuAction === 'mute') await action('set-tab-muted', { id });
  else if (menuAction === 'sleep') await action('sleep-tab', { id });
  else if (menuAction === 'split') {
    if (state.splitPartnerId === id) await action('set-split-partner', { id: null });
    else await action('set-split-partner', { id });
  }
  else if (menuAction === 'close-others') await action('close-other-tabs', { id });
  else if (menuAction === 'close-right') await action('close-tabs-to-right', { id });
  else if (menuAction === 'close') await action('close-tab', { id });
});
document.addEventListener('pointerdown', (event) => {
  if (!elements.tabContextMenu.hidden && !elements.tabContextMenu.contains(event.target)) closeTabContextMenu();
}, true);
window.addEventListener('resize', () => closeTabContextMenu());
elements.address.addEventListener('keydown', (event) => {
  if (suggestionsOpen && (event.key === 'ArrowDown' || event.key === 'ArrowUp')) {
    event.preventDefault();
    if (suggestionItems.length) {
      suggestionActive = event.key === 'ArrowDown'
        ? (suggestionActive + 1) % suggestionItems.length
        : (suggestionActive - 1 + suggestionItems.length) % suggestionItems.length;
      updateSuggestionHighlight();
    }
    return;
  }
  if (event.key === 'Enter') {
    if (suggestionsOpen && suggestionActive >= 0) selectSuggestion(suggestionActive);
    else navigateFromAddress();
  } else if (event.key === 'Escape') {
    event.preventDefault();
    closeAddressSuggestions();
    const tab = activeTab();
    elements.address.value = tab?.url === 'about:blank' ? '' : (tab?.url ?? '');
    elements.address.blur();
  }
});
elements.address.addEventListener('input', () => renderAddressSuggestions());
elements.address.addEventListener('focus', () => {
  elements.address.select();
  renderAddressSuggestions();
});
elements.address.addEventListener('blur', () => {
  setTimeout(() => {
    if (document.activeElement !== elements.address) closeAddressSuggestions();
  }, 150);
});
elements.bookmark.addEventListener('click', async () => {
  if (!activeTab() || elements.bookmark.disabled) return;
  const result = await action('toggle-bookmark', { id: state.activeId });
  if (!result) return;
  state.bookmarks = result.items;
  showToast(result.added ? 'Favorilere eklendi' : 'Favorilerden çıkarıldı');
  render();
});
elements.history.addEventListener('click', () => openPanel('history', elements.history));
elements.bookmarks.addEventListener('click', () => openPanel('bookmarks', elements.bookmarks));
elements.downloads.addEventListener('click', () => openPanel('downloads', elements.downloads));
elements.permissions.addEventListener('click', () => openPanel('permissions', elements.permissions));
elements.settings.addEventListener('click', () => openPanel('settings', elements.settings));
elements.findInput.addEventListener('input', () => {
  clearTimeout(findTimer);
  findTimer = setTimeout(() => runFind(), 150);
});
elements.findInput.addEventListener('keydown', (event) => {
  if (event.key === 'Enter') {
    event.preventDefault();
    runFind({ findNext: true, forward: !event.shiftKey });
  } else if (event.key === 'Escape') {
    event.preventDefault();
    closeFindBar();
    elements.findInput.blur();
  }
});
elements.findPrev.addEventListener('click', () => runFind({ findNext: true, forward: false }));
elements.findNext.addEventListener('click', () => runFind({ findNext: true, forward: true }));
elements.findClose.addEventListener('click', () => { closeFindBar(); elements.findInput.blur(); });
elements.panelClose.addEventListener('click', () => closePanel());
elements.clearHistory.addEventListener('click', async () => {
  const items = await action('clear-history');
  if (!items) return;
  state.history = items;
  renderPanel();
  showToast('Geçmiş temizlendi');
});
elements.minimize.addEventListener('click', () => action('window-minimize'));
elements.maximize.addEventListener('click', () => action('window-maximize'));
elements.close.addEventListener('click', () => action('window-close'));

window.addEventListener('keydown', (event) => {
  if (!elements.workspaceMenu.hidden && event.key === 'Escape') {
    event.preventDefault();
    closeWorkspaceMenu();
    return;
  }
  if (!elements.commandPalette.hidden && event.key === 'Escape' && document.activeElement !== elements.commandInput) {
    event.preventDefault();
    closeCommandPalette();
    return;
  }
  if (event.ctrlKey && !event.shiftKey && event.key.toLowerCase() === 'k') {
    event.preventDefault();
    if (!event.repeat) openCommandPalette();
    return;
  }
  if (event.ctrlKey && event.key === 'Tab') {
    event.preventDefault();
    if (!event.repeat) handleShortcut(event.shiftKey ? 'previous-tab' : 'next-tab', state.activeId);
    return;
  }
  if (event.ctrlKey && /^[1-9]$/.test(event.key)) {
    event.preventDefault();
    if (!event.repeat) handleShortcut(`activate-tab-${event.key}`, state.activeId);
    return;
  }
  if (!elements.tabContextMenu.hidden && event.key === 'Escape') {
    event.preventDefault();
    closeTabContextMenu();
    return;
  }
  if (!elements.findbar.hidden && event.key === 'Escape' && document.activeElement !== elements.findInput) {
    event.preventDefault();
    closeFindBar();
    return;
  }
  if (!elements.panel.hidden) {
    if (event.key === 'Escape') {
      event.preventDefault();
      closePanel();
      return;
    }
    if (event.key === 'Tab') {
      const focusable = focusablePanelElements();
      if (focusable.length === 0) return;
      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      if (document.activeElement === document.body) {
        event.preventDefault();
        (event.shiftKey ? last : first).focus();
      } else if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first.focus();
      }
    }
  }
  if (event.ctrlKey && event.shiftKey && event.key.toLowerCase() === 't') {
    event.preventDefault();
    if (!event.repeat) handleShortcut('reopen-closed-tab', state.activeId);
  }
  if (event.ctrlKey && !event.shiftKey && event.key.toLowerCase() === 'f') {
    event.preventDefault();
    if (!event.repeat) openFindBar();
  }
  if (event.ctrlKey && !event.shiftKey && event.key.toLowerCase() === 't') {
    event.preventDefault();
    if (!event.repeat) action('new-tab');
  }
  if (event.ctrlKey && (event.key === '=' || event.key === '+')) {
    event.preventDefault();
    if (activeTab()) action('zoom-in', { id: state.activeId });
  }
  if (event.ctrlKey && event.key === '-') {
    event.preventDefault();
    if (activeTab()) action('zoom-out', { id: state.activeId });
  }
  if (event.ctrlKey && event.key.toLowerCase() === '0') {
    event.preventDefault();
    if (activeTab()) action('zoom-reset', { id: state.activeId });
  }
  if (event.ctrlKey && event.key.toLowerCase() === 'r' && activeTab()) {
    event.preventDefault();
    action('reload', { id: state.activeId });
  }
  if (event.ctrlKey && event.key.toLowerCase() === 'w' && activeTab()) {
    event.preventDefault();
    if (!event.repeat) action('close-tab', { id: state.activeId });
  }
  if (event.ctrlKey && event.key.toLowerCase() === 'l') {
    event.preventDefault();
    elements.address.focus();
  }
  if (event.altKey && event.key === 'ArrowLeft' && activeTab()) {
    event.preventDefault();
    action('go-back', { id: state.activeId });
  }
  if (event.altKey && event.key === 'ArrowRight' && activeTab()) {
    event.preventDefault();
    action('go-forward', { id: state.activeId });
  }
});

window.browserAPI.onState((nextState) => {
  state = { ...state, ...nextState };
  render();
});
window.browserAPI.onEvent((event) => {
  if (event.type === 'tab:updated') {
    state.tabs = state.tabs.map((tab) => tab.id === event.tabId ? event : tab);
    render();
  } else if (event.type === 'find:updated') {
    if (event.tabId === state.activeId && !elements.findbar.hidden) {
      elements.findCount.textContent = event.finalUpdate
        ? (event.matches ? `${event.activeMatchOrdinal}/${event.matches}` : '0/0')
        : '…';
    }
  } else if (event.type === 'shortcut') {
    handleShortcut(event.shortcut, event.tabId);
  } else if (event.type === 'toast') {
    showToast(event.message || '');
  } else if (event.type === 'bookmarks:updated') {
    state.bookmarks = event.items || [];
    if (!elements.panel.hidden && panelMode === 'bookmarks') renderPanel();
  } else if (event.type === 'workspaces:updated') {
    state.workspaces = event.workspaces || [];
    state.activeWorkspaceId = event.activeWorkspaceId;
    renderWorkspaceChip();
    if (!elements.workspaceMenu.hidden) renderWorkspaceMenu();
  } else if (event.type === 'settings:updated') {
    state.settings = event.settings;
    applyTheme();
    applyVerticalTabs();
    applyBackground();
    renderNewTabTiles();
    if (!elements.panel.hidden && panelMode === 'settings') renderPanel();
  }
});
window.browserAPI.onHistory((items) => {
  state.history = items;
  if (!elements.panel.hidden && panelMode === 'history') renderPanel();
});
window.browserAPI.onDownload((item) => {
  const existing = state.downloads.findIndex((download) => download.id === item.id);
  if (existing >= 0) state.downloads.splice(existing, 1, item);
  else state.downloads.unshift(item);
  if (!elements.panel.hidden && panelMode === 'downloads') renderPanel();
});
window.browserAPI.onPermissions((items) => {
  state.permissions = items;
  if (!elements.panel.hidden && panelMode === 'permissions') renderPanel();
});

window.browserAPI.ready().then((initialState) => {
  state = { ...state, ...initialState };
  if (!state.settings) state.settings = { searchEngine: 'google', theme: 'dark', homepage: 'google', trackerBlocking: true, httpsOnly: false, tabSleepMinutes: 0, verticalTabs: false, customShortcuts: [], background: 'minimal-fox', animatedBackground: true, memorySaver: false };
  applyTheme();
  applyVerticalTabs();
  applyBackground();
  renderNewTabTiles();
  const panelState = readPanelState();
  if (panelState) {
    panelMode = panelState.mode;
    panelTrigger = panelButtonForMode(panelState.mode);
    if (panelState.open) {
      elements.panel.hidden = false;
      action('set-panel-open', { open: true });
      renderPanel();
      elements.panelClose.focus();
    }
  }
  updatePanelButtonState();
  render();
  if (!elements.panel.hidden && panelMode === 'downloads') renderPanel();
}).catch((error) => {
  console.error('[renderer] initial state failed:', error);
  showToast('Uygulama durumu yüklenemedi');
});

window.addEventListener('unhandledrejection', (event) => {
  console.error('[renderer] unhandled rejection:', event.reason);
  showToast('Beklenmeyen bir işlem hatası oluştu');
});
