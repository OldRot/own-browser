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

function effectiveTabUrl(tab) {
  if (!tab) return null;
  // Hata sayfası gösteriliyorsa gerçek hedef geri yüklenmeli.
  const url = tab.errorTarget || tab.url;
  return isAllowedUrl(url) ? url : null;
}

function serializeTabs(tabs, activeId) {
  const restored = [];
  let activeIndex = 0;
  for (const tab of tabs ?? []) {
    const url = effectiveTabUrl(tab);
    if (!url) continue;
    if (tab.id === activeId) activeIndex = restored.length;
    restored.push({
      url,
      title: sanitizeTitle(tab.title) || 'Yeni sekme',
      zoomLevel: clampZoomLevel(tab.zoomLevel)
    });
  }
  return {
    version: SESSION_VERSION,
    tabs: restored.slice(0, MAX_RESTORED_TABS),
    activeIndex: restored.length ? Math.min(activeIndex, MAX_RESTORED_TABS - 1) : 0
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
    const url = String(entry.url ?? '');
    if (!isAllowedUrl(url) || url.startsWith('own-error://')) continue;
    tabs.push({
      url,
      title: sanitizeTitle(entry.title) || 'Yeni sekme',
      zoomLevel: clampZoomLevel(entry.zoomLevel)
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
  parseSession,
  serializeTabs
};
