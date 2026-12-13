'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { clampZoomLevel, parseSession, serializeTabs } = require('../src/main/session-state');

test('serializeTabs keeps http(s) and blank tabs with active index', () => {
  const data = serializeTabs([
    { id: 'a', url: 'https://example.com', title: 'Example', zoomLevel: 0.5 },
    { id: 'b', url: 'about:blank', title: 'Yeni sekme' },
    { id: 'c', url: 'javascript:alert(1)', title: 'bad' }
  ], 'b');
  assert.equal(data.version, 1);
  assert.deepEqual(data.tabs.map((t) => t.url), ['https://example.com', 'about:blank']);
  assert.equal(data.activeIndex, 1);
  assert.equal(data.tabs[0].zoomLevel, 0.5);
});

test('serializeTabs restores the real target while an error page is shown', () => {
  const data = serializeTabs([
    { id: 'a', url: 'own-error://page?target=https://example.com', errorTarget: 'https://example.com/missing', title: 'Hata' }
  ], 'a');
  assert.equal(data.tabs[0].url, 'https://example.com/missing');
});

test('parseSession validates version, urls and active index', () => {
  const parsed = parseSession({
    version: 1,
    activeIndex: 9,
    tabs: [
      { url: 'https://example.com', title: 'Example', zoomLevel: 99 },
      { url: 'file:///C:/secret', title: 'bad' },
      { url: 'own-error://page?x=1', title: 'bad' }
    ]
  });
  assert.equal(parsed.tabs.length, 1);
  assert.equal(parsed.activeIndex, 0);
  assert.equal(parsed.tabs[0].zoomLevel, 5);
  assert.equal(parseSession({ version: 2, tabs: [{ url: 'https://example.com' }] }), null);
  assert.equal(parseSession(null), null);
  assert.equal(parseSession({ version: 1, tabs: [] }), null);
});

test('clampZoomLevel bounds values', () => {
  assert.equal(clampZoomLevel(-10), -3);
  assert.equal(clampZoomLevel(10), 5);
  assert.equal(clampZoomLevel(Number.NaN), 0);
});
