'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const { SettingsStore, getHomeUrl, getSearchTemplate, normalizeSettings } = require('../src/main/settings');
const { normalizeInput } = require('../src/main/url-utils');

test('normalizeSettings falls back to defaults for invalid values', () => {
  assert.deepEqual(normalizeSettings({ searchEngine: 'yahoo', theme: 'neon', homepage: 'evil', trackerBlocking: 'yes', httpsOnly: 1, tabSleepMinutes: 99 }),
    { version: 1, searchEngine: 'google', theme: 'dark', homepage: 'google', trackerBlocking: true, httpsOnly: false, tabSleepMinutes: 0, verticalTabs: false, customShortcuts: [], background: 'minimal-fox', animatedBackground: true, memorySaver: false });
  assert.deepEqual(normalizeSettings({ searchEngine: 'bing', theme: 'light', homepage: 'github', trackerBlocking: false, httpsOnly: true, tabSleepMinutes: 15 }),
    { version: 1, searchEngine: 'bing', theme: 'light', homepage: 'github', trackerBlocking: false, httpsOnly: true, tabSleepMinutes: 15, verticalTabs: false, customShortcuts: [], background: 'minimal-fox', animatedBackground: true, memorySaver: false });
  assert.deepEqual(normalizeSettings(null),
    { version: 1, searchEngine: 'google', theme: 'dark', homepage: 'google', trackerBlocking: true, httpsOnly: false, tabSleepMinutes: 0, verticalTabs: false, customShortcuts: [], background: 'minimal-fox', animatedBackground: true, memorySaver: false });
  // Eski varsayılan 'castle' ana arka plan olarak Minimal Tilki'ye taşınır.
  assert.equal(normalizeSettings({ background: 'castle' }).background, 'minimal-fox');
  assert.equal(normalizeSettings({ background: 'sakura' }).background, 'sakura');
});

test('normalizeCustomShortcuts filters invalid entries and caps at 12', () => {
  const { normalizeCustomShortcuts } = require('../src/main/settings');
  const out = normalizeCustomShortcuts([
    { name: 'Geçerli', url: 'https://example.com/' },
    { name: 'Kötü', url: 'javascript:alert(1)' },
    { name: 'Kopya', url: 'https://example.com/' },
    'çöp',
    { name: '', url: 'https://bos.example.com/' }
  ]);
  assert.deepEqual(out, [
    { name: 'Geçerli', url: 'https://example.com/' },
    { name: 'https://bos.example.com/', url: 'https://bos.example.com/' }
  ]);
  assert.deepEqual(normalizeCustomShortcuts('nope'), []);
});

test('getHomeUrl returns preset homepages and falls back to Google', () => {
  assert.equal(getHomeUrl('github'), 'https://github.com');
  assert.equal(getHomeUrl('blank'), 'about:blank');
  assert.equal(getHomeUrl('nope'), 'https://www.google.com');
});

test('getSearchTemplate returns the configured engine or Google', () => {
  assert.equal(getSearchTemplate('duckduckgo'), 'https://html.duckduckgo.com/html/?q=');
  assert.equal(getSearchTemplate('nope'), 'https://www.google.com/search?q=');
});

test('normalizeInput uses the configured search template', () => {
  assert.equal(normalizeInput('own browser', getSearchTemplate('bing')),
    `https://www.bing.com/search?q=${encodeURIComponent('own browser')}`);
  assert.equal(normalizeInput('own browser', 'http://insecure.example/?q='),
    `https://www.google.com/search?q=${encodeURIComponent('own browser')}`);
});

test('SettingsStore persists valid updates and ignores invalid ones', async () => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'own-browser-settings-'));
  try {
    const file = path.join(dir, 'settings.json');
    const store = new SettingsStore(file);
    await store.load();
    assert.equal(store.getSync().searchEngine, 'google');
    const updated = await store.update({ searchEngine: 'duckduckgo', theme: 'light', homepage: 'blank', httpsOnly: true, tabSleepMinutes: 15, animatedBackground: false, memorySaver: false });
    assert.deepEqual(updated, { version: 1, searchEngine: 'duckduckgo', theme: 'light', homepage: 'blank', trackerBlocking: true, httpsOnly: true, tabSleepMinutes: 15, verticalTabs: false, customShortcuts: [], background: 'minimal-fox', animatedBackground: false, memorySaver: false });
    const reloaded = new SettingsStore(file);
    await reloaded.load();
    assert.equal(reloaded.getSearchTemplateSync(), 'https://html.duckduckgo.com/html/?q=');
    const ignored = await reloaded.update({ searchEngine: 'evil', theme: 'light', homepage: 'evil', trackerBlocking: 'yes', tabSleepMinutes: 99 });
    assert.equal(ignored.searchEngine, 'duckduckgo');
    assert.equal(ignored.homepage, 'blank');
    assert.equal(ignored.trackerBlocking, true);
    assert.equal(ignored.tabSleepMinutes, 15);
  } finally {
    await fs.rm(dir, { recursive: true, force: true });
  }
});
