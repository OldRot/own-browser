'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { clampZoomLevel, isRestorableSessionUrl, parseSession, serializeTabs } = require('../src/main/session-state');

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

test('parseSession rejects single-label hostnames persisted by an earlier bad write', () => {
  assert.equal(parseSession({ version: 1, tabs: [{ url: 'https://youtube/', title: 'YouTube' }] }), null);
  assert.equal(parseSession({ version: 1, tabs: [{ url: 'https://youtube./', title: 'YouTube' }] }), null);
  const parsed = parseSession({
    version: 1,
    activeIndex: 1,
    tabs: [
      { url: 'https://youtube/', title: 'bad' },
      { url: 'https://www.youtube.com/', title: 'good' }
    ]
  });
  assert.deepEqual(parsed.tabs.map((t) => t.url), ['https://www.youtube.com/']);
  assert.equal(parsed.activeIndex, 0);
});

test('parseSession keeps localhost and IP hosts', () => {
  const parsed = parseSession({
    version: 1,
    tabs: [
      { url: 'http://localhost:3000/' },
      { url: 'https://127.0.0.1:8080/' },
      { url: 'http://[::1]:8080/' }
    ]
  });
  assert.deepEqual(parsed.tabs.map((t) => t.url), [
    'http://localhost:3000/',
    'https://127.0.0.1:8080/',
    'http://[::1]:8080/'
  ]);
});

test('serializeTabs never persists a single-label hostname tab', () => {
  const data = serializeTabs([
    { id: 'bad', url: 'https://youtube/', title: 'bad' },
    { id: 'good', url: 'https://www.youtube.com/', title: 'good' }
  ], 'good');
  assert.deepEqual(data.tabs.map((t) => t.url), ['https://www.youtube.com/']);
  assert.equal(data.activeIndex, 0);
  assert.equal(serializeTabs([{ id: 'a', url: 'https://youtube/' }], 'a').tabs.length, 0);
});

test('isRestorableSessionUrl distinguishes bare hostnames from real hosts', () => {
  assert.equal(isRestorableSessionUrl('https://youtube/'), false);
  assert.equal(isRestorableSessionUrl('https://www.youtube.com/'), true);
  assert.equal(isRestorableSessionUrl('http://localhost:3000/'), true);
  assert.equal(isRestorableSessionUrl('https://127.0.0.1:8080/'), true);
  assert.equal(isRestorableSessionUrl('about:blank'), true);
  assert.equal(isRestorableSessionUrl('file:///C:/secret'), false);
  assert.equal(isRestorableSessionUrl(undefined), false);
});

test('serializeTabs falls back to tab url when error target is not restorable', () => {
  const data = serializeTabs([
    { id: 'a', url: 'https://example.com/real', errorTarget: 'https://youtube/', title: 'Example' },
    { id: 'b', url: 'own-error://page?target=https://example.com/other', errorTarget: 'https://example.com/other', title: 'Hata' }
  ], 'b');
  assert.deepEqual(data.tabs.map((t) => t.url), ['https://example.com/real', 'https://example.com/other']);
});

test('parseSession restores errorTarget when url is an error page or bare hostname', () => {
  const parsed = parseSession({
    version: 1,
    tabs: [
      { url: 'own-error://page?x=1', errorTarget: 'https://example.com/missing' },
      { url: 'https://youtube/', errorTarget: 'https://www.youtube.com/' },
      { url: 'own-error://page?x=1', errorTarget: 'https://youtube/' }
    ]
  });
  assert.deepEqual(parsed.tabs.map((t) => t.url), ['https://example.com/missing', 'https://www.youtube.com/']);
});

test('serializeTabs does not point activeIndex at the wrong tab when active is beyond the limit', () => {
  const tabs = Array.from({ length: 21 }, (_v, i) => ({
    id: `t${i}`, url: `https://example${i}.com/`, title: `t${i}`
  }));
  const data = serializeTabs(tabs, 't20');
  assert.equal(data.tabs.length, 20);
  assert.equal(data.activeIndex, 0);
  const within = serializeTabs(tabs, 't5');
  assert.equal(within.activeIndex, 5);
});

test('serializeTabs tolerates non-array input', () => {
  assert.deepEqual(serializeTabs(null, 'a'), { version: 1, tabs: [], activeIndex: 0 });
  assert.deepEqual(serializeTabs(undefined).tabs, []);
});
