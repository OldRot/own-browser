'use strict';

const { isAllowedUrl, sanitizeTitle } = require('./url-utils');

const SESSION_VERSION = 1;
const MAX_RESTORED_TABS = 20;
const MIN_ZOOM_LEVEL = -3;
const MAX_ZOOM_LEVEL = 5;

function clampZoomLevel(value) {
  if (!Number.isFinite(value)) return 0;
  return Math.min(MAX_ZOOM_LEVEL, Math.max(MIN_ZOOM_LEVEL, value));
}

// Tek etiketli hostname'ler (ör. https://youtube/) gerçek adres değildir;
// normalizeInput artık bunları aramaya çevirir ancak bozuk/eski bir oturum
// dosyasında şemalı hâliyle kalmış olabilirler. Oturuma yalnızca noktalı
// hostname, localhost veya IP adresi içeren URL'ler geri yüklenebilir yazılır.
function isRestorableSessionUrl(value) {
  if (!isAllowedUrl(value)) return false;
  if (value === 'about:blank') return true;
  let hostname;
  try {
    hostname = new URL(value).hostname;
  } catch {
    return false;
  }
  const host = hostname.replace(/^\[|\]$/g, '').replace(/\.$/, '').toLowerCase();
  if (host === 'localhost' || host.endsWith('.localhost')) return true;
  if (host.includes(':')) return true;
  if (/^\d{1,3}(?:\.\d{1,3}){3}$/.test(host)) return true;
  return host.includes('.') && host.split('.').every((label) => label.length > 0);
}

function effectiveTabUrl(tab) {
  if (!tab || typeof tab !== 'object') return null;
  // Hata sayfası gösteriliyorsa gerçek hedef geri yüklenmeli. Hedef geçersizse
  // sekmenin kendi URL'sine düşülür; ikisi de geçersizse sekme atlanır.
  if (isRestorableSessionUrl(tab.errorTarget)) return tab.errorTarget;
  return isRestorableSessionUrl(tab.url) ? tab.url : null;
}

function serializeTabs(tabs, activeId) {
  const restored = [];
  let activeIndex = -1;
  for (const tab of Array.isArray(tabs) ? tabs : []) {
    const url = effectiveTabUrl(tab);
    if (!url) continue;
    if (tab.id === activeId) activeIndex = restored.length;
    restored.push({
      url,
      title: sanitizeTitle(tab.title) || 'Yeni sekme',
      zoomLevel: clampZoomLevel(tab.zoomLevel),
      pinned: tab.pinned === true
    });
  }
  const limited = restored.slice(0, MAX_RESTORED_TABS);
  return {
    version: SESSION_VERSION,
    tabs: limited,
    // Aktif sekme sınır dışında kaldıysa yanlış sekmeyi aktif yapmak yerine ilk sekmeye düş.
    activeIndex: activeIndex >= 0 && activeIndex < limited.length ? activeIndex : 0
  };
}

function parseSession(data) {
  if (!data || typeof data !== 'object' || data.version !== SESSION_VERSION || !Array.isArray(data.tabs)) {
    return null;
  }
  const tabs = [];
  for (const entry of data.tabs) {
    if (tabs.length >= MAX_RESTORED_TABS) break;
    if (!entry || typeof entry !== 'object') continue;
    let url = typeof entry.url === 'string' ? entry.url : '';
    if (!isRestorableSessionUrl(url)) {
      // Hata sayfasındayken kapanışta gerçek hedef errorTarget altında olabilir.
      const target = typeof entry.errorTarget === 'string' ? entry.errorTarget : '';
      if (!target || !isRestorableSessionUrl(target)) continue;
      url = target;
    }
    tabs.push({
      url,
      title: sanitizeTitle(entry.title) || 'Yeni sekme',
      zoomLevel: clampZoomLevel(entry.zoomLevel),
      pinned: entry.pinned === true
    });
  }
  if (!tabs.length) return null;
  const rawIndex = Number.isFinite(data.activeIndex) ? Math.floor(data.activeIndex) : 0;
  return {
    version: SESSION_VERSION,
    tabs,
    activeIndex: Math.min(Math.max(0, rawIndex), tabs.length - 1)
  };
}

module.exports = {
  MAX_RESTORED_TABS,
  MIN_ZOOM_LEVEL,
  MAX_ZOOM_LEVEL,
  clampZoomLevel,
  isRestorableSessionUrl,
  parseSession,
  serializeTabs
};
