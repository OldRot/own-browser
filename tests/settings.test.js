'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const { SettingsStore, getSearchTemplate, normalizeSettings } = require('../src/main/settings');
const { normalizeInput } = require('../src/main/url-utils');

test('normalizeSettings falls back to defaults for invalid values', () => {
  assert.deepEqual(normalizeSettings({ searchEngine: 'yahoo', theme: 'neon' }),
    { version: 1, searchEngine: 'google', theme: 'dark' });
  assert.deepEqual(normalizeSettings({ searchEngine: 'bing', theme: 'light' }),
    { version: 1, searchEngine: 'bing', theme: 'light' });
  assert.deepEqual(normalizeSettings(null), { version: 1, searchEngine: 'google', theme: 'dark' });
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
    const updated = await store.update({ searchEngine: 'duckduckgo', theme: 'light' });
    assert.deepEqual(updated, { version: 1, searchEngine: 'duckduckgo', theme: 'light' });
    const reloaded = new SettingsStore(file);
    await reloaded.load();
    assert.equal(reloaded.getSearchTemplateSync(), 'https://html.duckduckgo.com/html/?q=');
    const ignored = await reloaded.update({ searchEngine: 'evil', theme: 'light' });
    assert.equal(ignored.searchEngine, 'duckduckgo');
  } finally {
    await fs.rm(dir, { recursive: true, force: true });
  }
});
