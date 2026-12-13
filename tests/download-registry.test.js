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
