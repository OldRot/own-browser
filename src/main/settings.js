'use strict';

const { JsonStore } = require('./storage');

const SEARCH_ENGINES = {
  google: 'https://www.google.com/search?q=',
  bing: 'https://www.bing.com/search?q=',
  duckduckgo: 'https://html.duckduckgo.com/html/?q='
};
const THEMES = new Set(['dark', 'light']);
const DEFAULT_SETTINGS = { version: 1, searchEngine: 'google', theme: 'dark' };

function isValidSearchEngine(value) {
  return typeof value === 'string' && Object.hasOwn(SEARCH_ENGINES, value);
}

function isValidTheme(value) {
  return THEMES.has(value);
}

function getSearchTemplate(engine) {
  return SEARCH_ENGINES[isValidSearchEngine(engine) ? engine : DEFAULT_SETTINGS.searchEngine];
}

function normalizeSettings(data) {
  if (!data || typeof data !== 'object') return { ...DEFAULT_SETTINGS };
  return {
    version: 1,
    searchEngine: isValidSearchEngine(data.searchEngine) ? data.searchEngine : DEFAULT_SETTINGS.searchEngine,
    theme: isValidTheme(data.theme) ? data.theme : DEFAULT_SETTINGS.theme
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
        ...(isValidTheme(patch.theme) ? { theme: patch.theme } : {})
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
  DEFAULT_SETTINGS,
  SEARCH_ENGINES,
  SettingsStore,
  getSearchTemplate,
  isValidSearchEngine,
  isValidTheme,
  normalizeSettings
};
