'use strict';

const { JsonStore } = require('./storage');
const { isAllowedUrl, sanitizeTitle } = require('./url-utils');

const SEARCH_ENGINES = {
  google: 'https://www.google.com/search?q=',
  bing: 'https://www.bing.com/search?q=',
  duckduckgo: 'https://html.duckduckgo.com/html/?q='
};
const THEMES = new Set(['dark', 'light']);
const HOMEPAGES = {
  google: 'https://www.google.com',
  duckduckgo: 'https://duckduckgo.com',
  github: 'https://github.com',
  blank: 'about:blank'
};
const TAB_SLEEP_MINUTES = [0, 5, 15, 30];
const DEFAULT_SETTINGS = {
  version: 1,
  searchEngine: 'google',
  theme: 'dark',
  homepage: 'google',
  trackerBlocking: true,
  httpsOnly: false,
  tabSleepMinutes: 0,
  verticalTabs: false,
  customShortcuts: [],
  background: 'minimal-fox',
  animatedBackground: true,
  memorySaver: false
};

const BACKGROUND_IDS = [
  'castle', 'forest-fox', 'moon-sea', 'city', 'dunes',
  'snow-aurora', 'space', 'sakura', 'volcano', 'minimal-fox'
];

function isValidBackground(value) {
  return BACKGROUND_IDS.includes(value);
}

function normalizeCustomShortcuts(value) {
  if (!Array.isArray(value)) return [];
  const seen = new Set();
  const out = [];
  for (const item of value) {
    if (out.length >= 12) break;
    if (!item || typeof item !== 'object') continue;
    const url = typeof item.url === 'string' ? item.url.trim() : '';
    if (!isAllowedUrl(url) || url === 'about:blank' || seen.has(url)) continue;
    seen.add(url);
    out.push({ name: sanitizeTitle(item.name) || url, url });
  }
  return out;
}

function isValidSearchEngine(value) {
  return typeof value === 'string' && Object.hasOwn(SEARCH_ENGINES, value);
}

function isValidTheme(value) {
  return THEMES.has(value);
}

function isValidHomepage(value) {
  return typeof value === 'string' && Object.hasOwn(HOMEPAGES, value);
}

function getHomeUrl(homepage) {
  return HOMEPAGES[isValidHomepage(homepage) ? homepage : DEFAULT_SETTINGS.homepage];
}

function getSearchTemplate(engine) {
  return SEARCH_ENGINES[isValidSearchEngine(engine) ? engine : DEFAULT_SETTINGS.searchEngine];
}

function isValidTabSleepMinutes(value) {
  return TAB_SLEEP_MINUTES.includes(value);
}

function normalizeSettings(data) {
  if (!data || typeof data !== 'object') return { ...DEFAULT_SETTINGS };
  return {
    version: 1,
    searchEngine: isValidSearchEngine(data.searchEngine) ? data.searchEngine : DEFAULT_SETTINGS.searchEngine,
    theme: isValidTheme(data.theme) ? data.theme : DEFAULT_SETTINGS.theme,
    homepage: isValidHomepage(data.homepage) ? data.homepage : DEFAULT_SETTINGS.homepage,
    trackerBlocking: data.trackerBlocking !== false,
    httpsOnly: data.httpsOnly === true,
    tabSleepMinutes: isValidTabSleepMinutes(data.tabSleepMinutes) ? data.tabSleepMinutes : DEFAULT_SETTINGS.tabSleepMinutes,
    verticalTabs: data.verticalTabs === true,
    customShortcuts: normalizeCustomShortcuts(data.customShortcuts),
    // Eski varsayılan 'castle' ana arka plan olarak Minimal Tilki'ye taşındı.
    background: isValidBackground(data.background) && data.background !== 'castle' ? data.background : DEFAULT_SETTINGS.background,
    animatedBackground: data.animatedBackground !== false,
    memorySaver: data.memorySaver === true
  };
}

class SettingsStore {
  constructor(filePath) {
    this.store = new JsonStore(filePath, { ...DEFAULT_SETTINGS });
    this.cache = null;
    this.mutationQueue = Promise.resolve();
  }

  async load() {
    this.cache = normalizeSettings(await this.store.read());
    return this.snapshot();
  }

  async entries() {
    if (!this.cache) await this.load();
    return this.cache;
  }

  // Senkron erişim: normalizeInput gibi sıcak yollarda kullanılır.
  getSync() {
    return this.cache ? { ...this.cache } : { ...DEFAULT_SETTINGS };
  }

  getSearchTemplateSync() {
    return getSearchTemplate(this.getSync().searchEngine);
  }

  snapshot() {
    return this.cache ? { ...this.cache } : { ...DEFAULT_SETTINGS };
  }

  async update(patch = {}) {
    const operation = this.mutationQueue.then(async () => {
      const current = normalizeSettings(await this.entries());
      const next = normalizeSettings({
        ...current,
        ...(isValidSearchEngine(patch.searchEngine) ? { searchEngine: patch.searchEngine } : {}),
        ...(isValidTheme(patch.theme) ? { theme: patch.theme } : {}),
        ...(isValidHomepage(patch.homepage) ? { homepage: patch.homepage } : {}),
        ...(typeof patch.trackerBlocking === 'boolean' ? { trackerBlocking: patch.trackerBlocking } : {}),
        ...(typeof patch.httpsOnly === 'boolean' ? { httpsOnly: patch.httpsOnly } : {}),
        ...(isValidTabSleepMinutes(patch.tabSleepMinutes) ? { tabSleepMinutes: patch.tabSleepMinutes } : {}),
        ...(typeof patch.verticalTabs === 'boolean' ? { verticalTabs: patch.verticalTabs } : {}),
        ...(Array.isArray(patch.customShortcuts) ? { customShortcuts: patch.customShortcuts } : {}),
        ...(isValidBackground(patch.background) ? { background: patch.background } : {}),
        ...(typeof patch.animatedBackground === 'boolean' ? { animatedBackground: patch.animatedBackground } : {}),
        ...(typeof patch.memorySaver === 'boolean' ? { memorySaver: patch.memorySaver } : {})
      });
      await this.store.write(next);
      this.cache = next;
      return { ...next };
    });
    this.mutationQueue = operation.catch(() => {});
    return operation;
  }
}

module.exports = {
  BACKGROUND_IDS,
  DEFAULT_SETTINGS,
  HOMEPAGES,
  SEARCH_ENGINES,
  TAB_SLEEP_MINUTES,
  SettingsStore,
  getHomeUrl,
  getSearchTemplate,
  isValidBackground,
  isValidHomepage,
  isValidSearchEngine,
  isValidTabSleepMinutes,
  isValidTheme,
  normalizeCustomShortcuts,
  normalizeSettings
};
