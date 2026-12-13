'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { DownloadRegistry } = require('../src/main/download-registry');

test('DownloadRegistry keeps resumable interrupted downloads active', () => {
  const registry = new DownloadRegistry();
  const item = { id: 'download-1' };
  registry.track('download-1', item);
  registry.update('download-1', { id: 'download-1', state: 'interrupted', canResume: true });

  assert.equal(registry.getItem('download-1'), item);
  assert.equal(registry.listHistory()[0].state, 'interrupted');
});

test('DownloadRegistry keeps paused downloads active for resume controls', () => {
  const registry = new DownloadRegistry();
  const item = { id: 'download-1' };
  registry.track('download-1', item);
  registry.update('download-1', { id: 'download-1', state: 'paused', canResume: true });

  assert.equal(registry.getItem('download-1'), item);
  assert.equal(registry.listHistory()[0].state, 'paused');
});

test('DownloadRegistry removes every item from active controls after done', () => {
  const registry = new DownloadRegistry();
  registry.track('download-1', { id: 'download-1' });
  registry.finish('download-1', { id: 'download-1', state: 'interrupted', canResume: false });

  assert.equal(registry.getItem('download-1'), undefined);
  assert.equal(registry.listHistory()[0].state, 'interrupted');
});

test('DownloadRegistry limits visible history and active references', () => {
  const registry = new DownloadRegistry({ historyLimit: 2, activeLimit: 2 });
  registry.track('one', { id: 'one' });
  registry.track('two', { id: 'two' });
  registry.track('three', { id: 'three' });

  assert.equal(registry.activeSize(), 2);
  assert.equal(registry.getItem('one'), undefined);

  registry.update('two', { id: 'two', state: 'downloading' });
  registry.update('three', { id: 'three', state: 'downloading' });
  registry.update('one', { id: 'one', state: 'downloading' });
  assert.deepEqual(registry.listHistory().map((record) => record.id), ['three', 'one']);
});

test('DownloadRegistry restores persisted history as non-resumable records', () => {
  const registry = new DownloadRegistry();
  const restored = registry.restore([
    { id: 'done-1', filename: 'a.txt', receivedBytes: 10, totalBytes: 10, state: 'completed', canResume: true },
    { id: 'mid-1', filename: 'b.zip', receivedBytes: 5, totalBytes: 20, state: 'downloading' },
    { id: '', filename: 'bad.txt', state: 'completed' },
    null,
    { id: 'bad-2', state: 'completed' }
  ]);
  assert.equal(restored, 2);
  const history = registry.listHistory();
  assert.equal(history[0].state, 'completed');
  assert.equal(history[0].canResume, false);
  assert.equal(history[1].state, 'interrupted');
  assert.equal(registry.getItem('done-1'), undefined);
});

test('DownloadRegistry restores paused records as interrupted without dead controls', () => {
  const registry = new DownloadRegistry();
  registry.restore([
    { id: 'paused-1', filename: 'a.txt', receivedBytes: 5, totalBytes: 10, state: 'paused', canResume: true },
    { id: 'int-1', filename: 'b.txt', receivedBytes: 0, totalBytes: 10, state: 'interrupted', canResume: true }
  ]);
  const history = registry.listHistory();
  assert.equal(history[0].state, 'interrupted');
  assert.equal(history[0].canResume, false);
  assert.equal(history[1].state, 'interrupted');
  assert.equal(history[1].canResume, false);
  assert.equal(registry.getItem('paused-1'), undefined);
});

test('DownloadRegistry restore clamps invalid byte counts', () => {
  const registry = new DownloadRegistry();
  registry.restore([
    { id: 'neg-1', filename: 'a.txt', receivedBytes: -50, totalBytes: -10, state: 'completed' },
    { id: 'over-1', filename: 'b.txt', receivedBytes: 999, totalBytes: 10, state: 'completed' },
    { id: 'nan-1', filename: 'c.txt', receivedBytes: Number.NaN, totalBytes: Infinity, state: 'completed' }
  ]);
  const byId = Object.fromEntries(registry.listHistory().map((r) => [r.id, r]));
  assert.equal(byId['neg-1'].receivedBytes, 0);
  assert.equal(byId['neg-1'].totalBytes, 0);
  assert.equal(byId['over-1'].receivedBytes, 10);
  assert.equal(byId['nan-1'].receivedBytes, 0);
  assert.equal(byId['nan-1'].totalBytes, 0);
});

test('DownloadRegistry restore respects limit and deduplicates ids', () => {
  const registry = new DownloadRegistry({ historyLimit: 2 });
  const records = [1, 2, 3, 4].map((n) => ({ id: `r${n}`, filename: `f${n}.txt`, state: 'completed' }));
  records.push({ id: 'r4', filename: 'again.txt', state: 'cancelled' });
  const restored = registry.restore(records);
  assert.equal(restored, 4);
  assert.deepEqual(registry.listHistory().map((r) => r.id), ['r3', 'r4']);
  assert.equal(registry.listHistory()[1].filename, 'again.txt');
});

test('DownloadRegistry sanitizes invalid limits', () => {
  const registry = new DownloadRegistry({ historyLimit: -5, activeLimit: Number.NaN });
  assert.equal(registry.historyLimit, 100);
  assert.equal(registry.activeLimit, 100);
  registry.track('one', { id: 'one' });
  registry.update('one', { id: 'one', state: 'downloading' });
  assert.equal(registry.getItem('one')?.id, 'one');
  assert.equal(registry.listHistory().length, 1);
});

test('DownloadRegistry ignores invalid update records and empty track ids', () => {
  const registry = new DownloadRegistry();
  registry.track('', { id: 'x' });
  registry.track('ok', { id: 'ok' });
  assert.equal(registry.activeSize(), 1);
  assert.equal(registry.update('ok', null), null);
  assert.equal(registry.listHistory().length, 0);
  assert.equal(registry.getItem('ok')?.id, 'ok');
});
