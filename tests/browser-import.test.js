'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const { chromeHistoryRowsToEntries, chromeTimeToIso, parseChromeBookmarks } = require('../src/main/browser-import');
const { BookmarkStore, BrowserHistory } = require('../src/main/storage');

test('parseChromeBookmarks flattens nested roots and dedupes by url', () => {
  const data = {
    roots: {
      bookmark_bar: {
        type: 'folder',
        children: [
          { type: 'url', name: 'Example', url: 'https://example.com/' },
          {
            type: 'folder', name: 'Klasör', children: [
              { type: 'url', name: 'İkinci', url: 'https://example.org/page' },
              { type: 'url', name: 'Kopya', url: 'https://example.com/' },
              { type: 'url', name: 'Kötü', url: 'javascript:alert(1)' }
            ]
          }
        ]
      },
      other: { type: 'folder', children: [{ type: 'url', name: 'Diğer', url: 'https://other.example.net/' }] }
    }
  };
  const parsed = parseChromeBookmarks(data);
  assert.deepEqual(parsed.map((b) => b.url), [
    'https://example.com/',
    'https://example.org/page',
    'https://other.example.net/'
  ]);
  assert.equal(parsed[0].title, 'Example');
  assert.deepEqual(parseChromeBookmarks(null), []);
  assert.deepEqual(parseChromeBookmarks({}), []);
});

test('chromeHistoryRowsToEntries converts chrome timestamps and dedupes', () => {
  const epoch2024 = (Date.parse('2024-01-02T03:04:05.000Z') + 11644473600000) * 1000;
  const entries = chromeHistoryRowsToEntries([
    { url: 'https://example.com/', title: 'Example', last_visit_time: epoch2024 },
    { url: 'https://example.com/', title: 'Kopya', last_visit_time: epoch2024 },
    { url: 'file:///C:/secret', title: 'x', last_visit_time: epoch2024 },
    { url: 'https://no-time.example/', title: '', last_visit_time: 0 }
  ]);
  assert.equal(entries.length, 2);
  assert.equal(entries[0].visitedAt, '2024-01-02T03:04:05.000Z');
  const bigEntries = chromeHistoryRowsToEntries([{ url: 'https://big.example/', title: 'Big', last_visit_time: BigInt(epoch2024) }]);
  assert.equal(bigEntries[0].visitedAt, '2024-01-02T03:04:05.000Z');
  assert.equal(entries[1].visitedAt, undefined);
  assert.equal(chromeTimeToIso(0), null);
});

test('BookmarkStore.importBookmarks dedupes and BrowserHistory.importEntries merges', async () => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'own-browser-import-'));
  try {
    const bookmarks = new BookmarkStore(path.join(dir, 'bookmarks.json'));
    await bookmarks.toggle({ url: 'https://example.com/', title: 'Mevcut' });
    const bm = await bookmarks.importBookmarks([
      { url: 'https://example.com/', title: 'Kopya' },
      { url: 'https://new.example.com/', title: 'Yeni' },
      { url: 'https://new.example.com/', title: 'Aynı' }
    ]);
    assert.equal(bm.added, 1);
    assert.equal(bm.items.length, 2);

    const history = new BrowserHistory(path.join(dir, 'history.json'), 3);
    await history.add({ url: 'https://example.com/', title: 'Mevcut' });
    const hist = await history.importEntries([
      { url: 'https://new.example.com/', title: 'Yeni', visitedAt: '2024-01-01T00:00:00.000Z' },
      { url: 'https://example.com/', title: 'Güncel Başlık' }
    ]);
    assert.equal(hist.added, 1);
    const list = await history.list();
    assert.equal(list[0].url, 'https://new.example.com/');
    assert.equal(list[0].visitedAt, '2024-01-01T00:00:00.000Z');
    assert.ok(list.some((e) => e.url === 'https://example.com/'));
  } finally {
    await fs.rm(dir, { recursive: true, force: true });
  }
});
