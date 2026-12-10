'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const { BrowserHistory, BookmarkStore, JsonStore } = require('../src/main/storage');

async function temporaryDirectory() {
  return fs.mkdtemp(path.join(os.tmpdir(), 'own-browser-'));
}

test('JsonStore returns fallback for a missing file', async () => {
  const directory = await temporaryDirectory();
  const store = new JsonStore(path.join(directory, 'missing.json'), { value: 7 });
  assert.deepEqual(await store.read(), { value: 7 });
  await fs.rm(directory, { recursive: true, force: true });
});

test('JsonStore writes valid JSON atomically', async () => {
  const directory = await temporaryDirectory();
  const file = path.join(directory, 'data.json');
  const store = new JsonStore(file, { value: 0 });
  await store.write({ value: 42 });
  assert.deepEqual(JSON.parse(await fs.readFile(file, 'utf8')), { value: 42 });
  await fs.rm(directory, { recursive: true, force: true });
});

test('JsonStore recovers its write queue after a failed write', async () => {
  const directory = await temporaryDirectory();
  const file = path.join(directory, 'data.json');
  await fs.mkdir(file);
  const store = new JsonStore(file, { value: 0 });

  await assert.rejects(store.write({ value: 1 }));
  await fs.rmdir(file);
  await store.write({ value: 2 });

  assert.deepEqual(JSON.parse(await fs.readFile(file, 'utf8')), { value: 2 });
  await fs.rm(directory, { recursive: true, force: true });
});

test('JsonStore backs up corrupt JSON and returns fallback', async () => {
  const directory = await temporaryDirectory();
  const file = path.join(directory, 'data.json');
  await fs.writeFile(file, '{ invalid json', 'utf8');
  const store = new JsonStore(file, { value: 7 });

  assert.deepEqual(await store.read(), { value: 7 });
  const backups = (await fs.readdir(directory)).filter((name) => name.startsWith('data.json.corrupt-'));
  assert.equal(backups.length, 1);
  assert.equal(await fs.readFile(path.join(directory, backups[0]), 'utf8'), '{ invalid json');
  await fs.rm(directory, { recursive: true, force: true });
});

test('BrowserHistory avoids consecutive duplicates', async () => {
  const directory = await temporaryDirectory();
  const history = new BrowserHistory(path.join(directory, 'history.json'));
  await history.add({ url: 'https://example.com', title: 'Example' });
  await history.add({ url: 'https://example.com', title: 'Example' });
  assert.equal((await history.list()).length, 1);
  await fs.rm(directory, { recursive: true, force: true });
});

test('BrowserHistory updates an existing URL instead of duplicating it', async () => {
  const directory = await temporaryDirectory();
  const history = new BrowserHistory(path.join(directory, 'history.json'));
  await history.add({ url: 'https://example.com', title: 'Old title' });
  const originalId = (await history.list())[0].id;
  await history.add({ url: 'https://other.test', title: 'Other' });
  const entries = await history.add({ url: 'https://example.com', title: 'New title' });

  assert.equal(entries.length, 2);
  assert.equal(entries[0].url, 'https://example.com');
  assert.equal(entries[0].title, 'New title');
  assert.equal(entries[0].id, originalId);
  await fs.rm(directory, { recursive: true, force: true });
});

test('BrowserHistory serializes concurrent visit and title updates', async () => {
  const directory = await temporaryDirectory();
  const history = new BrowserHistory(path.join(directory, 'history.json'));
  await Promise.all([
    history.add({ url: 'https://example.com', title: 'Yeni sekme' }),
    history.updateTitle('https://example.com', 'Gerçek başlık')
  ]);
  const entries = await history.list();
  assert.equal(entries.length, 1);
  assert.equal(entries[0].title, 'Gerçek başlık');
  await fs.rm(directory, { recursive: true, force: true });
});

test('BrowserHistory clear waits for pending mutations', async () => {
  const directory = await temporaryDirectory();
  const history = new BrowserHistory(path.join(directory, 'history.json'));
  await Promise.all([
    history.add({ url: 'https://example.com', title: 'Example' }),
    history.clear()
  ]);
  assert.deepEqual(await history.list(), []);
  await fs.rm(directory, { recursive: true, force: true });
});

test('BrowserHistory creates a title entry when navigation has not arrived yet', async () => {
  const directory = await temporaryDirectory();
  const history = new BrowserHistory(path.join(directory, 'history.json'));
  await history.updateTitle('https://example.com', 'Gerçek başlık');

  const entries = await history.list();
  assert.equal(entries.length, 1);
  assert.equal(entries[0].url, 'https://example.com');
  assert.equal(entries[0].title, 'Gerçek başlık');
  assert.ok(entries[0].id);
  await fs.rm(directory, { recursive: true, force: true });
});

test('BrowserHistory preserves an early real title when navigation arrives later', async () => {
  const directory = await temporaryDirectory();
  const history = new BrowserHistory(path.join(directory, 'history.json'));
  await history.updateTitle('https://example.com', 'Gerçek başlık');
  await history.add({ url: 'https://example.com', title: 'Yeni sekme' });

  const entries = await history.list();
  assert.equal(entries.length, 1);
  assert.equal(entries[0].title, 'Gerçek başlık');
  await fs.rm(directory, { recursive: true, force: true });
});

test('BrowserHistory title update preserves visit order', async () => {
  const directory = await temporaryDirectory();
  const history = new BrowserHistory(path.join(directory, 'history.json'));
  await history.add({ url: 'https://first.test', title: 'First' });
  await history.add({ url: 'https://second.test', title: 'Second' });
  await history.updateTitle('https://first.test', 'First updated');

  const entries = await history.list();
  assert.deepEqual(entries.map((entry) => entry.url), ['https://second.test', 'https://first.test']);
  assert.equal(entries[1].title, 'First updated');
  await fs.rm(directory, { recursive: true, force: true });
});

test('BookmarkStore toggles an existing bookmark', async () => {
  const directory = await temporaryDirectory();
  const store = new BookmarkStore(path.join(directory, 'bookmarks.json'));
  const added = await store.toggle({ url: 'https://example.com', title: 'Example' });
  assert.equal(added.added, true);
  const removed = await store.toggle({ url: 'https://example.com', title: 'Example' });
  assert.equal(removed.added, false);
  assert.equal(removed.items.length, 0);
  await fs.rm(directory, { recursive: true, force: true });
});

test('BookmarkStore serializes concurrent toggles for the same URL', async () => {
  const directory = await temporaryDirectory();
  const store = new BookmarkStore(path.join(directory, 'bookmarks.json'));
  await Promise.all([
    store.toggle({ url: 'https://example.com', title: 'Example' }),
    store.toggle({ url: 'https://example.com', title: 'Example' })
  ]);

  assert.equal((await store.list()).length, 0);
  await fs.rm(directory, { recursive: true, force: true });
});

test('BookmarkStore remove preserves other bookmarks and ignores unknown IDs', async () => {
  const directory = await temporaryDirectory();
  const store = new BookmarkStore(path.join(directory, 'bookmarks.json'));
  const first = await store.toggle({ url: 'https://one.test', title: 'One' });
  await store.toggle({ url: 'https://two.test', title: 'Two' });

  await store.remove(first.items[0].id);
  await store.remove('missing-id');
  const items = await store.list();
  assert.equal(items.length, 1);
  assert.equal(items[0].url, 'https://two.test');
  await fs.rm(directory, { recursive: true, force: true });
});
