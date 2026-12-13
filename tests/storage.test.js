'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const { BrowserHistory, BookmarkStore, DebouncedWriter, JsonStore } = require('../src/main/storage');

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

test('JsonStore returns fallback when stored JSON shape mismatches the fallback', async () => {
  const directory = await temporaryDirectory();
  const file = path.join(directory, 'data.json');
  await fs.writeFile(file, JSON.stringify([{ url: 'https://example.com' }]), 'utf8');
  const store = new JsonStore(file, { entries: [] });
  assert.deepEqual(await store.read(), { entries: [] });
  const primitive = new JsonStore(path.join(directory, 'num.json'), { value: 7 });
  await fs.writeFile(path.join(directory, 'num.json'), '42', 'utf8');
  assert.deepEqual(await primitive.read(), { value: 7 });
  await fs.rm(directory, { recursive: true, force: true });
});

test('JsonStore concurrent corrupt reads fall back and keep a backup', async () => {
  const directory = await temporaryDirectory();
  const file = path.join(directory, 'data.json');
  await fs.writeFile(file, '{ broken', 'utf8');
  const store = new JsonStore(file, { value: 3 });
  const results = await Promise.all([store.read(), store.read(), store.read()]);
  assert.deepEqual(results, [{ value: 3 }, { value: 3 }, { value: 3 }]);
  const backups = (await fs.readdir(directory)).filter((name) => name.startsWith('data.json.corrupt-'));
  assert.ok(backups.length >= 1);
  for (const backup of backups) {
    assert.equal(await fs.readFile(path.join(directory, backup), 'utf8'), '{ broken');
  }
  await fs.rm(directory, { recursive: true, force: true });
});

test('JsonStore flush waits for a pending write', async () => {
  const directory = await temporaryDirectory();
  const file = path.join(directory, 'data.json');
  const store = new JsonStore(file, { value: 0 });
  const pending = store.write({ value: 9 });
  await store.flush();
  assert.deepEqual(JSON.parse(await fs.readFile(file, 'utf8')), { value: 9 });
  await pending;
  await fs.rm(directory, { recursive: true, force: true });
});

test('BrowserHistory and BookmarkStore filter invalid persisted entries', async () => {
  const directory = await temporaryDirectory();
  const historyFile = path.join(directory, 'history.json');
  await fs.writeFile(historyFile, JSON.stringify({
    entries: [null, 5, 'x', { title: 'no url' }, { url: 42 }, { id: 'ok', url: 'https://example.com', title: 'ok' }]
  }), 'utf8');
  const history = new BrowserHistory(historyFile);
  assert.deepEqual((await history.list()).map((e) => e.url), ['https://example.com']);

  const bookmarkFile = path.join(directory, 'bookmarks.json');
  await fs.writeFile(bookmarkFile, JSON.stringify({
    items: [null, { url: '' }, { id: 'b1', url: 'https://one.test', title: 'One' }]
  }), 'utf8');
  const bookmarks = new BookmarkStore(bookmarkFile);
  assert.deepEqual((await bookmarks.list()).map((e) => e.url), ['https://one.test']);
  await fs.rm(directory, { recursive: true, force: true });
});

test('DebouncedWriter coalesces schedules and flush writes the latest value immediately', async () => {
  const writes = [];
  const writer = new DebouncedWriter(async (value) => { writes.push(value); }, 1000);
  writer.schedule('first');
  writer.schedule('second');
  await writer.flush();
  assert.deepEqual(writes, ['second']);
  writer.schedule('third');
  await writer.flush();
  assert.deepEqual(writes, ['second', 'third']);
});

test('DebouncedWriter flush with nothing pending is a no-op', async () => {
  const writes = [];
  const writer = new DebouncedWriter(async (value) => { writes.push(value); }, 10);
  await writer.flush();
  assert.deepEqual(writes, []);
});

test('DebouncedWriter writes after the delay when flush is not called', async () => {
  const writes = [];
  const writer = new DebouncedWriter(async (value) => { writes.push(value); }, 10);
  writer.schedule('later');
  await new Promise((resolve) => setTimeout(resolve, 40));
  assert.deepEqual(writes, ['later']);
});

test('DebouncedWriter recovers its queue after a failed write', async () => {
  const writes = [];
  let shouldFail = true;
  const errors = [];
  const writer = new DebouncedWriter(async (value) => {
    if (shouldFail) throw new Error('disk full');
    writes.push(value);
  }, 10, (error) => errors.push(error));
  writer.schedule('bad');
  await assert.rejects(writer.flush());
  shouldFail = false;
  writer.schedule('good');
  await writer.flush();
  assert.deepEqual(writes, ['good']);
  assert.equal(errors.length, 0);
});

test('JsonStore caches reads, isolates clones and detects external changes', async () => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'own-browser-jsoncache-'));
  try {
    const file = path.join(dir, 'data.json');
    const store = new JsonStore(file, { entries: [] });
    await store.write({ entries: [{ url: 'https://a.example/' }] });
    const first = await store.read();
    first.entries.push({ url: 'https://evil.example/' });
    const second = await store.read();
    assert.equal(second.entries.length, 1);
    assert.equal(second.entries[0].url, 'https://a.example/');
    await fs.writeFile(file, JSON.stringify({ entries: [{ url: 'https://b.example/longer-path' }] }));
    const third = await store.read();
    assert.equal(third.entries[0].url, 'https://b.example/longer-path');
  } finally {
    await fs.rm(dir, { recursive: true, force: true });
  }
});
