'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { normalizeDownloadCapabilities, normalizeDownloadState } = require('../src/main/download-utils');

test('normalizeDownloadState maps Electron download states', () => {
  assert.equal(normalizeDownloadState('progressing', false), 'downloading');
  assert.equal(normalizeDownloadState('progressing', true), 'paused');
  assert.equal(normalizeDownloadState('interrupted', false), 'interrupted');
  assert.equal(normalizeDownloadState('completed', false), 'completed');
  assert.equal(normalizeDownloadState('cancelled', false), 'cancelled');
});

test('normalizeDownloadState falls back to interrupted for unknown states', () => {
  assert.equal(normalizeDownloadState('unknown', false), 'interrupted');
});

test('normalizeDownloadState reports paused even when Electron emits interrupted', () => {
  assert.equal(normalizeDownloadState('interrupted', true), 'paused');
  assert.equal(normalizeDownloadState('completed', true), 'completed');
  assert.equal(normalizeDownloadState('cancelled', true), 'cancelled');
});

test('download records expose resumability separately from state', () => {
  assert.deepEqual(normalizeDownloadCapabilities('interrupted', true, true), {
    state: 'paused',
    canResume: true
  });
  assert.deepEqual(normalizeDownloadCapabilities('interrupted', false, false), {
    state: 'interrupted',
    canResume: false
  });
});

test('a paused download that cannot resume is reported as interrupted, not paused', () => {
  assert.deepEqual(normalizeDownloadCapabilities('interrupted', true, false), {
    state: 'interrupted',
    canResume: false
  });
  assert.deepEqual(normalizeDownloadCapabilities('progressing', true, false), {
    state: 'interrupted',
    canResume: false
  });
});

test('terminal states ignore the paused flag and resumability', () => {
  assert.deepEqual(normalizeDownloadCapabilities('completed', true, true), {
    state: 'completed',
    canResume: true
  });
  assert.deepEqual(normalizeDownloadCapabilities('cancelled', true, false), {
    state: 'cancelled',
    canResume: false
  });
});
