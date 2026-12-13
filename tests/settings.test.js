'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const { SettingsStore, getHomeUrl, getSearchTemplate, normalizeSettings } = require('../src/main/settings');
const { normalizeInput } = require('../src/main/url-utils');

test('normalizeSettings falls back to defaults for invalid values', () => {
  assert.deepEqual(normalizeSettings({ searchEngine: 'yahoo', theme: 'neon', homepage: 'evil' }),
    { version: 1, searchEngine: 'google', theme: 'dark', homepage: 'google' });
  assert.deepEqual(normalizeSettings({ searchEngine: 'bing', theme: 'light', homepage: 'github' }),
    { version: 1, searchEngine: 'bing', theme: 'light', homepage: 'github' });
  assert.deepEqual(normalizeSettings(null), { version: 1, searchEngine: 'google', theme: 'dark', homepage: 'google' });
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
    const updated = await store.update({ searchEngine: 'duckduckgo', theme: 'light', homepage: 'blank' });
    assert.deepEqual(updated, { version: 1, searchEngine: 'duckduckgo', theme: 'light', homepage: 'blank' });
    const reloaded = new SettingsStore(file);
    await reloaded.load();
    assert.equal(reloaded.getSearchTemplateSync(), 'https://html.duckduckgo.com/html/?q=');
    const ignored = await reloaded.update({ searchEngine: 'evil', theme: 'light', homepage: 'evil' });
    assert.equal(ignored.searchEngine, 'duckduckgo');
    assert.equal(ignored.homepage, 'blank');
  } finally {
    await fs.rm(dir, { recursive: true, force: true });
  }
});
